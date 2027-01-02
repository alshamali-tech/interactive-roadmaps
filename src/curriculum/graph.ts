import type { Lesson, Module, Track } from './schema';
import type { CatalogLesson } from './catalog';
import { catalog } from './catalog.gen';
import { registerFingerprint } from './fingerprints';
import { loadBundleLessons } from './jsonTracks';

/**
 * The shipped curriculum is 100% JSON-authored, split into a synchronous
 * METADATA spine and lazy CONTENT.
 *
 * `tracks` is built synchronously from the generated catalog (catalog.gen.ts):
 * every lesson's id, title, description, prerequisites, difficulty, minutes,
 * tags and widget kinds — enough for the home cards, the sidebar, the track map,
 * the DAG and progress, all of which work on first paint without fetching any
 * lesson body. A lesson's `content.markdown` / `content.widgets` start empty and
 * are hydrated in place by ensureLessonContent() when its page opens, fetching
 * only that one bundle. This is what removed the ~1.2 MB gzip content corpus
 * from the entry's critical path (the measured 2,160 ms LCP render delay).
 *
 * Update badges stay correct pre-hydration: each skeleton lesson registers the
 * catalog's precomputed fingerprint (fingerprints.ts), which contentUpdates
 * reads before hashing, so a returning learner sees no false UPDATED storm.
 *
 * New tracks still ship by dropping JSON bundles in + regenerating the catalog
 * (npm run gen:catalog; dev/build do it automatically) — no edit here.
 */

/**
 * Pedagogical track order (owner decision): computer-science first (the
 * foundation for someone completely new to programming), then backend, then system-design,
 * then software-architecture (the completed/in-progress theory spine), then dsa
 * (the interview/retrieval companion that reuses backend complexity and indexes),
 * then the product arc frontend -> fullstack (fullstack cites fe-* prerequisites),
 * then ai-productivity (cross-cutting; its deep modules reuse the backend AI modules,
 * and its everyday lessons are cherry-pickable any time under the open curriculum),
 * then devops (the platform continuation that reuses backend m17/m18/m24/m26).
 * The loader sorts tracks by id, which would otherwise interleave
 * them alphabetically; this explicit list is the display policy only. Unknown/new
 * track ids sort after the listed ones (by id), so shipping a new track still
 * requires no edit here — only a deliberate re-ordering does.
 *
 * NOTE: scripts/prerender.mjs extracts this exact literal by regex to order the
 * static pages identically — keep it a plain string array named TRACK_ORDER.
 */
const TRACK_ORDER = [
  'computer-science',
  'backend',
  'system-design',
  'software-architecture',
  'dsa',
  'frontend',
  'react',
  'fullstack',
  'spring-boot',
  'ai-productivity',
  'devops',
];
const trackRank = (id: string): number => {
  const i = TRACK_ORDER.indexOf(id);
  return i === -1 ? TRACK_ORDER.length : i;
};
const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ─── Synchronous metadata skeleton ──────────────────────────────────────────

interface LessonEntry {
  lesson: Lesson;
  bundle: string;
  widgetCount: number;
}
const lessonIndex = new Map<string, LessonEntry>();
const moduleBundle = new Map<string, string>();

function skeletonLesson(cl: CatalogLesson): Lesson {
  const lesson: Lesson = {
    id: cl.id,
    title: cl.title,
    prerequisites: cl.prerequisites,
    metadata: cl.metadata,
    content: { markdown: '', widgets: [] },
  };
  if (cl.description !== undefined) lesson.description = cl.description;
  // Precomputed fingerprint of the FULL parsed lesson — valid before and after
  // hydration (hydration fills exactly the content it was computed from).
  registerFingerprint(lesson, cl.fingerprint);
  return lesson;
}

export const tracks: Track[] = catalog.tracks
  .map((ct): Track => {
    const modules: Module[] = ct.modules.map((cm) => {
      moduleBundle.set(cm.id, cm.bundle);
      const lessons = cm.lessons.map((cl) => {
        const lesson = skeletonLesson(cl);
        lessonIndex.set(cl.id, { lesson, bundle: cm.bundle, widgetCount: cl.widgetTypes.length });
        return lesson;
      });
      return { id: cm.id, title: cm.title, description: cm.description, lessons };
    });
    return { id: ct.id, title: ct.title, description: ct.description, modules };
  })
  .sort((a, b) => trackRank(a.id) - trackRank(b.id) || byCodePoint(a.id, b.id));

/** Total widget count across the corpus, from metadata (no content needed). */
export const totalWidgetCount: number = catalog.tracks.reduce(
  (s, t) => s + t.modules.reduce((a, m) => a + m.lessons.reduce((b, l) => b + l.widgetTypes.length, 0), 0),
  0
);

export function widgetCountOf(lessonId: string): number {
  return lessonIndex.get(lessonId)?.widgetCount ?? 0;
}

// ─── Lazy content hydration ─────────────────────────────────────────────────

const hydratedBundles = new Set<string>();
const pendingBundles = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let version = 0;

/** Subscribe to content hydration (used by useLessonContent). Returns unsubscribe. */
export function subscribeContent(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify(): void {
  version += 1;
  for (const fn of listeners) fn();
}
/** Monotonic hydration counter (useSyncExternalStore snapshot). */
export function contentVersion(): number {
  return version;
}

/** Hydrate one bundle in place. Idempotent; concurrent calls share one fetch. */
export function ensureBundle(bundle: string): Promise<void> {
  if (hydratedBundles.has(bundle)) return Promise.resolve();
  const existing = pendingBundles.get(bundle);
  if (existing) return existing;
  const p = loadBundleLessons(bundle)
    .then((lessons) => {
      for (const parsed of lessons) {
        const entry = lessonIndex.get(parsed.id);
        if (!entry) continue;
        // In-place mutation keeps the lesson object identity stable (memo deps,
        // the fingerprint registry and progress all key off it).
        entry.lesson.content = parsed.content;
        if (parsed.description !== undefined) entry.lesson.description = parsed.description;
        // Rubric is content-side (not in the metadata catalog); hydrate it so the
        // lesson page can render the grading panel. The registered fingerprint
        // already covers it (computed from the full parsed lesson at gen time).
        if (parsed.rubric !== undefined) entry.lesson.rubric = parsed.rubric;
      }
      hydratedBundles.add(bundle);
      pendingBundles.delete(bundle);
      notify();
    })
    .catch((error) => {
      pendingBundles.delete(bundle); // allow a retry
      throw error;
    });
  pendingBundles.set(bundle, p);
  return p;
}

/** Load the content for one lesson (its whole module bundle). */
export function ensureLessonContent(lessonId: string): Promise<void> {
  const entry = lessonIndex.get(lessonId);
  return entry ? ensureBundle(entry.bundle) : Promise.resolve();
}

export function ensureModuleContent(moduleId: string): Promise<void> {
  const bundle = moduleBundle.get(moduleId);
  return bundle ? ensureBundle(bundle) : Promise.resolve();
}

export function isLessonHydrated(lessonId: string): boolean {
  const entry = lessonIndex.get(lessonId);
  return !!entry && hydratedBundles.has(entry.bundle);
}

/** Load every bundle's content. Tests only — the app never calls this at boot. */
export async function ensureAllContent(): Promise<void> {
  await Promise.all([...new Set(moduleBundle.values())].map((bundle) => ensureBundle(bundle)));
}