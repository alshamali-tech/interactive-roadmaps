/**
 * Course Generator Orchestrator
 *
 * Multi-stage generation strategy (Plan → Execute → Merge) that produces
 * high-quality courses.
 *
 * Two generation modes:
 * - "structured": AI outputs JSON directly (best with strong models)
 * - "focused": AI writes markdown with widget markers, code parses it (works with any model)
 *
 * Why the focused mode works for weak models:
 * 1. Writing natural markdown is easier than producing valid nested JSON
 * 2. Widget markers (:::widget ... :::) are simple and forgiving
 * 3. The deterministic parser always produces valid lesson structure
 * 4. Invalid widgets are silently skipped (lesson still succeeds)
 */

import { generateRawCompletion } from './aiService';
import type { AISettings } from './settings';
import {
  PLAN_SYSTEM_PROMPT,
  LESSON_SYSTEM_PROMPT,
  FOCUSED_SYSTEM_PROMPT,
  buildPlanUserPrompt,
  buildLessonUserPrompt,
  buildFocusedUserPrompt,
  parsePlanResponse,
  parseLessonResponse,
  GeneratedCourseSchema,
  type CoursePlan,
  type LessonPlan,
  type GeneratedLesson,
  type GeneratedCourse,
} from './generatorSchema';
import { parseFocusedLesson } from './lessonParser';
import { withRetry as sharedWithRetry } from './retry';
import { track } from './analytics';
import { generateLessonStaged, type StagePipelineProgress } from './stagePipeline';

// ───────────────────────────────────────────────────────────────
// Types
// ───────────────────────────────────────────────────────────────

export interface GenerationProgress {
  stage: 'planning' | 'generating-lesson' | 'merging';
  currentLesson?: number;
  totalLessons?: number;
  lessonTitle?: string;
  message: string;
  /**
   * Present only when the staged pipeline (S1) is driving generation. The UI
   * folds these events into per-stage view state; the engine stays UI-free.
   */
  staged?: StagePipelineProgress;
}

export type ProgressCallback = (progress: GenerationProgress) => void;

export interface GenerateOptions {
  /** Number of lessons to plan (1-8, default 3) */
  numLessons?: number;
  /** Progress callback for UI updates */
  onProgress?: ProgressCallback;
  /** AbortSignal to cancel generation */
  signal?: AbortSignal;
  /** Max retries per stage (default 2) */
  maxRetries?: number;
  /**
   * S9 feature flag: generate each lesson through the staged pipeline (S1)
   * instead of one large prompt. Falls back to the single-call path per lesson
   * if staging fails. Defaults to `settings.useStagedGeneration`.
   */
  staged?: boolean;
  /** Reuse saved stage context/journal to skip already-completed stages (S8). */
  resume?: boolean;
}

/** Options accepted by the lesson-level generation entry points. */
export interface LessonGenerationOptions {
  onProgress?: ProgressCallback;
  signal?: AbortSignal;
  maxRetries?: number;
  /** S9 flag override; defaults to `settings.useStagedGeneration`. */
  staged?: boolean;
  /** S8: reuse the stage journal to skip completed stages. */
  resume?: boolean;
  /**
   * Lessons already finished in an earlier run, in plan order. Pass the FULL plan
   * alongside them: generation continues after these, so the remaining lessons keep
   * their real index, see the earlier lessons as context, and get their prerequisites
   * wired against the whole course. Truncating the plan at the call site instead loses
   * all three.
   */
  alreadyGenerated?: GeneratedLesson[];
  /**
   * Called as each lesson finishes. The accumulated array is local to this call and
   * only returned on success, so without this a cancel or a mid-run failure throws
   * away every lesson already paid for — the caller has no way to persist them.
   */
  onLessonGenerated?: (lesson: GeneratedLesson, index: number) => void;
}

/** Whether the staged pipeline should drive generation for this call. */
function shouldUseStaged(options: { staged?: boolean }, settings: AISettings): boolean {
  return options.staged ?? settings.useStagedGeneration ?? false;
}

// ───────────────────────────────────────────────────────────────
// Internal helpers
// ───────────────────────────────────────────────────────────────

/**
 * Thin adapter over the shared retry helper. Keeps the positional call shape used
 * throughout this file while fixing the behaviour the local copy got wrong: an
 * AbortError is now fatal instead of being retried, and backoff grows.
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number,
  stageName: string,
  signal?: AbortSignal
): Promise<T> {
  return sharedWithRetry(fn, { retries: maxRetries, label: stageName, signal });
}

/**
 * S9: staged generation for one lesson, with a per-lesson safety net. Aborts
 * propagate; any other staging failure degrades to the proven single-call path,
 * so enabling the new pipeline can never lose a lesson.
 */
async function generateStagedOrFallback(args: {
  lessonIndex: number;
  lessonPlan: LessonPlan;
  plan: CoursePlan;
  sourceContent: string;
  previousLessons: GeneratedLesson[];
  settings: AISettings;
  signal?: AbortSignal;
  onProgress?: ProgressCallback;
  maxRetries: number;
  resume?: boolean;
}): Promise<GeneratedLesson> {
  try {
    const result = await generateLessonStaged({
      lessonPlan: args.lessonPlan,
      plan: args.plan,
      lessonIndex: args.lessonIndex,
      previousLessons: args.previousLessons,
      sourceContent: args.sourceContent,
      settings: args.settings,
      signal: args.signal,
      maxRetries: args.maxRetries,
      resume: args.resume,
      onProgress: (event) =>
        args.onProgress?.({
          stage: 'generating-lesson',
          currentLesson: args.lessonIndex + 1,
          totalLessons: args.plan.lessons.length,
          lessonTitle: args.lessonPlan.title,
          message: event.message,
          staged: event,
        }),
    });

    if (result.warnings.length > 0) {
      console.warn(
        `[courseGenerator] staged lesson "${args.lessonPlan.id}" finished with warnings: ${result.warnings.join(' | ')}`
      );
    }
    return result.lesson;
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') throw error;
    // P8: staging falling back is the signal that prompts/tiers need tuning, so it is
    // counted locally rather than only logged.
    track('staged_fallback', { lessonId: args.lessonPlan.id });
    console.warn(
      `[courseGenerator] staged pipeline failed for "${args.lessonPlan.id}" (${
        error instanceof Error ? error.message : error
      }) — falling back to single-call generation`
    );
    return withRetry(
      () =>
        generateSingleLesson(
          args.sourceContent,
          args.plan,
          args.lessonPlan,
          args.previousLessons,
          args.settings,
          args.signal
        ),
      args.maxRetries,
      `lesson-${args.lessonPlan.id}-staged-fallback`,
      args.signal
    );
  }
}

// ───────────────────────────────────────────────────────────────
// Stage 1: PLAN
// ───────────────────────────────────────────────────────────────

async function generatePlan(
  sourceContent: string,
  numLessons: number,
  settings: AISettings,
  signal?: AbortSignal
): Promise<CoursePlan> {
  const userPrompt = buildPlanUserPrompt(sourceContent, numLessons);

  const response = await generateRawCompletion(
    PLAN_SYSTEM_PROMPT,
    userPrompt,
    settings,
    { temperature: 0.1, signal }
  );
  return parsePlanResponse(response);
}

// ───────────────────────────────────────────────────────────────
// Stage 2: EXECUTE (one lesson at a time)
// ───────────────────────────────────────────────────────────────

async function generateSingleLesson(
  sourceContent: string,
  plan: CoursePlan,
  lessonPlan: LessonPlan,
  previousLessons: GeneratedLesson[],
  settings: AISettings,
  signal?: AbortSignal
): Promise<GeneratedLesson> {
  const mode = settings.generationMode ?? 'focused';

  if (mode === 'focused') {
    // ─── Focused mode: AI writes markdown, code parses widgets ───
    const response = await generateRawCompletion(
      FOCUSED_SYSTEM_PROMPT,
      buildFocusedUserPrompt(sourceContent, plan, lessonPlan, previousLessons),
      settings,
      { temperature: 0.4, signal }
    );

    const { markdown, widgets } = parseFocusedLesson(response, lessonPlan.id);

    if (!markdown.trim()) {
      throw new Error('AI returned empty lesson content.');
    }

    return {
      id: lessonPlan.id,
      title: lessonPlan.title,
      metadata: {
        difficulty: lessonPlan.suggestedDifficulty ?? 'beginner',
        estimatedMinutes: 10,
        tags: [],
        version: '1.0.0',
      },
      prerequisites: [],
      content: {
        markdown,
        widgets,
      },
    };
  }

  // ─── Structured mode: AI outputs JSON directly ───
  const response = await generateRawCompletion(
    LESSON_SYSTEM_PROMPT,
    buildLessonUserPrompt(sourceContent, plan, lessonPlan, previousLessons),
    settings,
    { temperature: 0.1, signal }
  );
  return parseLessonResponse(response);
}

// ───────────────────────────────────────────────────────────────
// Stage 3: MERGE (no LLM)
// ───────────────────────────────────────────────────────────────

/**
 * Each lesson depends on the previous one. Shared by the batch merge and the
 * single-lesson regenerate path: a freshly generated lesson always arrives with
 * `prerequisites: []`, so splicing one in without re-wiring unlocked it out of order.
 */
function wirePrerequisites(lessons: GeneratedLesson[]): GeneratedLesson[] {
  return lessons.map((lesson, index) => ({
    ...lesson,
    prerequisites: index > 0 ? [lessons[index - 1].id] : [],
  }));
}

function mergeCourse(plan: CoursePlan, lessons: GeneratedLesson[]): GeneratedCourse {
  const wiredLessons = wirePrerequisites(lessons);

  const course: GeneratedCourse = {
    title: plan.title,
    description: plan.description,
    lessons: wiredLessons,
  };

  // Final validation
  const result = GeneratedCourseSchema.safeParse(course);
  if (!result.success) {
    const fieldErrors = result.error.issues
      .map(i => `${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Final course validation failed.\n\n${fieldErrors}`);
  }

  return result.data;
}

// ───────────────────────────────────────────────────────────────
// Public API
// ───────────────────────────────────────────────────────────────

/**
 * Stage 1 only: Generate a course plan (blueprint) from source content.
 * Use this when you want to show the plan to the user for review/editing
 * before generating the full lesson content.
 */
export async function generateCoursePlan(
  sourceContent: string,
  numLessons: number,
  settings: AISettings,
  options: { onProgress?: ProgressCallback; signal?: AbortSignal; maxRetries?: number } = {}
): Promise<CoursePlan> {
  const { onProgress, signal, maxRetries = 2 } = options;
  const clampedLessons = Math.max(1, Math.min(8, numLessons));

  onProgress?.({
    stage: 'planning',
    message: `Analyzing content and creating a ${clampedLessons}-lesson plan...`,
  });

  return await withRetry(
    () => generatePlan(sourceContent, clampedLessons, settings, signal),
    maxRetries,
    'plan',
    signal
  );
}

/**
 * Stage 2+3: Generate lesson content from an existing plan and merge into a course.
 * Use this after the user has reviewed (and possibly edited) the plan.
 */
export async function generateLessonsFromPlan(
  sourceContent: string,
  plan: CoursePlan,
  settings: AISettings,
  options: LessonGenerationOptions = {}
): Promise<GeneratedCourse> {
  const { onProgress, signal, maxRetries = 2 } = options;

  const lessonsToGenerate = plan.lessons;

  // Only trust restored lessons that still line up with the plan prefix. If the plan
  // was edited after the interrupt (a lesson renamed, reordered or removed), continue
  // from the first divergence instead of splicing mismatched lessons together.
  const restored = options.alreadyGenerated ?? [];
  let restoredCount = 0;
  while (
    restoredCount < restored.length &&
    restoredCount < lessonsToGenerate.length &&
    restored[restoredCount].id === lessonsToGenerate[restoredCount].id
  ) {
    restoredCount += 1;
  }
  const generatedLessons: GeneratedLesson[] = restored.slice(0, restoredCount);

  for (let i = restoredCount; i < lessonsToGenerate.length; i++) {
    const lessonPlan = lessonsToGenerate[i];

    onProgress?.({
      stage: 'generating-lesson',
      currentLesson: i + 1,
      totalLessons: lessonsToGenerate.length,
      lessonTitle: lessonPlan.title,
      message: `Writing lesson ${i + 1} of ${lessonsToGenerate.length}: ${lessonPlan.title}`,
    });

    const lesson = shouldUseStaged(options, settings)
      ? await generateStagedOrFallback({
          lessonIndex: i,
          lessonPlan,
          plan,
          sourceContent,
          previousLessons: generatedLessons,
          settings,
          signal,
          onProgress,
          maxRetries,
          resume: options.resume,
        })
      : await withRetry(
          () =>
            generateSingleLesson(
              sourceContent,
              plan,
              lessonPlan,
              generatedLessons,
              settings,
              signal
            ),
          maxRetries,
          `lesson-${lessonPlan.id}`,
          signal
        );

    generatedLessons.push(lesson);
    options.onLessonGenerated?.(lesson, i);
    // Emitted here rather than in either branch so the staged and single-call paths
    // count identically — the panel compares generated lessons to completed ones.
    track('lesson_generated', { lessonId: lessonPlan.id, staged: shouldUseStaged(options, settings) });
  }

  onProgress?.({
    stage: 'merging',
    message: 'Assembling and validating final course...',
  });

  return mergeCourse(plan, generatedLessons);
}

/**
 * Regenerate a single lesson while keeping all others intact.
 * Useful when one lesson in a generated course is unsatisfactory.
 *
 * @param sourceContent - The original source text
 * @param plan - The course plan
 * @param lessonIndex - Index of the lesson to regenerate (0-based)
 * @param existingLessons - All currently generated lessons
 * @param settings - AI provider settings
 * @param options - Generation options
 * @returns A new array of lessons with the target lesson replaced
 */
export async function regenerateLesson(
  sourceContent: string,
  plan: CoursePlan,
  lessonIndex: number,
  existingLessons: GeneratedLesson[],
  settings: AISettings,
  options: LessonGenerationOptions = {}
): Promise<GeneratedLesson[]> {
  const { onProgress, signal, maxRetries = 2 } = options;

  if (lessonIndex < 0 || lessonIndex >= existingLessons.length) {
    throw new Error(`Invalid lesson index: ${lessonIndex}`);
  }

  const lessonPlan = plan.lessons[lessonIndex];
  if (!lessonPlan) {
    throw new Error(`No plan entry found for lesson index ${lessonIndex}`);
  }

  // Lessons before the target are used as context (coherence)
  const lessonsBefore = existingLessons.slice(0, lessonIndex);

  onProgress?.({
    stage: 'generating-lesson',
    currentLesson: lessonIndex + 1,
    totalLessons: existingLessons.length,
    lessonTitle: lessonPlan.title,
    message: `Regenerating lesson ${lessonIndex + 1}: ${lessonPlan.title}`,
  });

  // Same flag + fallback contract as batch generation, so "regenerate" under staged
  // mode actually regenerates through the staged pipeline instead of silently
  // dropping back to the single-call path the user had turned off.
  const newLesson = shouldUseStaged(options, settings)
    ? await generateStagedOrFallback({
        lessonIndex,
        lessonPlan,
        plan,
        sourceContent,
        previousLessons: lessonsBefore,
        settings,
        signal,
        onProgress,
        maxRetries,
        resume: false,
      })
    : await withRetry(
        () =>
          generateSingleLesson(
            sourceContent,
            plan,
            lessonPlan,
            lessonsBefore,
            settings,
            signal
          ),
        maxRetries,
        `lesson-${lessonPlan.id}-regen`,
        signal
      );

  // Return a new array with the regenerated lesson in place, re-wired: the new lesson
  // arrives with no prerequisites, which would make it available ahead of its turn.
  return wirePrerequisites(existingLessons.map((l, i) => (i === lessonIndex ? newLesson : l)));
}

/**
 * Generate a complete course from source content using a multi-stage
 * Plan → Execute → Merge strategy.
 * This is a convenience wrapper that runs all stages without a review checkpoint.
 *
 * @param sourceContent - The extracted source text (article, docs, etc.)
 * @param settings - AI provider settings
 * @param options - Generation options (numLessons, onProgress, signal)
 * @returns The fully generated course
 */
export async function generateCourse(
  sourceContent: string,
  settings: AISettings,
  options: GenerateOptions = {}
): Promise<GeneratedCourse> {
  const {
    numLessons = 3,
    onProgress,
    signal,
    maxRetries = 2,
  } = options;

  const plan = await generateCoursePlan(sourceContent, numLessons, settings, {
    onProgress,
    signal,
    maxRetries,
  });

  return generateLessonsFromPlan(sourceContent, plan, settings, {
    onProgress,
    signal,
    maxRetries,
  });
}
