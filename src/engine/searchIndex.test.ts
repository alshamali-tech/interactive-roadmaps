import { describe, it, expect } from 'vitest';
import { buildSearchIndex, searchLessons } from './searchIndex';
import { tracks } from '@/curriculum/graph';

const index = buildSearchIndex();

describe('searchIndex', () => {
  it('indexes every lesson in the live curriculum', () => {
    const total = tracks.reduce((s, t) => s + t.modules.reduce((a, m) => a + m.lessons.length, 0), 0);
    expect(index.length).toBe(total);
    expect(index.length).toBeGreaterThan(0);
    // Each entry carries the context the dialog renders.
    for (const e of index) {
      expect(e.trackTitle).toBeTruthy();
      expect(e.moduleTitle).toBeTruthy();
    }
  });

  it('finds a lesson by a distinctive title word', () => {
    const hits = searchLessons('consistent hashing', index);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].title.toLowerCase()).toContain('consistent');
  });

  it('empty query returns nothing', () => {
    expect(searchLessons('', index)).toEqual([]);
    expect(searchLessons('   ', index)).toEqual([]);
  });

  it('multi-token queries are AND (every token must match)', () => {
    const hits = searchLessons('consistent zzzzznotaword', index);
    expect(hits).toEqual([]);
  });

  it('matches tags and descriptions, not just titles', () => {
    // 'redis' is a tag on caching lessons even where the title omits it.
    const hits = searchLessons('redis', index);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('ranks a title-prefix match above a description-only match', () => {
    const entries = [
      { id: 'a', title: 'Caching Strategies', description: '', tags: [], trackId: 'backend', trackTitle: 'B', moduleId: 'm', moduleTitle: 'M', difficulty: 'intermediate', minutes: 30 },
      { id: 'b', title: 'Something Else', description: 'mentions caching in passing', tags: [], trackId: 'backend', trackTitle: 'B', moduleId: 'm', moduleTitle: 'M', difficulty: 'intermediate', minutes: 30 },
    ];
    const hits = searchLessons('caching', entries);
    expect(hits[0].id).toBe('a');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
  });

  it('is deterministic for the same query', () => {
    const a = searchLessons('design', index).map((h) => h.id);
    const b = searchLessons('design', index).map((h) => h.id);
    expect(a).toEqual(b);
  });
});
