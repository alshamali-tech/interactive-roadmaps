/**
 * Resume continuity (S8/S9).
 *
 * The UI used to hand `generateLessonsFromPlan` a plan truncated to the remaining
 * lessons and then concatenate the results itself. That reset three things at the
 * seam: the lesson's real index, the earlier lessons the prompt builds on, and the
 * prerequisite chain — `mergeCourse` wired the first resumed lesson as if it opened
 * the course. These pin the behaviour the full-plan + alreadyGenerated path restores.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateLessonsFromPlan } from '@/engine/courseGenerator';
import * as aiService from '@/engine/aiService';
import type { AISettings } from '@/engine/settings';
import type { CoursePlan, GeneratedLesson } from '@/engine/generatorSchema';

vi.mock('@/engine/aiService', () => ({
  generateRawCompletion: vi.fn(),
}));

const settings: AISettings = {
  provider: 'openai',
  apiKey: 'test-key',
  baseUrl: '',
  model: 'gpt-4',
  generationMode: 'structured',
};

const plan: CoursePlan = {
  title: 'Four Lesson Course',
  description: 'A course',
  lessons: [1, 2, 3, 4].map((n) => ({
    id: `lesson-${n}`,
    title: `Lesson ${n}`,
    suggestedDifficulty: 'beginner' as const,
    keyPoints: [`point ${n}`],
    widgetSuggestions: [],
  })),
};

function lesson(n: number): GeneratedLesson {
  return {
    id: `lesson-${n}`,
    title: `Lesson ${n}`,
    metadata: {
      difficulty: 'beginner',
      estimatedMinutes: 10,
      tags: ['test'],
      version: '1.0.0',
    },
    prerequisites: [],
    content: { markdown: `# Lesson ${n}`, widgets: [] },
  };
}

const mockCompletion = vi.mocked(aiService.generateRawCompletion);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('generateLessonsFromPlan with alreadyGenerated', () => {
  it('only pays for the lessons that are missing', async () => {
    mockCompletion
      .mockResolvedValueOnce(JSON.stringify(lesson(3)))
      .mockResolvedValueOnce(JSON.stringify(lesson(4)));

    const course = await generateLessonsFromPlan('Source', plan, settings, {
      alreadyGenerated: [lesson(1), lesson(2)],
    });

    expect(mockCompletion).toHaveBeenCalledTimes(2);
    expect(course.lessons.map((l) => l.id)).toEqual([
      'lesson-1',
      'lesson-2',
      'lesson-3',
      'lesson-4',
    ]);
  });

  it('wires prerequisites across the resume seam', async () => {
    mockCompletion
      .mockResolvedValueOnce(JSON.stringify(lesson(3)))
      .mockResolvedValueOnce(JSON.stringify(lesson(4)));

    const course = await generateLessonsFromPlan('Source', plan, settings, {
      alreadyGenerated: [lesson(1), lesson(2)],
    });

    // The first resumed lesson must depend on lesson-2, not open the course.
    expect(course.lessons[2].prerequisites).toEqual(['lesson-2']);
    expect(course.lessons[3].prerequisites).toEqual(['lesson-3']);
    expect(course.lessons[0].prerequisites).toEqual([]);
  });

  it('gives the remaining lessons the earlier ones as context and their real position', async () => {
    mockCompletion
      .mockResolvedValueOnce(JSON.stringify(lesson(3)))
      .mockResolvedValueOnce(JSON.stringify(lesson(4)));

    const progress: Array<{ currentLesson?: number; totalLessons?: number }> = [];
    await generateLessonsFromPlan('Source', plan, settings, {
      alreadyGenerated: [lesson(1), lesson(2)],
      onProgress: (event) => progress.push(event),
    });

    const firstPrompt = JSON.stringify(mockCompletion.mock.calls[0]);
    expect(firstPrompt).toContain('Lesson 2');

    const generating = progress.filter((event) => event.currentLesson !== undefined);
    expect(generating[0]).toMatchObject({ currentLesson: 3, totalLessons: 4 });
    expect(generating.at(-1)).toMatchObject({ currentLesson: 4, totalLessons: 4 });
  });

  it('regenerates from the first divergence when the plan changed after the interrupt', async () => {
    const edited: CoursePlan = {
      ...plan,
      lessons: [
        plan.lessons[0],
        { ...plan.lessons[1], id: 'lesson-2-renamed', title: 'Renamed' },
        plan.lessons[2],
        plan.lessons[3],
      ],
    };
    mockCompletion
      .mockResolvedValueOnce(JSON.stringify({ ...lesson(2), id: 'lesson-2-renamed' }))
      .mockResolvedValueOnce(JSON.stringify(lesson(3)))
      .mockResolvedValueOnce(JSON.stringify(lesson(4)));

    const course = await generateLessonsFromPlan('Source', edited, settings, {
      alreadyGenerated: [lesson(1), lesson(2)],
    });

    // lesson-1 still matches, so it is kept; everything from the rename is rebuilt.
    expect(mockCompletion).toHaveBeenCalledTimes(3);
    expect(course.lessons.map((l) => l.id)).toEqual([
      'lesson-1',
      'lesson-2-renamed',
      'lesson-3',
      'lesson-4',
    ]);
    expect(course.lessons[1].prerequisites).toEqual(['lesson-1']);
  });

  it('hands back each finished lesson before a cancel can discard it', async () => {
    const seen: string[] = [];
    mockCompletion
      .mockResolvedValueOnce(JSON.stringify(lesson(1)))
      .mockResolvedValueOnce(JSON.stringify(lesson(2)))
      .mockRejectedValueOnce(new DOMException('Generation cancelled', 'AbortError'));

    await expect(
      generateLessonsFromPlan('Source', plan, settings, {
        onLessonGenerated: (lesson_) => seen.push(lesson_.id),
      })
    ).rejects.toMatchObject({ name: 'AbortError' });

    // The accumulated array is local and never returned on a throw, so this callback
    // is the only way the caller can persist the two lessons already paid for.
    expect(seen).toEqual(['lesson-1', 'lesson-2']);
  });

  it('returns the restored course untouched when nothing is left to generate', async () => {
    const course = await generateLessonsFromPlan('Source', plan, settings, {
      alreadyGenerated: [lesson(1), lesson(2), lesson(3), lesson(4)],
    });

    expect(mockCompletion).not.toHaveBeenCalled();
    expect(course.lessons).toHaveLength(4);
    expect(course.lessons[3].prerequisites).toEqual(['lesson-3']);
  });
});
