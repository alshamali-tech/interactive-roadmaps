/**
 * Catalog integrity — the two guarantees the metadata/content split rests on.
 *
 * 1. FRESHNESS: catalog.gen.ts must equal what gen-catalog.mjs produces from the
 *    live corpus. An author who edits a bundle without regenerating fails here
 *    (and in validate-content.mjs), so a stale catalog cannot ship.
 *
 * 2. FINGERPRINT EQUIVALENCE: the gen-time fingerprint (raw lesson + the exact
 *    Zod default table) must equal the runtime's pure computeLessonFingerprint
 *    over the hydrated, Zod-PARSED lesson — for EVERY lesson. This is what keeps
 *    returning learners' stored "seen" fingerprints matching (no UPDATED-badge
 *    storm) and proves the mjs default table has not drifted from the schema.
 *    If a schema default changes, this fails loudly across the affected lessons.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildCatalog, catalogFileText } from '../../scripts/gen-catalog.mjs';
import { catalog } from './catalog.gen';
import { tracks, ensureAllContent } from './graph';
import { computeLessonFingerprint } from '@/engine/contentUpdates';
import type { Lesson } from './schema';

describe('curriculum catalog', () => {
  it('catalog.gen.ts is fresh (matches the live corpus byte-for-byte)', () => {
    const expected = catalogFileText(buildCatalog());
    const actual = readFileSync(join(process.cwd(), 'src', 'curriculum', 'catalog.gen.ts'), 'utf8');
    expect(actual).toBe(expected);
  });

  it('is non-vacuous: the catalog and the skeleton describe the same lessons', () => {
    const catIds = catalog.tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons.map((l) => l.id)));
    const liveIds = tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons.map((l) => l.id)));
    expect(catIds.length).toBeGreaterThan(0);
    expect([...liveIds].sort()).toEqual([...catIds].sort());
  });

  it('gen fingerprint equals the runtime fingerprint for every lesson (no badge drift)', async () => {
    await ensureAllContent();
    const byId = new Map<string, Lesson>(
      tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons)).map((l) => [l.id, l])
    );
    const mismatches: string[] = [];
    for (const t of buildCatalog().tracks) {
      for (const m of t.modules) {
        for (const cl of m.lessons) {
          const hydrated = byId.get(cl.id);
          if (!hydrated) {
            mismatches.push(`${cl.id}: missing from skeleton`);
            continue;
          }
          if (computeLessonFingerprint(hydrated) !== cl.fingerprint) {
            mismatches.push(cl.id);
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});