import type { Track } from './schema';
import { loadJsonTracks } from './jsonTracks';

/**
 * The shipped curriculum is now 100% JSON-authored.
 *
 * The legacy TypeScript demo tracks (`track-software-engineering` and
 * `ai-engineer`) were removed: they were placeholders, not the real courses,
 * and the real Backend track ships as `kind: "track-module"` bundles under
 * src/content/backend/. New tracks (System Design, Software Architecture) will
 * be authored the same way — drop JSON bundles in, no edit here.
 *
 * Every live bundle under src/content/** (drafts excluded) is merged by the
 * loader; see src/curriculum/jsonTracks.ts for the bundle contract.
 */
/**
 * Pedagogical track order (owner decision): backend first, then system-design,
 * then software-architecture (the completed/in-progress theory spine), then dsa
 * (the interview/retrieval companion that reuses backend complexity and indexes),
 * then the product arc frontend -> fullstack (fullstack cites fe-* prerequisites),
 * then ai-productivity (cross-cutting; its deep modules reuse the backend AI modules,
 * and its everyday lessons are cherry-pickable any time under the open curriculum).
 * The loader sorts tracks by id, which would otherwise interleave
 * them alphabetically; this explicit list is the display policy only. Unknown/new
 * track ids sort after the listed ones (by id), so shipping a new track still
 * requires no edit here — only a deliberate re-ordering does.
 */
const TRACK_ORDER = [
  'backend',
  'system-design',
  'software-architecture',
  'dsa',
  'frontend',
  'fullstack',
  'ai-productivity',
];
const trackRank = (id: string): number => {
  const i = TRACK_ORDER.indexOf(id);
  return i === -1 ? TRACK_ORDER.length : i;
};

export const tracks: Track[] = [...loadJsonTracks()].sort(
  (a, b) => trackRank(a.id) - trackRank(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
);
