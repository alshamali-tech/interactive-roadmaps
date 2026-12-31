/**
 * Type declarations for scripts/gen-catalog.mjs.
 *
 * catalogFreshness.test.ts imports { buildCatalog, catalogFileText } from the
 * .mjs script. Under `moduleResolution: bundler` + `strict`, TypeScript resolves
 * a `.mjs` import to an adjacent `.d.mts`; without this file `tsc -b` fails with
 * TS7016 ("implicitly has an 'any' type"). These shapes mirror what the script
 * actually emits (see gen-catalog.mjs) and what catalog.gen.ts / the test consume.
 */

export interface CatalogLesson {
  id: string;
  title: string;
  description?: string;
  prerequisites: string[];
  metadata: {
    difficulty: 'beginner' | 'intermediate' | 'advanced';
    estimatedMinutes: number;
    tags: string[];
    version: string;
  };
  widgetTypes: string[];
  /** FNV-1a + sdbm over the canonical, Zod-defaulted lesson (16 hex chars). */
  fingerprint: string;
}

export interface CatalogModule {
  id: string;
  title: string;
  description?: string;
  order: number;
  /** Bundle path relative to src/curriculum, matching jsonTracks.ts glob keys. */
  bundle: string;
  lessons: CatalogLesson[];
}

export interface CatalogTrack {
  id: string;
  title: string;
  description?: string;
  modules: CatalogModule[];
}

export interface CatalogData {
  tracks: CatalogTrack[];
}

/** Canonical JSON with sorted object keys (exact port of contentUpdates.ts). */
export function canonicalJson(value: unknown): string;

/** 16-hex-char content fingerprint of a raw lesson (applies no defaults). */
export function fingerprintOf(lesson: unknown): string;

/** Strip unknown keys + fill the exact Zod default table (raw -> parsed shape). */
export function withDefaults(raw: unknown): unknown;

/** Read the live corpus and build the metadata catalog (pure). */
export function buildCatalog(): CatalogData;

/** Deterministic catalog.gen.ts file text for a catalog (byte-stable). */
export function catalogFileText(cat: CatalogData): string;

/** Build + write src/curriculum/catalog.gen.ts; returns a small summary. */
export function generate(): {
  out: string;
  bytes: number;
  tracks: number;
  lessons: number;
  widgets: number;
};
