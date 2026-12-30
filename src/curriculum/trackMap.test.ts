/**
 * Track-map derivation tests.
 *
 * The map page is a thin React Flow renderer; everything worth asserting lives
 * in the pure builder: module edges are the transitive reduction of the lesson
 * DAG, ranks strictly increase along edges, layout is deterministic and
 * non-overlapping, and progress mapping is exact. The real backend track is the
 * integration fixture (31 modules), plus a synthetic diamond that pins the
 * reduction rule a mostly-linear track cannot exercise.
 */
import { describe, it, expect } from 'vitest';
import { tracks } from './graph';
import type { Track, Lesson } from './schema';
import {
  buildTrackMap,
  moduleProgress,
  nextLessonInModule,
  getTrackFoundations,
  MAP_NODE_WIDTH,
  MAP_NODE_HEIGHT,
  MAP_GAP_Y,
} from './trackMap';

function mkLesson(id: string, prerequisites: string[] = []): Lesson {
  return {
    id,
    title: id,
    prerequisites,
    metadata: { difficulty: 'beginner', estimatedMinutes: 10, tags: [], version: '1.0.0' },
    content: { markdown: '# x', widgets: [] },
  };
}

function mkTrack(mods: { id: string; lessons: Lesson[] }[]): Track {
  return {
    id: 'fixture',
    title: 'Fixture',
    description: '',
    modules: mods.map((m) => ({ id: m.id, title: m.id, description: '', lessons: m.lessons })),
  };
}

describe('buildTrackMap — synthetic diamond', () => {
  // a → b → d, a → c → d, plus a direct a → d that the reduction must drop.
  const track = mkTrack([
    { id: 'ma', lessons: [mkLesson('a1')] },
    { id: 'mb', lessons: [mkLesson('b1', ['a1'])] },
    { id: 'mc', lessons: [mkLesson('c1', ['a1'])] },
    { id: 'md', lessons: [mkLesson('d1', ['b1', 'c1', 'a1'])] },
  ]);
  const graph = buildTrackMap(track);

  it('reduces transitive shortcuts', () => {
    const pairs = graph.edges.map((e) => `${e.from}->${e.to}`).sort();
    expect(pairs).toEqual(['ma->mb', 'ma->mc', 'mb->md', 'mc->md']);
  });

  it('assigns longest-path ranks and centers each row', () => {
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    expect(byId.get('ma')!.rank).toBe(0);
    expect(byId.get('mb')!.rank).toBe(1);
    expect(byId.get('mc')!.rank).toBe(1);
    expect(byId.get('md')!.rank).toBe(2);
    // Single-node rows center on the two-node row's axis.
    expect(byId.get('ma')!.position.x).toBeGreaterThan(byId.get('mb')!.position.x);
    expect(byId.get('mb')!.position.y).toBe(byId.get('mc')!.position.y);
    expect(byId.get('md')!.position.y).toBe(2 * (MAP_NODE_HEIGHT + MAP_GAP_Y));
  });

  it('ignores cross-track prerequisites for edges', () => {
    const t = mkTrack([
      { id: 'm1', lessons: [mkLesson('x1', ['be-internet'])] },
      { id: 'm2', lessons: [mkLesson('x2', ['x1'])] },
    ]);
    const g = buildTrackMap(t);
    expect(g.edges).toEqual([{ from: 'm1', to: 'm2' }]);
    expect(g.nodes.find((n) => n.id === 'm1')!.rank).toBe(0);
  });

  it('is deterministic across calls', () => {
    expect(buildTrackMap(track)).toEqual(graph);
  });
});

describe('buildTrackMap — live backend track', () => {
  const backend = tracks.find((t) => t.id === 'backend');
  it('exists (non-vacuous)', () => {
    expect(backend).toBeDefined();
  });
  if (!backend) return;
  const graph = buildTrackMap(backend);

  it('has one node per module with matching lesson/minute totals', () => {
    expect(graph.nodes.length).toBe(backend.modules.length);
    expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
    const lessons = backend.modules.reduce((s, m) => s + m.lessons.length, 0);
    const minutes = backend.modules.reduce(
      (s, m) => s + m.lessons.reduce((x, l) => x + l.metadata.estimatedMinutes, 0),
      0
    );
    expect(graph.nodes.reduce((s, n) => s + n.lessonCount, 0)).toBe(lessons);
    expect(graph.nodes.reduce((s, n) => s + n.minutes, 0)).toBe(minutes);
  });

  it('edges point strictly downward in rank and reference real modules', () => {
    const rankOf = new Map(graph.nodes.map((n) => [n.id, n.rank]));
    for (const e of graph.edges) {
      expect(rankOf.has(e.from)).toBe(true);
      expect(rankOf.has(e.to)).toBe(true);
      expect(rankOf.get(e.from)!).toBeLessThan(rankOf.get(e.to)!);
    }
  });

  it('is a transitive reduction (no edge implied by a longer path)', () => {
    const out = new Map<string, string[]>();
    for (const e of graph.edges) {
      out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
    }
    const reachesWithoutDirect = (src: string, dst: string): boolean => {
      const queue = (out.get(src) ?? []).filter((n) => n !== dst);
      const seen = new Set(queue);
      while (queue.length) {
        const cur = queue.shift()!;
        if (cur === dst) return true;
        for (const nxt of out.get(cur) ?? []) {
          if (!seen.has(nxt)) {
            seen.add(nxt);
            queue.push(nxt);
          }
        }
      }
      return false;
    };
    for (const e of graph.edges) {
      expect(
        reachesWithoutDirect(e.from, e.to),
        `edge ${e.from}->${e.to} is implied by a longer path and should be reduced`
      ).toBe(false);
    }
  });

  it('gives every dependent module an incoming edge and roots rank 0', () => {
    const hasIncoming = new Set(graph.edges.map((e) => e.to));
    const owner = new Map<string, string>();
    for (const m of backend.modules) for (const l of m.lessons) owner.set(l.id, m.id);
    for (const m of backend.modules) {
      const deps = new Set(
        m.lessons
          .flatMap((l) => l.prerequisites)
          .map((p) => owner.get(p))
          .filter((o): o is string => !!o && o !== m.id)
      );
      const node = graph.nodes.find((n) => n.id === m.id)!;
      if (deps.size === 0) {
        expect(node.rank, `${m.id} is a root`).toBe(0);
        expect(hasIncoming.has(m.id)).toBe(false);
      } else {
        expect(hasIncoming.has(m.id), `${m.id} depends on ${[...deps]}`).toBe(true);
      }
    }
  });

  it('lays out rows without overlap and inside the reported bounds', () => {
    const byRank = new Map<number, typeof graph.nodes>();
    for (const n of graph.nodes) {
      byRank.set(n.rank, [...(byRank.get(n.rank) ?? []), n]);
    }
    for (const row of byRank.values()) {
      const xs = row.map((n) => n.position.x).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) {
        expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(MAP_NODE_WIDTH);
      }
      for (const n of row) {
        expect(n.position.x).toBeGreaterThanOrEqual(0);
        expect(n.position.x + MAP_NODE_WIDTH).toBeLessThanOrEqual(graph.width);
        expect(n.position.y).toBe(n.rank * (MAP_NODE_HEIGHT + MAP_GAP_Y));
      }
    }
    expect(graph.height).toBeGreaterThan(0);
  });
});

describe('moduleProgress / nextLessonInModule', () => {
  const ids = ['l1', 'l2', 'l3', 'l4'];
  it('maps completion to state and percent', () => {
    expect(moduleProgress(ids, [])).toEqual({ completed: 0, total: 4, percent: 0, state: 'not-started' });
    expect(moduleProgress(ids, ['l2'])).toEqual({ completed: 1, total: 4, percent: 25, state: 'in-progress' });
    expect(moduleProgress(ids, ids)).toEqual({ completed: 4, total: 4, percent: 100, state: 'complete' });
    expect(moduleProgress([], [])).toEqual({ completed: 0, total: 0, percent: 0, state: 'not-started' });
  });
  it('lands on the first uncompleted lesson, else the first', () => {
    const node = {
      id: 'm', title: '', description: '', order: 0, lessonCount: 4, minutes: 0,
      lessonIds: ids, firstLessonId: 'l1', rank: 0, column: 0, position: { x: 0, y: 0 },
    };
    expect(nextLessonInModule(node, [])).toBe('l1');
    expect(nextLessonInModule(node, ['l1', 'l2'])).toBe('l3');
    expect(nextLessonInModule(node, ids)).toBe('l1');
  });
});

describe('getTrackFoundations — cross-track on-ramp (synthetic)', () => {
  const backend: Track = {
    id: 'backend', title: 'Backend', description: '',
    modules: [
      { id: 'mb0', title: '', description: '', lessons: [mkLesson('b-fw')] },
      { id: 'mb1', title: '', description: '', lessons: [mkLesson('b-lat')] },
      { id: 'mb2', title: '', description: '', lessons: [mkLesson('b-cache')] },
      { id: 'mb3', title: '', description: '', lessons: [mkLesson('b-q')] },
      { id: 'mb4', title: '', description: '', lessons: [mkLesson('b-shard')] },
      { id: 'mb5', title: '', description: '', lessons: [mkLesson('b-rep')] },
    ],
  };
  const sd: Track = {
    id: 'system-design', title: 'System Design', description: '',
    modules: [
      { id: 'ms0', title: '', description: '', lessons: [mkLesson('s1', ['b-fw']), mkLesson('s2', ['b-lat', 'b-cache'])] },
      { id: 'ms1', title: '', description: '', lessons: [mkLesson('s3', ['b-cache', 'b-q']), mkLesson('s4', ['b-q', 'b-shard'])] },
      { id: 'ms2', title: '', description: '', lessons: [mkLesson('s5', ['b-q', 'b-rep']), mkLesson('s6', ['b-shard']), mkLesson('s7', ['s1', 'b-cache'])] },
    ],
  };
  const all = [backend, sd];

  it('counts cross-track reuse and excludes same-track prerequisites', () => {
    const r = getTrackFoundations(sd, all, [], 6);
    const counts = Object.fromEntries(
      r.groups.flatMap((g) => g.foundations).map((f) => [f.id, f.dependents])
    );
    expect(counts).toEqual({ 'b-fw': 1, 'b-lat': 1, 'b-cache': 3, 'b-q': 3, 'b-shard': 2, 'b-rep': 1 });
    expect(r.total).toBe(6);
  });

  it('selects the most-reused, displayed in learning order, and respects the limit', () => {
    const r = getTrackFoundations(sd, all, [], 4);
    expect(r.top.map((f) => f.id)).toEqual(['b-fw', 'b-cache', 'b-q', 'b-shard']);
  });

  it('tracks completion and remaining', () => {
    const r = getTrackFoundations(sd, all, ['b-fw'], 4);
    expect(r.remaining).toBe(5);
    expect(r.groups[0].completed).toBe(1);
    expect(r.top.find((f) => f.id === 'b-fw')!.completed).toBe(true);
  });

  it('is empty for a track with no cross-track prerequisites', () => {
    const r = getTrackFoundations(backend, all, [], 6);
    expect(r.total).toBe(0);
    expect(r.top).toEqual([]);
    expect(r.groups).toEqual([]);
  });

  it('is deterministic across calls', () => {
    expect(getTrackFoundations(sd, all, ['b-fw'], 4)).toEqual(getTrackFoundations(sd, all, ['b-fw'], 4));
  });
});

describe('getTrackFoundations — live system-design track', () => {
  const sd = tracks.find((t) => t.id === 'system-design');
  it('exists (non-vacuous)', () => {
    expect(sd).toBeDefined();
  });
  if (!sd) return;
  const r = getTrackFoundations(sd, tracks, [], 6);
  const allIds = new Set(tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons.map((l) => l.id))));

  it('builds on another track and every foundation id is real', () => {
    expect(r.total).toBeGreaterThan(0);
    for (const g of r.groups) {
      for (const f of g.foundations) {
        expect(allIds.has(f.id)).toBe(true);
        expect(f.trackId).not.toBe('system-design');
        expect(f.dependents).toBeGreaterThan(0);
      }
    }
  });

  it('top is at most 6, in non-decreasing learning order, and most-reused first', () => {
    expect(r.top.length).toBeLessThanOrEqual(6);
    for (let i = 1; i < r.top.length; i++) {
      expect(r.top[i].order).toBeGreaterThanOrEqual(r.top[i - 1].order);
    }
    const topIds = new Set(r.top.map((f) => f.id));
    const rest = r.groups.flatMap((g) => g.foundations).filter((f) => !topIds.has(f.id));
    const maxRest = rest.length ? Math.max(...rest.map((f) => f.dependents)) : 0;
    expect(Math.min(...r.top.map((f) => f.dependents))).toBeGreaterThanOrEqual(maxRest);
  });

  it('backend itself has no cross-track foundations', () => {
    const be = tracks.find((t) => t.id === 'backend');
    expect(be).toBeDefined();
    if (be) expect(getTrackFoundations(be, tracks, [], 6).total).toBe(0);
  });
});
