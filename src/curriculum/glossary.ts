/**
 * Glossary — the shared vocabulary of the curriculum, with cross-links.
 *
 * Data lives in glossary.json (single source of truth: the prerender script
 * reads the SAME file to emit the static /glossary page, so the no-JS site and
 * the app can never drift). Every term links to the real lessons that teach it
 * (ids verified against the live census by glossary.test.ts), and `seeAlso`
 * links terms to each other.
 *
 * `termsInLesson` powers the "Key terms" chips on a lesson page: it matches the
 * term and its aliases against the lesson's prose with code stripped, so a word
 * that only appears inside a code sample does not earn a chip. Pure + React-free
 * so the matching is unit-testable.
 */
import glossaryData from './glossary.json';

export interface GlossaryTerm {
  /** URL-safe anchor id, e.g. 'consistent-hashing' → /glossary#consistent-hashing */
  slug: string;
  /** Display name, e.g. 'Database index' */
  term: string;
  /** Lowercase match variants (plural forms, abbreviations, the bare core word). */
  aliases: string[];
  definition: string;
  /** Real lesson ids where this term is taught — verified by glossary.test.ts. */
  lessonIds: string[];
  /** Slugs of related glossary terms. */
  seeAlso: string[];
}

export const GLOSSARY: GlossaryTerm[] = glossaryData.terms;

/** Most chips a lesson shows — a vocabulary hint, not an index dump. */
export const MAX_LESSON_TERMS = 12;

const BY_SLUG = new Map(GLOSSARY.map((t) => [t.slug, t]));
export function termBySlug(slug: string): GlossaryTerm | undefined {
  return BY_SLUG.get(slug);
}

/**
 * Strip the parts of markdown that are not prose: fenced code, inline code,
 * widget markers, HTML comments, and link/image URLs (labels are kept).
 * Mirrors the prerender's stripMarkdown so chips and static pages agree on
 * what counts as "mentioned in this lesson".
 */
function stripForMatch(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\{\{widget:[^}]+\}\}/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Word-boundary matcher for one variant; internal spaces match any whitespace. */
function variantRegex(variant: string): RegExp {
  const body = escapeRe(variant.toLowerCase()).replace(/\\ /g, '\\s+');
  return new RegExp('\\b' + body + '\\b', 'i');
}

// Compiled once at module load: 90 terms × a few variants, reused per lesson.
const MATCHERS: Array<{ term: GlossaryTerm; regexes: RegExp[] }> = GLOSSARY.map((term) => ({
  term,
  regexes: [term.term, ...term.aliases].map(variantRegex),
}));

/**
 * The glossary terms mentioned in a lesson (prose + title + tags), sorted by
 * slug and capped at MAX_LESSON_TERMS. `extra` carries the title/tags string.
 */
export function termsInLesson(markdown: string, extra = ''): GlossaryTerm[] {
  const hay = (extra + ' ' + stripForMatch(markdown)).toLowerCase();
  const hits: GlossaryTerm[] = [];
  for (const { term, regexes } of MATCHERS) {
    if (regexes.some((r) => r.test(hay))) hits.push(term);
  }
  hits.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return hits.slice(0, MAX_LESSON_TERMS);
}

/**
 * Filter terms for the glossary page. Multi-token queries are AND across
 * term + aliases + definition; an empty query returns the full list.
 */
export function searchGlossary(query: string): GlossaryTerm[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return GLOSSARY;
  return GLOSSARY.filter((t) => {
    const hay = (t.term + ' ' + t.aliases.join(' ') + ' ' + t.definition).toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
}
