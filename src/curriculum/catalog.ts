/**
 * Metadata-only catalog types.
 *
 * The generated `catalog.gen.ts` (scripts/gen-catalog.mjs) is the synchronous
 * spine of the curriculum: every lesson's identity, DAG position and display
 * metadata, plus a content fingerprint — but NOT its markdown/widgets, which are
 * lazy-loaded per bundle by graph.ts. Keeping the catalog small is what lets the
 * home page paint without fetching the ~1.2 MB gzip content corpus.
 *
 * `bundle` is the import.meta.glob key (relative to src/curriculum) that loads
 * the lesson's full content on demand.
 */
import type { Difficulty } from './schema';

export interface CatalogLesson {
  id: string;
  title: string;
  description?: string;
  prerequisites: string[];
  metadata: {
    difficulty: Difficulty;
    estimatedMinutes: number;
    tags: string[];
    version: string;
  };
  /** Widget `type` per widget, in authored order — drives counts/badges without content. */
  widgetTypes: string[];
  /**
   * contentUpdates fingerprint of the FULL parsed lesson, precomputed at gen
   * time so update badges work before the content is hydrated. Pinned equal to
   * the runtime computation by catalogFreshness.test.ts.
   */
  fingerprint: string;
}

export interface CatalogModule {
  id: string;
  title: string;
  description: string;
  order: number;
  /** import.meta.glob key for this module's bundle (lazy content load). */
  bundle: string;
  lessons: CatalogLesson[];
}

export interface CatalogTrack {
  id: string;
  title: string;
  description: string;
  modules: CatalogModule[];
}

export interface CurriculumCatalog {
  tracks: CatalogTrack[];
}