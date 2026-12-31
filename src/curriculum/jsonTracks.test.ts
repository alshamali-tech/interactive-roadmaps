/**
 * Tests for the JSON curriculum loader (src/curriculum/jsonTracks.ts).
 *
 * Two layers:
 *  1. buildJsonTracks is pure — exercised with synthetic fixtures so ordering,
 *     merging, and every error path are covered without touching real content.
 *  2. loadJsonTracks runs against whatever actually ships — a smoke check that
 *     the real glob + merge never throws and keeps the Lesson contract, plus a
 *     proof that the `_drafts` exclusion is what keeps drafts inert (the
 *     unfiltered glob must still see them, or the test would pass vacuously).
 */
import { describe, it, expect } from 'vitest';
import { buildJsonTracks, loadJsonTracks, parseContentFiles, JsonModuleBundleSchema } from './jsonTracks';
import type { Lesson } from './schema';

// ─── fixtures ────────────────────────────────────────────────────────────────

const lesson = (id: string, prerequisites: string[] = []): Lesson => ({
  id,
  title: `Lesson ${id}`,
  prerequisites,
  metadata: { difficulty: 'beginner', estimatedMinutes: 5, tags: ['test'], version: '1.0.0' },
  content: { markdown: `# ${id}\n\nBody.`, widgets: [] },
});

const bundle = (over: {
  trackId?: string;
  trackTitle?: string;
  trackDescription?: string;
  moduleId?: string;
  order?: number;
  lessons?: Lesson[];
} = {}) => ({
  kind: 'track-module',
  track: {
    id: over.trackId ?? 'backend',
    title: over.trackTitle ?? 'Backend Engineering',
    description: over.trackDescription ?? 'Server-side engineering.',
  },
  module: {
    id: over.moduleId ?? 'module-x',
    title: 'Module X',
    description: 'A module.',
    order: over.order ?? 10,
  },
  lessons: over.lessons ?? [lesson('a')],
});

const entry = (path: string, data: unknown) => ({ path, data });

// ─── pure builder ────────────────────────────────────────────────────────────

describe('buildJsonTracks', () => {
  it('accepts a minimal valid bundle and preserves lesson data', () => {
    const l = lesson('be-http', []);
    const { tracks, errors } = buildJsonTracks([entry('m1.json', bundle({ lessons: [l] }))]);
    expect(errors).toEqual([]);
    expect(tracks).toHaveLength(1);
    expect(tracks[0].id).toBe('backend');
    expect(tracks[0].modules).toHaveLength(1);
    expect(tracks[0].modules[0].lessons[0]).toEqual(l);
  });

  it('merges modules of one track and orders them by (order, id)', () => {
    const { tracks, errors } = buildJsonTracks([
      entry('c.json', bundle({ moduleId: 'module-c', order: 20, lessons: [lesson('c1')] })),
      entry('b.json', bundle({ moduleId: 'module-b', order: 10, lessons: [lesson('b1')] })),
      entry('a.json', bundle({ moduleId: 'module-a', order: 10, lessons: [lesson('a1')] })),
    ]);
    expect(errors).toEqual([]);
    expect(tracks).toHaveLength(1);
    expect(tracks[0].modules.map((m) => m.id)).toEqual(['module-a', 'module-b', 'module-c']);
  });

  it('orders tracks by id, independent of file order', () => {
    const { tracks, errors } = buildJsonTracks([
      entry('z.json', bundle({ trackId: 'zeta', moduleId: 'module-z', lessons: [lesson('z1')] })),
      entry('a.json', bundle({ trackId: 'alpha', moduleId: 'module-a', lessons: [lesson('a1')] })),
    ]);
    expect(errors).toEqual([]);
    expect(tracks.map((t) => t.id)).toEqual(['alpha', 'zeta']);
  });

  it('rejects duplicate lesson ids across files and names both files', () => {
    const { tracks, errors } = buildJsonTracks([
      entry('one.json', bundle({ moduleId: 'module-one', lessons: [lesson('dup')] })),
      entry('two.json', bundle({ moduleId: 'module-two', lessons: [lesson('dup')] })),
    ]);
    expect(tracks).toEqual([]);
    expect(errors.join('\n')).toContain('duplicate lesson id "dup"');
    expect(errors.join('\n')).toContain('one.json');
    expect(errors.join('\n')).toContain('two.json');
  });

  it('rejects duplicate module ids across files', () => {
    const { errors } = buildJsonTracks([
      entry('one.json', bundle({ moduleId: 'module-same', lessons: [lesson('a')] })),
      entry('two.json', bundle({ moduleId: 'module-same', lessons: [lesson('b')] })),
    ]);
    expect(errors.join('\n')).toContain('duplicate module id "module-same"');
  });

  it('rejects conflicting track metadata for the same track id', () => {
    const { errors } = buildJsonTracks([
      entry('one.json', bundle({ moduleId: 'module-one', trackTitle: 'Backend', lessons: [lesson('one1')] })),
      entry('two.json', bundle({ moduleId: 'module-two', trackTitle: 'Different Title', lessons: [lesson('two1')] })),
    ]);
    expect(errors.join('\n')).toContain('conflicts with');
  });

  it('requires explicit prerequisites on every lesson (no schema default)', () => {
    const data = bundle();
    delete (data.lessons[0] as Partial<Lesson>).prerequisites;
    const { errors } = buildJsonTracks([entry('m.json', data)]);
    expect(errors.join('\n')).toContain('prerequisites');
  });

  it('requires explicit content.widgets on every lesson (no schema default)', () => {
    const data = bundle();
    delete (data.lessons[0].content as { widgets?: unknown }).widgets;
    const { errors } = buildJsonTracks([entry('m.json', data)]);
    expect(errors.join('\n')).toContain('widgets');
  });

  it('attributes invalid lesson fields to their file and field path', () => {
    const bad = lesson('bad');
    (bad.metadata as { difficulty: string }).difficulty = 'expert';
    const { tracks, errors } = buildJsonTracks([entry('bad.json', bundle({ lessons: [bad] }))]);
    expect(tracks).toEqual([]);
    expect(errors.join('\n')).toContain('bad.json');
    expect(errors.join('\n')).toContain('difficulty');
  });

  it('rejects an empty lessons array', () => {
    const { errors } = buildJsonTracks([entry('m.json', bundle({ lessons: [] }))]);
    expect(errors.join('\n')).toContain('lessons');
  });

  it('rejects non-kebab ids and invalid order values', () => {
    const badId = bundle({ moduleId: 'Module_X' });
    const badOrder = bundle({ moduleId: 'module-ok', order: -1 });
    const floatOrder = bundle({ moduleId: 'module-ok2', order: 1.5 });
    expect(buildJsonTracks([entry('a.json', badId)]).errors.join('\n')).toContain('kebab-case');
    expect(buildJsonTracks([entry('b.json', badOrder)]).errors.length).toBeGreaterThan(0);
    expect(buildJsonTracks([entry('c.json', floatOrder)]).errors.length).toBeGreaterThan(0);
  });

  it('is atomic: one invalid bundle yields no tracks at all', () => {
    const { tracks, errors } = buildJsonTracks([
      entry('good.json', bundle({ moduleId: 'module-good' })),
      entry('bad.json', { kind: 'track-module' }),
    ]);
    expect(errors.length).toBeGreaterThan(0);
    expect(tracks).toEqual([]);
  });
});

describe('JsonModuleBundleSchema', () => {
  it('rejects a wrong kind literal', () => {
    const data = { ...bundle(), kind: 'track_module' };
    expect(JsonModuleBundleSchema.safeParse(data).success).toBe(false);
  });
});

// ─── the real content tree ───────────────────────────────────────────────────

describe('parseContentFiles (raw text in, entries + problems out)', () => {
  it('turns a malformed bundle into a message naming the file and position', () => {
    // "trailing characters" was the failure that used to abort `vite build` with no
    // file name at all.
    const text = '{"kind":"track-module","lessons":[]}]]';
    const { entries, problems } = parseContentFiles({ '../content/x/bad.json': text });

    expect(entries).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('../content/x/bad.json');
    expect(problems[0]).toMatch(/not valid JSON/);
    expect(problems[0]).toMatch(/line \d+, column \d+/);
  });

  it('accepts a valid track-module bundle', () => {
    const bundle = { kind: 'track-module', track: {}, module: {}, lessons: [] };
    const { entries, problems } = parseContentFiles({
      '../content/x/good.json': JSON.stringify(bundle),
    });

    expect(problems).toEqual([]);
    expect(entries).toEqual([{ path: '../content/x/good.json', data: bundle }]);
  });

  it('ignores non-content JSON without reporting a problem', () => {
    const { entries, problems } = parseContentFiles({
      '../content/x/topics.json': JSON.stringify({ estimates: { lessons: 3 } }),
    });

    expect(entries).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('reports a non-string payload instead of throwing', () => {
    const { problems } = parseContentFiles({ '../content/x/weird.json': 42 as unknown as string });
    expect(problems[0]).toMatch(/expected raw file text, received number/);
  });

  it('quotes the offending text so a long single-line bundle is findable', () => {
    const padded = `{"lessons": [ ${JSON.stringify({ id: 'a' })} ` + 'x'.repeat(60);
    const { problems } = parseContentFiles({ '../content/x/big.json': padded });

    expect(problems[0]).toContain('near:');
  });
});

describe('loadJsonTracks (shipped content)', () => {
  it('loads without throwing and keeps the Lesson contract', async () => {
    const tracks = await loadJsonTracks();
    expect(Array.isArray(tracks)).toBe(true);
    const lessons = tracks.flatMap((t) => t.modules).flatMap((m) => m.lessons);
    for (const l of lessons) {
      expect(Array.isArray(l.prerequisites)).toBe(true);
      expect(Array.isArray(l.content.widgets)).toBe(true);
    }
    const ids = lessons.map((l) => l.id);
    expect([...new Set(ids)]).toHaveLength(ids.length);
  });

  it('excludes _drafts from the live glob (and the exclusion is not vacuous)', () => {
    // Keep these patterns in sync with loadJsonTracks in jsonTracks.ts —
    // import.meta.glob requires literal patterns, so they cannot be shared.
    // `?raw` so a malformed content file cannot abort the test run the way a
    // JSON-module glob does — the loader owns that diagnosis now.
    const live = import.meta.glob(['../content/**/*.json', '!../content/_drafts/**'], {
      eager: true,
      query: '?raw',
      import: 'default',
    }) as Record<string, string>;
    const all = import.meta.glob('../content/**/*.json', {
      eager: true,
      query: '?raw',
      import: 'default',
    }) as Record<string, string>;

    expect(Object.keys(live).some((k) => k.includes('_drafts'))).toBe(false);
    // Non-vacuous guard: JSON drafts exist today, so the unfiltered glob MUST
    // see them — proving the negation pattern is what excludes them. If drafts
    // are ever all promoted/removed, update this guard deliberately.
    expect(Object.keys(all).some((k) => k.includes('_drafts'))).toBe(true);
  });
});
