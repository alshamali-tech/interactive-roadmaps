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
export const tracks: Track[] = [...loadJsonTracks()];
