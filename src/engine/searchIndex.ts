/**
 * Cross-lesson search — a metadata-only index over the synchronous catalog spine.
 *
 * Every lesson's title, description, tags, track and module are already available
 * on first paint (graph.ts builds them from catalog.gen.ts without fetching any
 * lesson body), so search works instantly and offline, and never pulls the ~1.2 MB
 * content corpus into the entry just to find a lesson. Full-prose search would
 * need the hydrated bodies; that is a deliberate future step, not this one.
 *
 * Pure + React-free so the ranking is unit-testable (searchIndex.test.ts).
 */
import { tracks } from '@/curriculum/graph';

export interface SearchEntry {
  id: string;
  title: string;
  description: string;
  tags: string[];
  trackId: string;
  trackTitle: string;
  moduleId: string;
  moduleTitle: string;
  difficulty: string;
  minutes: number;
}

export interface SearchHit extends SearchEntry {
  score: number;
}

/** Flatten the live curriculum into a searchable list (built once). */
export function buildSearchIndex(): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const t of tracks) {
    for (const m of t.modules) {
      for (const l of m.lessons) {
        out.push({
          id: l.id,
          title: l.title,
          description: l.description ?? '',
          tags: l.metadata.tags,
          trackId: t.id,
          trackTitle: t.title,
          moduleId: m.id,
          moduleTitle: m.title,
          difficulty: l.metadata.difficulty,
          minutes: l.metadata.estimatedMinutes,
        });
      }
    }
  }
  return out;
}

/**
 * Rank lessons for a query. Multi-token queries are AND (every token must match
 * somewhere); per-token score favours title prefix > title word > title substring >
 * tags > description. Ties break by track display order, then title, so results are
 * deterministic. An empty query returns nothing (the dialog shows a hint instead).
 */
export function searchLessons(query: string, index: SearchEntry[], limit = 12): SearchHit[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const trackRank = new Map(tracks.map((t, i) => [t.id, i]));
  const hits: SearchHit[] = [];
  for (const entry of index) {
    const title = entry.title.toLowerCase();
    const tags = entry.tags.join(' ').toLowerCase();
    const desc = entry.description.toLowerCase();
    let total = 0;
    let matchedAll = true;
    for (const tok of tokens) {
      let s = 0;
      if (title.startsWith(tok)) s = 6;
      else if (new RegExp('\\b' + escapeRe(tok)).test(title)) s = 4;
      else if (title.includes(tok)) s = 3;
      else if (tags.includes(tok)) s = 2;
      else if (desc.includes(tok)) s = 1;
      if (s === 0) {
        matchedAll = false;
        break;
      }
      total += s;
    }
    if (matchedAll) hits.push({ ...entry, score: total });
  }
  hits.sort(
    (a, b) =>
      b.score - a.score ||
      (trackRank.get(a.trackId) ?? 99) - (trackRank.get(b.trackId) ?? 99) ||
      (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)
  );
  return hits.slice(0, limit);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
