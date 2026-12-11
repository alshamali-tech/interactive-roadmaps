/**
 * S8 — resume session tests. Focus: never resume into a wrong state.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveSession,
  loadSession,
  clearSession,
  pendingLessonCount,
  isResumable,
} from './generationSession';
import type { CoursePlan, GeneratedLesson } from './generatorSchema';

const lesson = (id: string): GeneratedLesson => ({
  id,
  title: id,
  metadata: { difficulty: 'beginner', estimatedMinutes: 5, tags: [], version: '1.0.0' },
  prerequisites: [],
  content: { markdown: `${id} body`, widgets: [] },
});

const plan: CoursePlan = {
  title: 'AI Engineer',
  description: 'D',
  lessons: [
    { id: 'lesson-1', title: 'One', suggestedDifficulty: 'beginner', keyPoints: ['a'], widgetSuggestions: [] },
    { id: 'lesson-2', title: 'Two', suggestedDifficulty: 'beginner', keyPoints: ['b'], widgetSuggestions: [] },
    { id: 'lesson-3', title: 'Three', suggestedDifficulty: 'beginner', keyPoints: ['c'], widgetSuggestions: [] },
  ],
};

beforeEach(() => localStorage.clear());

describe('save/load round trip', () => {
  it('persists a partial run and reads it back', () => {
    const ok = saveSession({
      plan,
      sourceContent: 'source text',
      generatedLessons: [lesson('lesson-1')],
    });

    expect(ok).toBe(true);
    const loaded = loadSession();
    expect(loaded?.plan.lessons).toHaveLength(3);
    expect(loaded?.generatedLessons.map((l) => l.id)).toEqual(['lesson-1']);
    expect(loaded?.sourceTruncated).toBe(false);
    expect(pendingLessonCount(loaded!)).toBe(2);
    expect(isResumable(loaded)).toBe(true);
  });

  it('returns null after clearing', () => {
    saveSession({ plan, sourceContent: 'x', generatedLessons: [] });
    clearSession();
    expect(loadSession()).toBeNull();
    expect(isResumable(loadSession())).toBe(false);
  });
});

describe('resumability decisions', () => {
  it('is not resumable when every lesson is already generated', () => {
    saveSession({
      plan,
      sourceContent: 'x',
      generatedLessons: [lesson('lesson-1'), lesson('lesson-2'), lesson('lesson-3')],
    });
    const loaded = loadSession();
    expect(loaded).not.toBeNull();
    expect(isResumable(loaded)).toBe(false);
    expect(pendingLessonCount(loaded!)).toBe(0);
  });

  it('drops a session whose lessons no longer line up with the plan', () => {
    // Simulates plan editing after saving: ids were renumbered, so resuming the
    // stored lessons would write them into the wrong slots.
    localStorage.setItem(
      'interactive-roadmaps-generation-session',
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        plan,
        sourceContent: 'x',
        sourceTruncated: false,
        generatedLessons: [lesson('lesson-7')],
      })
    );

    expect(loadSession()).toBeNull();
  });

  it('ignores a stale version and malformed json', () => {
    localStorage.setItem(
      'interactive-roadmaps-generation-session',
      JSON.stringify({ version: 99, plan, generatedLessons: [], sourceContent: '' })
    );
    expect(loadSession()).toBeNull();

    localStorage.setItem('interactive-roadmaps-generation-session', '}{not json');
    expect(loadSession()).toBeNull();
  });

  it('refuses to resume when the source was dropped and nothing was generated', () => {
    localStorage.setItem(
      'interactive-roadmaps-generation-session',
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        plan,
        sourceContent: '',
        sourceTruncated: true,
        generatedLessons: [],
      })
    );

    // Loadable, but there is nothing to continue: no text and no finished work.
    expect(isResumable(loadSession())).toBe(false);
  });

  it('still offers resume when source was truncated but work exists to rescue', () => {
    localStorage.setItem(
      'interactive-roadmaps-generation-session',
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        plan,
        sourceContent: '',
        sourceTruncated: true,
        generatedLessons: [lesson('lesson-1')],
      })
    );

    expect(isResumable(loadSession())).toBe(true);
  });
});

describe('size handling', () => {
  it('truncates very large source text but keeps the plan and lessons', () => {
    const huge = 'a'.repeat(400_000);
    expect(saveSession({ plan, sourceContent: huge, generatedLessons: [lesson('lesson-1')] })).toBe(
      true
    );

    const loaded = loadSession();
    expect(loaded?.sourceTruncated).toBe(true);
    expect(loaded!.sourceContent.length).toBeLessThan(huge.length);
    expect(loaded?.generatedLessons).toHaveLength(1);
  });
});
