/**
 * Backup export/import tests. The Dexie table is faked, since jsdom has no IndexedDB.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildBundle,
  parseBundle,
  restoreBundle,
  bundleSummary,
  type BackupBundle,
} from './backup';

const bulkPut = vi.fn();
const toArray = vi.fn();

vi.mock('./localCourses', () => ({
  db: { courses: { bulkPut: (...args: unknown[]) => bulkPut(...args), toArray: () => toArray() } },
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
    expect(bundle.version).toBe(1);
    expect(bundleSummary(bundle)).toContain('1 course(s)');
    expect(bundleSummary(bundle)).toContain('1 study session(s)');
  });

  it('omits API keys unless explicitly asked', async () => {
    localStorage.setItem(
      'interactive-roadmaps-settings',
      JSON.stringify({ aiSettings: { provider: 'groq', apiKey: 'gsk_secret', model: 'x' } })
    );

    const safe = await buildBundle();
    expect(safe.settings?.aiSettings).not.toHaveProperty('apiKey');
    expect(safe.settings?.aiSettings).toMatchObject({ provider: 'groq', model: 'x' });
    expect(safe.includedApiKeys).toBe(false);
    expect(safe.warnings.join(' ')).toMatch(/API keys were excluded/);

    const withKeys = await buildBundle({ includeApiKeys: true });
    expect(withKeys.settings?.aiSettings).toHaveProperty('apiKey', 'gsk_secret');
    expect(withKeys.includedApiKeys).toBe(true);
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
    expect(parsed.includedApiKeys).toBe(false);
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
    includedApiKeys: false,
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
