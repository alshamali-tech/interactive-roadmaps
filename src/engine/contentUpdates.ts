/**
 * Content-update tracking — how learners find out a lesson is new or changed.
 *
 * The curriculum ships as static data (TS modules + JSON bundles merged in
 * graph.ts). Before this store, nothing told a returning learner that a lesson
 * had been added or edited: `progress.ts` only remembers completed ids, and a
 * completed lesson stayed silently "completed" forever after an edit.
 *
 * Mechanism:
 * - Every lesson gets a fingerprint: a hash of its canonical JSON (sorted keys,
 *   array order preserved). ANY edit — markdown, widget props, title, tags,
 *   prerequisites, metadata.version — changes the fingerprint. Authors do not
 *   have to remember to bump a version for detection to work (bumping is still
 *   recommended as the human-facing signal shown in the lesson header).
 * - The store remembers `{ lessonId: fingerprint }` for lessons the learner has
 *   opened, plus a one-time baseline.
 *
 * Baseline semantics (deliberate):
 * - First visit ever (no persisted store): ALL current lessons are seeded as
 *   seen, so a brand-new learner is not greeted by 96 "NEW" badges. Badges are
 *   for *returning* learners.
 * - After baseline: an id with no record is NEW (added since their last visit);
 *   a record whose fingerprint differs is UPDATED (changed since they last
 *   opened it — or since baseline, if they never opened it). Opening a lesson
 *   records its current fingerprint and clears the badge.
 *
 * Scope: built-in curriculum tracks only. Generated custom courses
 * (localCourses/IndexedDB) are the learner's own content and get no badges.
 * Like the sidebar store, this is per-device UI state and is intentionally NOT
 * part of the backup bundle — a new device simply re-baselines.
 *
 * The fingerprint is a change detector, not a security primitive: two
 * independent 32-bit hashes (FNV-1a + sdbm) over the canonical JSON. A collision
 * would at worst hide one badge; it cannot corrupt content or progress.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lesson } from '@/curriculum/schema';
import { registeredFingerprint } from '@/curriculum/fingerprints';

export type LessonUpdateStatus = 'new' | 'updated' | 'seen';

// ─── Canonical JSON + fingerprint (pure, unit-tested) ────────────────────────

/**
 * Deterministic JSON: object keys sorted recursively, array order preserved
 * (widget order is meaningful). `undefined` normalizes to null so an optional
 * field being absent vs explicitly undefined cannot flip a fingerprint.
 * Formatting/whitespace of the source file never matters — we hash parsed data.
 */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/** FNV-1a 32-bit. */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** sdbm 32-bit — independent of FNV-1a, so the pair acts as a 64-bit digest. */
function sdbm(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (str.charCodeAt(i) + (h << 6) + (h << 16) - h) | 0;
  }
  return h >>> 0;
}

/**
 * Lesson objects are immutable content data (module-level TS constants or
 * parsed JSON bundles), so caching by object identity is safe and keeps the
 * sidebar's per-render classification cheap even at ~100 lessons.
 */
const fingerprintCache = new WeakMap<object, string>();

/**
 * Pure fingerprint over a lesson's canonical JSON — the change detector itself.
 * Exported so catalogFreshness.test.ts can pin the gen-time catalog fingerprint
 * equal to this runtime computation over the hydrated (Zod-parsed) lesson.
 */
export function computeLessonFingerprint(lesson: Lesson): string {
  const canonical = canonicalJson(lesson);
  return (
    fnv1a(canonical).toString(16).padStart(8, '0') +
    sdbm(canonical).toString(16).padStart(8, '0')
  );
}

export function lessonFingerprint(lesson: Lesson): string {
  // Catalog-built skeleton lessons carry a precomputed fingerprint of their FULL
  // content, so update detection is correct before the content lazy-loads. The
  // entry stays valid after hydration (content is filled in place with exactly
  // the data the fingerprint was computed from).
  const precomputed = registeredFingerprint(lesson);
  if (precomputed !== undefined) return precomputed;
  const cached = fingerprintCache.get(lesson);
  if (cached !== undefined) return cached;
  const fp = computeLessonFingerprint(lesson);
  fingerprintCache.set(lesson, fp);
  return fp;
}

/**
 * Classify one lesson against the seen map.
 * Before the baseline exists, unknown lessons classify as 'seen' — this is what
 * prevents a first render (before the baseline effect runs) from flashing NEW
 * badges at a first-time visitor.
 */
export function classifyLesson(
  lesson: Lesson,
  seen: Record<string, string>,
  baselineDone: boolean
): LessonUpdateStatus {
  const previous = seen[lesson.id];
  if (previous === undefined) return baselineDone ? 'new' : 'seen';
  return previous === lessonFingerprint(lesson) ? 'seen' : 'updated';
}

// ─── Store ───────────────────────────────────────────────────────────────────

interface ContentUpdatesState {
  /** True once the one-time baseline seeding has run on this device. */
  baselineDone: boolean;
  /** lessonId → fingerprint at the time it was baselined or last opened. */
  seen: Record<string, string>;

  /**
   * Idempotent. First call seeds every current lesson as seen (no badges for
   * first-time visitors). Later calls only prune ids that no longer exist in
   * the curriculum, so the store cannot grow without bound.
   */
  ensureBaseline: (lessons: Lesson[]) => void;

  /** Record a lesson's current fingerprint (called when it is opened). */
  markSeen: (lesson: Lesson) => void;
}

export const useContentUpdatesStore = create<ContentUpdatesState>()(
  persist(
    (set, get) => ({
      baselineDone: false,
      seen: {},

      ensureBaseline: (lessons) => {
        const { baselineDone, seen } = get();
        if (!baselineDone) {
          const seeded: Record<string, string> = {};
          for (const lesson of lessons) seeded[lesson.id] = lessonFingerprint(lesson);
          set({ baselineDone: true, seen: seeded });
          return;
        }
        const live = new Set(lessons.map((l) => l.id));
        const stale = Object.keys(seen).filter((id) => !live.has(id));
        if (stale.length === 0) return; // no write → no needless re-render
        const next = { ...seen };
        for (const id of stale) delete next[id];
        set({ seen: next });
      },

      markSeen: (lesson) =>
        set((state) => ({
          seen: { ...state.seen, [lesson.id]: lessonFingerprint(lesson) },
        })),
    }),
    {
      name: 'interactive-roadmaps-content-updates',
      partialize: (state) => ({ baselineDone: state.baselineDone, seen: state.seen }),
    }
  )
);
