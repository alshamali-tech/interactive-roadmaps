/**
 * Glossary integrity + matching tests.
 *
 * The data is only useful if every link resolves: each term's lessonIds must be
 * real lessons in the live curriculum, seeAlso must point at real terms, and the
 * lesson-page matcher must ignore code (a word inside a code sample is not the
 * lesson teaching the term). These pin all of that.
 */
import { describe, it, expect } from 'vitest';
import { tracks } from '@/curriculum/graph';
import {
  GLOSSARY,
  MAX_LESSON_TERMS,
  termsInLesson,
  searchGlossary,
  termBySlug,
} from './glossary';

const liveLessonIds = new Set(
  tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons.map((l) => l.id)))
);
const slugs = new Set(GLOSSARY.map((t) => t.slug));

describe('glossary data integrity', () => {
  it('is non-vacuous and has unique, URL-safe slugs', () => {
    expect(GLOSSARY.length).toBeGreaterThan(50);
    expect(slugs.size).toBe(GLOSSARY.length);
    for (const t of GLOSSARY) {
      expect(t.slug).toMatch(/^[a-z0-9-]+$/);
      expect(t.term.trim().length).toBeGreaterThan(0);
      expect(t.definition.length).toBeGreaterThanOrEqual(40);
    }
  });

  it('every lessonId resolves to a real lesson in the live curriculum', () => {
    const broken: string[] = [];
    for (const t of GLOSSARY) {
      expect(t.lessonIds.length).toBeGreaterThan(0);
      expect(new Set(t.lessonIds).size).toBe(t.lessonIds.length);
      for (const id of t.lessonIds) {
        if (!liveLessonIds.has(id)) broken.push(`${t.slug} -> ${id}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('seeAlso links resolve to real terms and never to the term itself', () => {
    const broken: string[] = [];
    for (const t of GLOSSARY) {
      for (const s of t.seeAlso) {
        if (!slugs.has(s)) broken.push(`${t.slug} -> ${s}`);
        if (s === t.slug) broken.push(`${t.slug} -> self`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('aliases are lowercase, non-empty strings', () => {
    for (const t of GLOSSARY) {
      for (const a of t.aliases) {
        expect(a).toBe(a.toLowerCase());
        expect(a.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('termBySlug round-trips', () => {
    expect(termBySlug('consistent-hashing')?.term).toBe('Consistent hashing');
    expect(termBySlug('no-such-term')).toBeUndefined();
  });
});

describe('termsInLesson (lesson-page chips)', () => {
  it('matches prose mentions but ignores fenced code, inline code and widget markers', () => {
    const md = [
      'A cache keeps a hot copy near the reader.',
      '',
      '```js',
      'const cache = new Map(); // code mention must NOT count',
      '```',
      '',
      'Inline `cache` also must not count. {{widget:be-caching-widget-1}}',
      '',
      '## Why TTL matters',
      '',
      'A TTL bounds staleness; Redis is a common cache server.',
    ].join('\n');
    const hits = termsInLesson(md, 'Caching strategies caching redis').map((t) => t.slug);
    expect(hits).toContain('cache');
    expect(hits).toContain('ttl');
    expect(hits).toContain('redis');
    expect(hits).not.toContain('kafka');
  });

  it('a word that appears ONLY in code earns no chip', () => {
    const md = '```\ncache cache cache\n```\n`cache`\n{{widget:x}}';
    expect(termsInLesson(md)).toEqual([]);
  });

  it('respects word boundaries (cachet is not cache) but matches the bare core word', () => {
    const hits = termsInLesson('He had great cachet. The array index is zero-based.').map(
      (t) => t.slug
    );
    expect(hits).not.toContain('cache');
    expect(hits).toContain('index');
  });

  it('matches aliases and abbreviations (K8s, Big O, N+1, publish/subscribe)', () => {
    const hits = termsInLesson(
      'We run K8s in prod, measure Big O growth, beware the N+1 problem, and use publish/subscribe.'
    ).map((t) => t.slug);
    expect(hits).toContain('kubernetes');
    expect(hits).toContain('big-o');
    expect(hits).toContain('n-plus-one');
    expect(hits).toContain('pub-sub');
  });

  it('matches the short forms of longer display terms', () => {
    const md =
      'Put the job on a queue. The agent calls a tool. Retry the call. ' +
      'The watermark advances. An MCP server exposes tools. Set a strict CSP. ' +
      'DDD tactical patterns. OAuth flows. Count the token budget. ' +
      'The aggregate root guards invariants. Manage it with IaC. A blue-green switch.';
    const hits = termsInLesson(md).map((t) => t.slug);
    for (const slug of [
      'queue',
      'agent',
      'retry',
      'watermark',
      'mcp',
      'csp',
      'ddd',
      'oauth',
      'token',
      'aggregate',
      'iac',
      'blue-green',
    ]) {
      expect(hits).toContain(slug);
    }
  });

  it('caps at MAX_LESSON_TERMS and returns deterministic slug order', () => {
    const md = GLOSSARY.map((t) => t.term).join(' ');
    const hits = termsInLesson(md);
    expect(hits.length).toBe(MAX_LESSON_TERMS);
    const slugsHit = hits.map((t) => t.slug);
    expect(slugsHit).toEqual([...slugsHit].sort());
  });

  it('empty input yields no chips', () => {
    expect(termsInLesson('')).toEqual([]);
  });
});

describe('searchGlossary (page filter)', () => {
  it('AND-matches tokens across term, aliases and definition', () => {
    expect(searchGlossary('hash password').map((t) => t.slug)).toContain('hashing');
    expect(searchGlossary('k8s').map((t) => t.slug)).toEqual(['kubernetes']);
  });

  it('empty query returns everything; a nonsense query returns nothing', () => {
    expect(searchGlossary('').length).toBe(GLOSSARY.length);
    expect(searchGlossary('zzz-not-a-term')).toEqual([]);
  });
});
