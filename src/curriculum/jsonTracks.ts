/**
 * JSON curriculum loader — the hybrid content path.
 *
 * Authored content can now ship as pure-data JSON bundles instead of TypeScript
 * modules. A bundle is ONE module of a track:
 *
 *   {
 *     "kind": "track-module",
 *     "track":  { "id": "backend", "title": "...", "description": "..." },
 *     "module": { "id": "module-backend-http-apis", "title": "...", "description": "...", "order": 20 },
 *     "lessons": [ ...GeneratedLesson-shaped objects... ]
 *   }
 *
 * Why this exists: lessons are already 100% JSON-serializable (every widget prop
 * is data — even sandbox code is a string), and the app already renders generated
 * courses from pure JSON at runtime (localCourses/CustomCourse). Making authored
 * tracks JSON-first removes the fragile "inject JSON into a .ts array" string
 * surgery that the MCP promote path relied on, and lets new modules ship without
 * editing graph.ts.
 *
 * Contract:
 * - Live bundles live anywhere under src/content/** EXCEPT src/content/_drafts/**
 *   (drafts stay inert until promoted).
 * - Only files with `kind: "track-module"` are loaded. Other JSON (metadata,
 *   plans) is ignored by the loader; the validation suite flags a lessons-bearing
 *   file whose kind is missing/wrong so a typo cannot silently drop a module.
 * - Lessons must state `prerequisites` and `content.widgets` explicitly — the same
 *   contract the `Lesson` type enforces for TS content. JSON has no tsc to catch
 *   an omission, so the schema requires them rather than defaulting.
 * - Module display order is the explicit numeric `order` (ties broken by id);
 *   tracks are ordered by id. No reliance on filesystem enumeration order.
 * - `buildJsonTracks` reports every error (file + field path) and is strict: a bad
 *   bundle never half-merges. `loadJsonTracks` is deliberately more forgiving at
 *   runtime — it skips the offending file, logs each problem with its path, and keeps
 *   the rest of the curriculum loadable, because one malformed JSON file must not be
 *   able to blank the whole app. Authoring errors are caught first by
 *   contentValidation.test.ts (full GeneratedLessonSchema per lesson) and schema.test.ts
 *   (DAG check on the merged graph).
 */
import { z } from 'zod';
import { GeneratedLessonSchema, WidgetConfigSchema } from '@/engine/generatorSchema';
import type { Lesson, Module, Track } from './schema';

const KEBAB_ID = /^[a-z0-9][a-z0-9-]*$/;

const JsonTrackRefSchema = z.object({
  id: z.string().regex(KEBAB_ID, 'track id must be kebab-case'),
  title: z.string().min(1),
  description: z.string(),
});

const JsonModuleMetaSchema = z.object({
  id: z.string().regex(KEBAB_ID, 'module id must be kebab-case'),
  title: z.string().min(1),
  description: z.string(),
  /** Explicit display order within the track (0-based, integers). */
  order: z.number().int().min(0),
});

/**
 * A live JSON content file. Lessons reuse GeneratedLessonSchema but override
 * `prerequisites` and `content.widgets` to be REQUIRED (no schema defaults), so
 * authored JSON cannot lean on defaults the way generated lessons may.
 */
export const JsonModuleBundleSchema = z.object({
  kind: z.literal('track-module'),
  track: JsonTrackRefSchema,
  module: JsonModuleMetaSchema,
  lessons: z
    .array(
      GeneratedLessonSchema.extend({
        prerequisites: z.array(z.string()),
        content: z.object({
          markdown: z.string(),
          widgets: z.array(WidgetConfigSchema),
        }),
      })
    )
    .min(1),
});

export type JsonModuleBundle = z.infer<typeof JsonModuleBundleSchema>;

export interface BundleEntry {
  /** Repo-relative (glob) path — used to attribute every error to its file. */
  path: string;
  data: unknown;
}

/**
 * Pure builder: validated bundles → merged tracks. Kept separate from the glob
 * so it is unit-testable with synthetic fixtures and so importing this module
 * never throws on bad content (only loadJsonTracks decides to throw).
 *
 * Returns ALL errors (per file, per field) rather than stopping at the first.
 * When any error exists, no tracks are returned — a half-merged curriculum is
 * worse than a loud failure.
 */
export function buildJsonTracks(entries: BundleEntry[]): { tracks: Track[]; errors: string[] } {
  const errors: string[] = [];
  const valid: { path: string; bundle: JsonModuleBundle }[] = [];

  for (const { path, data } of entries) {
    const result = JsonModuleBundleSchema.safeParse(data);
    if (!result.success) {
      for (const issue of result.error.issues) {
        const field = issue.path.join('.') || '(root)';
        errors.push(`${path}: ${field}: ${issue.message}`);
      }
      continue;
    }
    valid.push({ path, bundle: result.data });
  }

  // Cross-file integrity: unique lesson/module ids, consistent track metadata.
  const lessonOwner = new Map<string, string>();
  const moduleOwner = new Map<string, string>();
  const trackMeta = new Map<string, { title: string; description: string; path: string }>();

  for (const { path, bundle } of valid) {
    const t = bundle.track;
    const prevTrack = trackMeta.get(t.id);
    if (!prevTrack) {
      trackMeta.set(t.id, { title: t.title, description: t.description, path });
    } else if (prevTrack.title !== t.title || prevTrack.description !== t.description) {
      errors.push(
        `${path}: track "${t.id}" title/description conflicts with ${prevTrack.path} — all modules of a track must declare identical track metadata`
      );
    }

    const m = bundle.module;
    const prevModule = moduleOwner.get(m.id);
    if (prevModule) {
      errors.push(`${path}: duplicate module id "${m.id}" (also declared in ${prevModule})`);
    } else {
      moduleOwner.set(m.id, path);
    }

    for (const lesson of bundle.lessons) {
      const prevLesson = lessonOwner.get(lesson.id);
      if (prevLesson) {
        errors.push(`${path}: duplicate lesson id "${lesson.id}" (also declared in ${prevLesson})`);
      } else {
        lessonOwner.set(lesson.id, path);
      }
    }
  }

  if (errors.length > 0) return { tracks: [], errors };

  // Group by track; order modules by (order, id); order tracks by id.
  const groups = new Map<string, { title: string; description: string; modules: { order: number; module: Module }[] }>();
  for (const { bundle } of valid) {
    const t = bundle.track;
    let group = groups.get(t.id);
    if (!group) {
      group = { title: t.title, description: t.description, modules: [] };
      groups.set(t.id, group);
    }
    const lessons: Lesson[] = bundle.lessons;
    group.modules.push({
      order: bundle.module.order,
      module: {
        id: bundle.module.id,
        title: bundle.module.title,
        description: bundle.module.description,
        lessons,
      },
    });
  }

  const tracks: Track[] = [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, group]) => ({
      id,
      title: group.title,
      description: group.description,
      modules: group.modules
        .sort((x, y) => x.order - y.order || (x.module.id < y.module.id ? -1 : x.module.id > y.module.id ? 1 : 0))
        .map((entry) => entry.module),
    }));

  return { tracks, errors };
}

/**
 * Turn a JSON syntax error into a `line:col` pointer.
 *
 * V8 reports only a character offset ("at position 39968"), which is useless inside an
 * 80 KB content bundle. Converting it to line/column and quoting the surrounding text
 * is what makes the message actionable instead of a guess.
 */
function describeJsonError(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = /position (\d+)/.exec(message);
  if (!match) return message;

  const offset = Number(match[1]);
  if (!Number.isFinite(offset)) return message;

  const upto = text.slice(0, offset);
  const line = upto.split('\n').length;
  const column = offset - (upto.lastIndexOf('\n') + 1) + 1;
  const around = text.slice(Math.max(0, offset - 40), offset + 40).replace(/\s+/g, ' ');
  // V8 already appends "(line L column C)" on recent runtimes; don't say it twice.
  const cleaned = message.replace(/\s*\(line \d+ column \d+\)/, '');

  return `${cleaned} at line ${line}, column ${column} — near: …${around}…`;
}

/**
 * Load every live JSON bundle and merge it into tracks. Called once by graph.ts.
 *
 * Files are read as **raw text** (`?raw`) rather than as JSON modules, and that is the
 * point. With `import: 'default'` Vite parses every matched file at build time, so a
 * single malformed content bundle aborts `vite build` with a bare
 * `builtin:vite-json … trailing characters at line 1 column 39971` and nothing runs —
 * one bad file took down every track. Raw text keeps the failure inside our own
 * try/catch, where it can be attributed to a file and skipped.
 *
 * A file that cannot be parsed, or whose bundle fails validation, is dropped with a
 * loud per-file report; the rest of the curriculum still loads. Authoring mistakes are
 * still caught strictly by contentValidation.test.ts — the test suite is where an
 * author should meet them, but the app must not go white-screen over them.
 *
 * The glob is a compile-time Vite transform (literal patterns required), placed inside
 * this function so merely importing the module — as the validation tests do — never
 * executes content loading. `_drafts` is excluded: drafts stay inert until promoted.
 */
/**
 * Pure: raw file map → loadable entries + per-file problems. Kept separate from the
 * glob so malformed content, silent skips and the error wording are unit-testable
 * with synthetic fixtures, exactly like `buildJsonTracks`.
 */
export function parseContentFiles(files: Record<string, unknown>): {
  entries: BundleEntry[];
  problems: string[];
} {
  const problems: string[] = [];
  const entries: BundleEntry[] = [];

  for (const [path, text] of Object.entries(files)) {
    if (typeof text !== 'string') {
      problems.push(`${path}: expected raw file text, received ${typeof text}.`);
      continue;
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (error) {
      problems.push(`${path}: not valid JSON — ${describeJsonError(text, error)}`);
      continue;
    }

    // Other JSON under src/content (plans, topic maps) is not curriculum content.
    if (data && typeof data === 'object' && (data as { kind?: unknown }).kind === 'track-module') {
      entries.push({ path, data });
    }
  }

  return { entries, problems };
}

/**
 * Lazy bundle loaders. The glob is NON-eager: each matched file becomes its own
 * chunk fetched only when its thunk is awaited. This is what takes the ~1.2 MB
 * gzip content corpus off the entry's critical path — graph.ts builds a tiny
 * metadata skeleton synchronously and calls loadBundleLessons() for the one
 * bundle a lesson needs. `?raw` keeps a malformed file inside our own try/catch
 * (a JSON-module glob would abort the build on one bad file). `_drafts` excluded.
 *
 * Module-scope is safe: a non-eager glob only creates thunks, it fetches nothing
 * until awaited, so importing this module (as the validation tests do) never
 * loads content.
 */
const bundleLoaders = import.meta.glob(['../content/**/*.json', '!../content/_drafts/**'], {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

/** Every live bundle key (for ensureAllContent / tests). */
export function bundleKeys(): string[] {
  return Object.keys(bundleLoaders);
}

function reportProblems(problems: string[]): void {
  if (problems.length === 0) return;
  console.error(
    [
      `[curriculum] ${problems.length} problem(s) in JSON content — the affected module(s) were skipped; the rest of the curriculum loaded:`,
      ...problems.map((problem) => `  - ${problem}`),
      'Fix the file(s) above. The same rules are checked by `npx vitest run src/engine/contentValidation.test.ts`.',
    ].join('\n')
  );
}

/**
 * Load ONE bundle's lessons (Zod-parsed, defaults filled) by its glob key.
 * Used by graph.ts to hydrate a skeleton lesson's markdown/widgets on demand.
 * A bad bundle reports and yields [] rather than throwing, so one malformed file
 * cannot blank a lesson page that the catalog already lists.
 */
export async function loadBundleLessons(bundle: string): Promise<Lesson[]> {
  const loader = bundleLoaders[bundle];
  if (!loader) throw new Error(`[curriculum] unknown bundle key "${bundle}"`);
  const text = await loader();
  const { entries, problems } = parseContentFiles({ [bundle]: text });
  const { tracks, errors } = buildJsonTracks(entries);
  reportProblems([...problems, ...errors]);
  if (errors.length > 0) return [];
  return tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons));
}

/**
 * Load and merge EVERY live bundle. Async now (the glob is lazy). Used by the
 * loader smoke test and by graph.ensureAllContent() in tests that need full
 * content. The app itself never calls this at boot — that was the slow path.
 *
 * Forgiving at runtime: a file that cannot be parsed or validated is dropped
 * with a loud per-file report; the rest of the curriculum still loads.
 */
export async function loadJsonTracks(): Promise<Track[]> {
  const files: Record<string, string> = {};
  await Promise.all(
    Object.entries(bundleLoaders).map(async ([key, load]) => {
      files[key] = await load();
    })
  );

  const { entries, problems } = parseContentFiles(files);

  let { tracks, errors } = buildJsonTracks(entries);

  if (errors.length > 0) {
    problems.push(...errors);
    // Drop only the implicated files and merge what remains, so one bad module
    // cannot hide all the others.
    const bad = new Set(
      errors
        .map((message) => /^([^:]+\.json):/.exec(message)?.[1])
        .filter((path): path is string => Boolean(path))
    );
    ({ tracks, errors } = buildJsonTracks(entries.filter((entry) => !bad.has(entry.path))));
    if (errors.length > 0) problems.push(...errors);
  }

  reportProblems(problems);
  return tracks;
}
