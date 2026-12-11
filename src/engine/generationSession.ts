/**
 * S8 — resumable generation session
 *
 * The stage journal (`generationHistory.ts`) records individual stage outputs, but on
 * its own it cannot resume anything across a page reload: resuming also needs the
 * source article and the approved plan, which previously lived only in React state
 * and were lost on refresh. Reloading mid-generation silently discarded everything.
 *
 * This module persists the whole in-flight session so the generator can offer
 * "continue where you left off". Written to localStorage (not IndexedDB) because it
 * must be readable synchronously on first paint to decide whether to show the banner.
 */
import type { CoursePlan, GeneratedLesson } from './generatorSchema';

const STORAGE_KEY = 'interactive-roadmaps-generation-session';
const SESSION_VERSION = 1;

/**
 * Source articles can be large. Above this we still save the plan and the lessons
 * already generated (the expensive part) but drop the text and tell the caller —
 * keeping the whole point of resume without risking a quota exception.
 */
const MAX_SOURCE_CHARS = 300_000;

export interface GenerationSession {
  version: number;
  savedAt: number;
  plan: CoursePlan;
  sourceContent: string;
  sourceTruncated: boolean;
  /** Lessons finished so far, in plan order. Resume continues after these. */
  generatedLessons: GeneratedLesson[];
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Persists the session. Returns false when storage is unavailable or the write is
 * rejected, so callers can degrade quietly instead of failing a generation that is
 * otherwise going fine.
 */
export function saveSession(input: {
  plan: CoursePlan;
  sourceContent: string;
  generatedLessons: GeneratedLesson[];
}): boolean {
  const store = storage();
  if (!store) return false;

  const truncated = input.sourceContent.length > MAX_SOURCE_CHARS;
  const session: GenerationSession = {
    version: SESSION_VERSION,
    savedAt: Date.now(),
    plan: input.plan,
    sourceContent: truncated ? input.sourceContent.slice(0, MAX_SOURCE_CHARS) : input.sourceContent,
    sourceTruncated: truncated,
    generatedLessons: input.generatedLessons,
  };

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(session));
    return true;
  } catch {
    // Quota exceeded (very likely for a long article): drop the source text but keep
    // the plan and finished lessons, which is still worth rescuing.
    try {
      store.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...session, sourceContent: '', sourceTruncated: true })
      );
      return true;
    } catch {
      return false;
    }
  }
}

function isCoursePlan(value: unknown): value is CoursePlan {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { lessons?: unknown; title?: unknown };
  return Array.isArray(candidate.lessons) && typeof candidate.title === 'string';
}

/** Reads a stored session, or null if absent, corrupt, stale-shaped or unusable. */
export function loadSession(): GenerationSession | null {
  const store = storage();
  if (!store) return null;

  const raw = store.getItem(STORAGE_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<GenerationSession>;
    if (parsed.version !== SESSION_VERSION) return null;
    if (!isCoursePlan(parsed.plan)) return null;
    if (
      typeof parsed.sourceContent !== 'string' ||
      !Array.isArray(parsed.generatedLessons) ||
      !Array.isArray(parsed.plan.lessons)
    ) {
      return null;
    }

    // A plan whose lessons were renumbered after saving would resume into the wrong
    // slots, so only trust a prefix that still matches by id.
    const matches = parsed.generatedLessons.every(
      (lesson, index) =>
        lesson &&
        typeof lesson.id === 'string' &&
        parsed.plan!.lessons[index]?.id === lesson.id
    );
    if (!matches) return null;

    return {
      version: SESSION_VERSION,
      savedAt: Number(parsed.savedAt) || 0,
      plan: parsed.plan,
      sourceContent: parsed.sourceContent,
      sourceTruncated: parsed.sourceTruncated === true,
      generatedLessons: parsed.generatedLessons,
    };
  } catch {
    return null;
  }
}

export function clearSession(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(STORAGE_KEY);
  } catch {
    // Nothing actionable.
  }
}

/** How many planned lessons remain, guarding against a stored count larger than the plan. */
export function pendingLessonCount(session: GenerationSession): number {
  return Math.max(0, session.plan.lessons.length - session.generatedLessons.length);
}

/** True when a partial run exists that a user could sensibly continue. */
export function isResumable(session: GenerationSession | null): session is GenerationSession {
  if (!session) return false;
  if (session.sourceTruncated && session.generatedLessons.length === 0) {
    // No source text and nothing generated: there is nothing to continue from.
    return false;
  }
  return session.generatedLessons.length < session.plan.lessons.length;
}
