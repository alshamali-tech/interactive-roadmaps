/**
 * Backup export/import tests. The Dexie table is faked, since jsdom has no IndexedDB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildBundle,
  parseBundle,
  restoreBundle,
  bundleSummary,
  mergeSrsCards,
  mergeSignals,
  srsCardsOf,
  signalsOf,
  buildCourseShare,
  parseCourseShare,
  type BackupBundle,
} from './backup';

const bulkPut = vi.fn();
const toArray = vi.fn();
const saveGeneratedCourse = vi.fn();

vi.mock('./localCourses', () => ({
  db: { courses: { bulkPut: (...args: unknown[]) => bulkPut(...args), toArray: () => toArray() } },
  saveGeneratedCourse: (...args: unknown[]) => saveGeneratedCourse(...args),
}));

const course = {
  id: 'custom-1',
  title: 'RAG basics',
  description: 'd',
  lessons: [],
  createdAt: new Date('2026-01-01'),
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  toArray.mockResolvedValue([course]);
});

describe('buildBundle', { timeout: 10000 }, () => {
  it('collects courses, progress, settings and study sessions', async () => {
    localStorage.setItem('interactive-roadmaps-progress', JSON.stringify({ completedLessons: ['a'] }));
    localStorage.setItem(
      'interactive-roadmaps-settings',
      JSON.stringify({ aiSettings: { provider: 'groq', apiKey: 'gsk_secret', model: 'x' } })
    );
    localStorage.setItem(
      'interactive-roadmaps-study-sessions',
      JSON.stringify({ sessions: [{ id: 'study-1', config: { topic: 'T' } }], activeSessionId: null })
    );

    const bundle = await buildBundle();

    expect(bundle.courses).toHaveLength(1);
    expect(bundle.studySessions).toHaveLength(1);
    expect(bundle.version).toBe(2);
    expect(bundleSummary(bundle)).toContain('1 course(s)');
    expect(bundleSummary(bundle)).toContain('1 study session(s)');
  });

  it('v2 also collects the review queue and the rubric evidence', async () => {
    localStorage.setItem(
      'interactive-roadmaps-srs',
      JSON.stringify({ state: { cards: { 'be-redis': { lessonId: 'be-redis', box: 2, dueDay: 100, addedDay: 90, reviews: 3 } } }, version: 0 })
    );
    localStorage.setItem(
      'interactive-roadmaps-signals',
      JSON.stringify({ state: { widgets: {}, gates: { 'be-proj-crud/correctness': 9 }, attest: { 'be-proj-crud/tests': 5 } }, version: 0 })
    );

    const bundle = await buildBundle();
    expect(Object.keys(srsCardsOf(bundle.srs))).toEqual(['be-redis']);
    expect(signalsOf(bundle.signals).gates['be-proj-crud/correctness']).toBe(9);
    expect(bundleSummary(bundle)).toContain('1 review card(s)');
    expect(bundleSummary(bundle)).toContain('2 rubric evidence entr(ies)');
  });

  it('never exports API keys — there is no opt-in', async () => {
    localStorage.setItem(
      'interactive-roadmaps-settings',
      JSON.stringify({ aiSettings: { provider: 'groq', apiKey: 'gsk_secret', model: 'x' } })
    );

    const safe = await buildBundle();
    expect(safe.settings?.aiSettings).not.toHaveProperty('apiKey');
    expect(safe.settings?.aiSettings).toMatchObject({ provider: 'groq', model: 'x' });
    expect(safe.warnings.join(' ')).toMatch(/API keys are never exported/);
    // The persisted envelope shape is covered in backupKeys.test.ts.
    expect(JSON.stringify(safe)).not.toContain('gsk_secret');
  });

  it('survives an unreadable IndexedDB instead of throwing', async () => {
    toArray.mockRejectedValue(new Error('quota'));
    const bundle = await buildBundle();
    expect(bundle.courses).toEqual([]);
    expect(bundle.warnings.join(' ')).toMatch(/could not be read/);
  });

  it('ignores corrupt localStorage entries', async () => {
    localStorage.setItem('interactive-roadmaps-study-sessions', '{oops');
    const bundle = await buildBundle();
    expect(bundle.studySessions).toEqual([]);
  });
});

describe('parseBundle', () => {
  it('rejects non-JSON, wrong app and wrong version', () => {
    expect(() => parseBundle('nope{')).toThrow(/not valid JSON/);
    expect(() => parseBundle(JSON.stringify({ app: 'other' }))).toThrow(/not an Interactive Roadmaps/);
    expect(() =>
      parseBundle(JSON.stringify({ app: 'interactive-roadmaps', version: 99, courses: [] }))
    ).toThrow(/Unsupported backup version/);
    expect(() =>
      parseBundle(JSON.stringify({ app: 'interactive-roadmaps', version: 1 }))
    ).toThrow(/courses array/);
  });

  it('accepts a valid bundle and normalises missing fields', () => {
    const parsed = parseBundle(
      JSON.stringify({ app: 'interactive-roadmaps', version: 1, courses: [course] })
    );
    expect(parsed.studySessions).toEqual([]);
    expect(parsed.progress).toBeNull();
    expect(parsed.settings).toBeNull();
  });
});

describe('restoreBundle', () => {
  const bundle: BackupBundle = {
    version: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    app: 'interactive-roadmaps',
    courses: [course],
    progress: { completedLessons: ['a'] },
    settings: { aiSettings: { provider: 'groq', model: 'x' } },
    studySessions: [{ id: 'study-1' } as never],
    warnings: [],
  };

  it('upserts courses and writes every storage slice', async () => {
    const result = await restoreBundle(bundle);

    expect(bulkPut).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      courses: 1,
      progress: true,
      settings: true,
      studySessions: 1,
      reviewCards: 0,
      rubricEvidence: 0,
      warnings: [],
    });
    // zustand/persist reads `{ state, version }`. The earlier version of this test
    // asserted a bare slice, which is exactly the shape that rehydrates to nothing —
    // see backupRehydrate.test.ts for the end-to-end check.
    expect(JSON.parse(localStorage.getItem('interactive-roadmaps-progress') ?? '{}')).toEqual({
      state: { completedLessons: ['a'] },
      version: 0,
    });
    expect(
      JSON.parse(localStorage.getItem('interactive-roadmaps-study-sessions') ?? '{}').state.sessions
    ).toHaveLength(1);
  });

  it('converts stringified dates back into Date objects', async () => {
    const serialized = parseBundle(
      JSON.stringify({
        app: 'interactive-roadmaps',
        version: 1,
        courses: [{ id: 'custom-1', title: 'RAG', lessons: [], createdAt: '2026-01-01T00:00:00.000Z' }],
      })
    );

    await restoreBundle(serialized);
    const put = bulkPut.mock.calls[0][0] as Array<{ createdAt: Date }>;
    expect(put[0].createdAt).toBeInstanceOf(Date);
  });

  it('skips storage writes when a slice is absent', async () => {
    await restoreBundle({ ...bundle, progress: null, settings: null, studySessions: [] });
    expect(localStorage.getItem('interactive-roadmaps-progress')).toBeNull();
    expect(localStorage.getItem('interactive-roadmaps-settings')).toBeNull();
  });

  it('reports zero courses if IndexedDB rejects, without throwing', async () => {
    bulkPut.mockRejectedValueOnce(new Error('denied'));
    const result = await restoreBundle(bundle);
    expect(result.courses).toBe(0);
  });
});

describe('v2 records: review queue + rubric evidence', () => {
  const card = (box: number, reviews: number, dueDay: number) => ({
    lessonId: 'be-redis', box, dueDay, addedDay: 1, reviews,
  });

  it('keeps the more advanced card (box, then reviews, then earlier due day)', () => {
    const local = { 'be-redis': card(3, 4, 200) };
    expect(mergeSrsCards(local, { 'be-redis': card(1, 9, 100) })['be-redis'].box).toBe(3);
    expect(mergeSrsCards(local, { 'be-redis': card(4, 1, 300) })['be-redis'].box).toBe(4);
    expect(mergeSrsCards(local, { 'be-redis': card(3, 7, 300) })['be-redis'].reviews).toBe(7);
    expect(mergeSrsCards(local, { 'be-redis': card(3, 4, 150) })['be-redis'].dueDay).toBe(150);
    expect(mergeSrsCards(local, { 'be-queues': card(0, 0, 90) })['be-queues'].box).toBe(0);
  });

  it('drops malformed cards instead of writing them into the store', () => {
    const raw = { state: { cards: {
      good: card(1, 1, 10),
      bad1: { lessonId: 'x', box: 'nope', dueDay: 1 },
      bad2: null,
      bad3: { box: 1, dueDay: 2 },
    } } };
    expect(Object.keys(srsCardsOf(raw))).toEqual(['good']);
    expect(srsCardsOf(null)).toEqual({});
    expect(srsCardsOf({ state: { cards: 7 } })).toEqual({});
  });

  it('merges evidence additively and never inflates counters on re-import', () => {
    const a = signalsOf({ state: { widgets: { 'l/w': { outcome: 'pass', at: 10, runs: 3 } }, gates: { 'l/c': 8 }, attest: { 'l/t': 5 } } });
    const b = signalsOf({ state: { widgets: { 'l/w': { outcome: 'run', at: 20, runs: 2 } }, gates: { 'l/c': 11 }, attest: { 'l/t': 9 } } });
    const once = mergeSignals(a, b);
    expect(once.gates['l/c']).toBe(11);
    expect(once.attest['l/t']).toBe(9);
    expect(once.widgets['l/w']).toEqual({ outcome: 'pass', at: 20, runs: 3 });
    expect(mergeSignals(once, b)).toEqual(once);
  });

  it('a v1 file still imports and simply carries neither record', async () => {
    const v1 = parseBundle(JSON.stringify({ app: 'interactive-roadmaps', version: 1, courses: [] }));
    const result = await restoreBundle(v1);
    expect(result.reviewCards).toBe(0);
    expect(result.rubricEvidence).toBe(0);
    expect(localStorage.getItem('interactive-roadmaps-srs')).toBeNull();
    expect(localStorage.getItem('interactive-roadmaps-signals')).toBeNull();
  });

  it('writes both slices in the envelope zustand reads back', async () => {
    const parsed = parseBundle(JSON.stringify({
      app: 'interactive-roadmaps', version: 2, courses: [],
      srs: { state: { cards: { 'be-redis': card(2, 2, 120) } }, version: 0 },
      signals: { state: { widgets: {}, gates: { 'be-proj-crud/correctness': 10 }, attest: {} }, version: 0 },
    }));
    const result = await restoreBundle(parsed);
    expect(result.reviewCards).toBe(1);
    expect(result.rubricEvidence).toBe(1);
    expect(JSON.parse(localStorage.getItem('interactive-roadmaps-srs') ?? '{}').state.cards['be-redis'].box).toBe(2);
    expect(JSON.parse(localStorage.getItem('interactive-roadmaps-signals') ?? '{}').state.gates['be-proj-crud/correctness']).toBe(10);
  });
});

describe('sharing one course', () => {
  const lesson = {
    id: 'lesson-1',
    title: 'Idempotency keys',
    metadata: { difficulty: 'beginner', estimatedMinutes: 10, tags: ['api'] },
    content: { markdown: 'Body text.', widgets: [] },
  };
  const full = {
    id: 'custom-9', title: 'Retries', description: 'd', lessons: [lesson], createdAt: new Date('2026-01-01'),
  } as never;

  it('exports content only — no id, date, progress or settings', () => {
    const share = buildCourseShare(full);
    const text = JSON.stringify(share);
    expect(share.kind).toBe('course');
    expect(text).not.toContain('custom-9');
    expect(text).not.toContain('createdAt');
    expect(text).not.toContain('apiKey');
    expect(parseCourseShare(text).lessons).toHaveLength(1);
  });

  it('rejects a non-course file, a wrong version and an invalid course', () => {
    expect(() => parseCourseShare('nope{')).toThrow(/not valid JSON/);
    expect(() => parseCourseShare(JSON.stringify({ app: 'other', kind: 'course' }))).toThrow(/not an Interactive Roadmaps course file/);
    expect(() => parseCourseShare(JSON.stringify({ app: 'interactive-roadmaps', kind: 'course', version: 9 }))).toThrow(/Unsupported course file version/);
    expect(() => parseCourseShare(JSON.stringify({ app: 'interactive-roadmaps', kind: 'course', version: 1, course: { title: 'x', description: 'd', lessons: [] } }))).toThrow(/invalid/);
  });

  it('a backup file is not accepted as a course file', () => {
    expect(() => parseCourseShare(JSON.stringify({ app: 'interactive-roadmaps', version: 2, courses: [] }))).toThrow(/course file/);
  });
});
