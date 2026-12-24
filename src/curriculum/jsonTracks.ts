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
 * - Invalid live content fails fast with every error listed (file + field path).
 *   CI catches this first: contentValidation.test.ts parses every JSON lesson
 *   with the full GeneratedLessonSchema, and schema.test.ts DAG-checks the merged
 *   graph that graph.ts builds from these tracks.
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
 * Load every live JSON bundle and merge it into tracks. Called once by graph.ts.
 *
 * The glob is a compile-time Vite transform (literal patterns required), placed
 * inside this function so merely importing the module — as the validation tests
 * do — never executes content validation or throws.
 *
 * `_drafts` is excluded: drafts are authored-but-inert until promoted.
 */
export function loadJsonTracks(): Track[] {
  const files = import.meta.glob(['../content/**/*.json', '!../content/_drafts/**'], {
    eager: true,
    import: 'default',
  }) as Record<string, unknown>;

  const entries: BundleEntry[] = [];
  for (const [path, data] of Object.entries(files)) {
    if (data && typeof data === 'object' && (data as { kind?: unknown }).kind === 'track-module') {
      entries.push({ path, data });
    }
  }

  const { tracks, errors } = buildJsonTracks(entries);
  if (errors.length > 0) {
    throw new Error(`Invalid JSON curriculum content:\n${errors.join('\n')}`);
  }
  return tracks;
}
