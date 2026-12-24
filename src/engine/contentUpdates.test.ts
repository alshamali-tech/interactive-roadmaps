/**
 * Tests for content-update tracking (src/engine/contentUpdates.ts).
 *
 * Two layers:
 *  1. Pure helpers — canonicalJson / lessonFingerprint / classifyLesson — with
 *     synthetic lessons, so detection is proven independent of real content.
 *  2. The zustand store — baseline seeding, NEW/UPDATED classification across
 *     visits, markSeen clearing, and stale-id pruning. State is reset between
 *     tests; jsdom provides localStorage for the persist middleware.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  canonicalJson,
  lessonFingerprint,
  classifyLesson,
  useContentUpdatesStore,
} from './contentUpdates';
import type { Lesson } from '@/curriculum/schema';

// Fresh object every call — lessonFingerprint caches by object identity, which
// is correct for immutable curriculum data but means tests must not mutate a
// previously-hashed object in place.
const makeLesson = (id: string, markdown = '# Body'): Lesson => ({
  id,
  title: `Lesson ${id}`,
  prerequisites: [],
  metadata: { difficulty: 'beginner', estimatedMinutes: 5, tags: ['test'], version: '1.0.0' },
  content: { markdown, widgets: [] },
});

beforeEach(() => {
  useContentUpdatesStore.setState({ baselineDone: false, seen: {} });
  window.localStorage.removeItem('interactive-roadmaps-content-updates');
});

describe('canonicalJson', () => {
  it('is invariant to object key order, recursively', () => {
    const a = { x: 1, nested: { b: 2, a: 1 }, list: [{ q: 1, p: 2 }] };
    const b = { nested: { a: 1, b: 2 }, list: [{ p: 2, q: 1 }], x: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it('preserves array order (widget order is meaningful)', () => {
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it('normalizes undefined to null so absent-vs-undefined cannot flip a hash', () => {
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson({ a: undefined })).toBe(canonicalJson({ a: null }));
  });
});

describe('lessonFingerprint', () => {
  it('is stable across key reordering of the same data', () => {
    const a = makeLesson('fp-a');
    const reordered: Lesson = {
      content: a.content,
      metadata: a.metadata,
      prerequisites: a.prerequisites,
      title: a.title,
      id: a.id,
    };
    expect(lessonFingerprint(a)).toBe(lessonFingerprint(reordered));
  });

  it('changes when the markdown changes', () => {
    expect(lessonFingerprint(makeLesson('fp-b', '# v1'))).not.toBe(
      lessonFingerprint(makeLesson('fp-b', '# v2'))
    );
  });

  it('changes when a widget prop changes', () => {
    const base = makeLesson('fp-c');
    const w1 = { ...base, content: { ...base.content, widgets: [{ id: 'w', type: 'sandbox' as const, props: { inputType: 'text' as const, outputType: 'text' as const, initialState: 'a' } }] } };
    const w2 = { ...w1, content: { ...w1.content, widgets: [{ ...w1.content.widgets[0], props: { ...w1.content.widgets[0].props, initialState: 'b' } }] } };
    expect(lessonFingerprint(w1)).not.toBe(lessonFingerprint(w2));
  });

  it('changes when metadata.version is bumped (even with identical body)', () => {
    const a = makeLesson('fp-d');
    const bumped: Lesson = { ...a, metadata: { ...a.metadata, version: '1.1.0' } };
    expect(lessonFingerprint(a)).not.toBe(lessonFingerprint(bumped));
  });
});

describe('classifyLesson', () => {
  it('treats unknown lessons as seen BEFORE the baseline (no first-visit badge flash)', () => {
    expect(classifyLesson(makeLesson('x'), {}, false)).toBe('seen');
  });

  it('flags an unknown lesson as new after the baseline', () => {
    expect(classifyLesson(makeLesson('x'), {}, true)).toBe('new');
  });

  it('returns seen when the fingerprint matches and updated when it differs', () => {
    const lesson = makeLesson('y', '# original');
    const seen = { y: lessonFingerprint(lesson) };
    expect(classifyLesson(lesson, seen, true)).toBe('seen');
    const edited = makeLesson('y', '# edited');
    expect(classifyLesson(edited, seen, true)).toBe('updated');
  });
});

describe('useContentUpdatesStore', () => {
  it('baselines every current lesson as seen (first visit → no badges)', () => {
    const lessons = [makeLesson('l1'), makeLesson('l2')];
    useContentUpdatesStore.getState().ensureBaseline(lessons);
    const { seen, baselineDone } = useContentUpdatesStore.getState();
    expect(baselineDone).toBe(true);
    for (const lesson of lessons) {
      expect(classifyLesson(lesson, seen, baselineDone)).toBe('seen');
    }
  });

  it('is idempotent: a second baseline does not rewrite state', () => {
    const lessons = [makeLesson('l1')];
    useContentUpdatesStore.getState().ensureBaseline(lessons);
    const first = useContentUpdatesStore.getState().seen;
    useContentUpdatesStore.getState().ensureBaseline(lessons);
    expect(useContentUpdatesStore.getState().seen).toBe(first); // same reference → no re-render
  });

  it('flags lessons added after the baseline as new, and markSeen clears them', () => {
    useContentUpdatesStore.getState().ensureBaseline([makeLesson('old')]);
    const added = makeLesson('added-later');
    let state = useContentUpdatesStore.getState();
    expect(classifyLesson(added, state.seen, state.baselineDone)).toBe('new');
    state.markSeen(added);
    state = useContentUpdatesStore.getState();
    expect(classifyLesson(added, state.seen, state.baselineDone)).toBe('seen');
  });

  it('flags an edited lesson as updated, and opening it clears the badge', () => {
    const original = makeLesson('edit-me', '# first');
    useContentUpdatesStore.getState().ensureBaseline([original]);
    const edited = makeLesson('edit-me', '# second');
    let state = useContentUpdatesStore.getState();
    expect(classifyLesson(edited, state.seen, state.baselineDone)).toBe('updated');
    state.markSeen(edited);
    state = useContentUpdatesStore.getState();
    expect(classifyLesson(edited, state.seen, state.baselineDone)).toBe('seen');
  });

  it('prunes ids that no longer exist in the curriculum', () => {
    useContentUpdatesStore.getState().ensureBaseline([makeLesson('keep'), makeLesson('remove')]);
    expect(useContentUpdatesStore.getState().seen['remove']).toBeDefined();
    useContentUpdatesStore.getState().ensureBaseline([makeLesson('keep')]);
    expect(useContentUpdatesStore.getState().seen['remove']).toBeUndefined();
    expect(useContentUpdatesStore.getState().seen['keep']).toBeDefined();
  });

  it('persists under the project localStorage convention', () => {
    useContentUpdatesStore.getState().ensureBaseline([makeLesson('persist-check')]);
    const raw = window.localStorage.getItem('interactive-roadmaps-content-updates');
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as { state: { baselineDone: boolean; seen: Record<string, string> } };
    expect(parsed.state.baselineDone).toBe(true);
    expect(parsed.state.seen['persist-check']).toBeDefined();
  });
});
