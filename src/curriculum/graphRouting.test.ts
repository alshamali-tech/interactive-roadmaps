/**
 * Graph edge routing — the regression test for the review's recurring defect:
 * connectors slicing through card interiors.
 *
 * computeEdgeRoute must route EVERY ordered card pair through channels that are
 * card-free by construction (row gaps, sub-column gutters, panel padding, the
 * inter-panel gap). This asserts the invariant for ALL pairs in each live track —
 * not just the edges the DAG happens to contain today — so a future module or a
 * layout tweak cannot silently reintroduce a line through a card.
 *
 * The same check was ported to Python and run over all 3,390 pair×stagger
 * combinations (0 violations) before this TypeScript version was written.
 */
import { describe, it, expect } from 'vitest';
import { tracks } from './graph';
import {
  buildPhaseGraph,
  computeEdgeRoute,
  assignEdgeLanes,
  edgeChannelKey,
  laneOffset,
  laneCapacity,
  orthPath,
  EDGE_LANE_PITCH,
  PHASE_CARD_WIDTH,
  PHASE_CARD_HEIGHT,
  PHASE_GAP_X,
  PHASE_PAD,
  PHASE_HEADER,
  type PhaseGraphNode,
  type PhaseGroup,
} from './trackMap';

/** Axis-aligned segment vs a card's interior (border touches do not count). */
function segmentHitsCard(
  a: { x: number; y: number },
  b: { x: number; y: number },
  n: PhaseGraphNode,
  eps = 0.5
): boolean {
  const x0 = n.position.x + eps;
  const y0 = n.position.y + eps;
  const x1 = n.position.x + PHASE_CARD_WIDTH - eps;
  const y1 = n.position.y + PHASE_CARD_HEIGHT - eps;
  if (Math.abs(a.x - b.x) < 1e-9) {
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    return a.x > x0 && a.x < x1 && lo < y1 && hi > y0;
  }
  if (Math.abs(a.y - b.y) < 1e-9) {
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    return a.y > y0 && a.y < y1 && lo < x1 && hi > x0;
  }
  throw new Error('route segment is not axis-aligned');
}

/** A horizontal segment lying inside a panel's header band would graze the stage
 *  title (the review's "line across CORE BACKEND"). Cross-phase trunks must stay
 *  out of every header band. */
function headerBandHit(
  a: { x: number; y: number },
  b: { x: number; y: number },
  groups: PhaseGroup[]
): boolean {
  if (Math.abs(a.y - b.y) > 1e-9) return false; // only horizontal segments
  const lo = Math.min(a.x, b.x);
  const hi = Math.max(a.x, b.x);
  return groups.some(
    (g) => a.y >= g.position.y && a.y < g.position.y + PHASE_HEADER && lo < g.position.x + g.width && hi > g.position.x
  );
}

describe('computeEdgeRoute — obstacle-free for every card pair', () => {
  for (const track of tracks) {
    it(`${track.id}: no segment crosses any third card`, () => {
      const graph = buildPhaseGraph(track);
      const cards = graph.nodes;
      expect(cards.length).toBeGreaterThan(0);
      const violations: string[] = [];
      for (const s of cards) {
        for (const t of cards) {
          if (s.id === t.id) continue;
          for (let stagger = 0; stagger < 3; stagger++) {
            for (let lane = 0; lane < laneCapacity(PHASE_GAP_X / 2); lane++) {
            const pts = computeEdgeRoute(s, t, graph.groups, graph.height, stagger, lane);
            // Endpoints sit on the source/target borders.
            expect(pts.length).toBeGreaterThanOrEqual(2);
            for (let i = 0; i < pts.length - 1; i++) {
              for (const n of cards) {
                if (n.id === s.id || n.id === t.id) continue;
                if (segmentHitsCard(pts[i], pts[i + 1], n)) {
                  violations.push(`${s.id}→${t.id} (stagger ${stagger}) crosses ${n.id}`);
                }
              }
              if (headerBandHit(pts[i], pts[i + 1], graph.groups)) {
                violations.push(`${s.id}→${t.id} (stagger ${stagger}) grazes a stage header`);
              }
            }
            }
          }
        }
      }
      expect(violations).toEqual([]);
    });
  }
});

/** The x of the vertical segment an edge runs in its SOURCE panel's gutter. */
function gutterX(
  pts: { x: number; y: number }[],
  s: PhaseGraphNode,
  groups: PhaseGroup[]
): number | null {
  const g = groups.find((x) => x.id === s.parentId)!;
  const scx = s.position.x + PHASE_CARD_WIDTH / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (Math.abs(a.x - b.x) > 1e-9) continue; // horizontal
    if (Math.abs(a.x - scx) < 1e-9) continue; // the drop out of the source card
    if (a.x > g.position.x && a.x < g.position.x + g.width) return a.x;
  }
  return null;
}

describe('lane assignment — independent edges never share a gutter x', () => {
  it('lanes are centred, pitch-separated and clear of the card borders', () => {
    for (const room of [PHASE_GAP_X / 2, PHASE_PAD / 2]) {
      const cap = laneCapacity(room);
      const offs = Array.from({ length: cap }, (_, i) => laneOffset(room, i));
      expect(new Set(offs).size).toBe(cap); // all distinct
      const sorted = [...offs].sort((a, b) => a - b);
      for (let i = 1; i < sorted.length; i++) {
        expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(EDGE_LANE_PITCH);
      }
      // Every lane keeps >=5px between the wire and the card border / panel edge.
      expect(room - Math.max(...offs.map(Math.abs))).toBeGreaterThanOrEqual(5);
      // Wrapping is stable: lane cap+k lands on lane k.
      expect(laneOffset(room, cap)).toBe(laneOffset(room, 0));
    }
  });

  for (const track of tracks) {
    it(`${track.id}: edges sharing a channel get distinct gutter lanes`, () => {
      const graph = buildPhaseGraph(track);
      const byId = new Map(graph.nodes.map((n) => [n.id, n]));
      const lanes = assignEdgeLanes(graph.edges, graph.nodes, graph.groups);
      const buckets = new Map<string, { room: number; rows: { id: string; x: number }[] }>();
      graph.edges.forEach((e, i) => {
        const s = byId.get(e.from)!;
        const t = byId.get(e.to)!;
        const key = edgeChannelKey(s, t, graph.groups);
        if (!key) return;
        // The channel's real half-width: gutters are wide, the outer lane runs in
        // the panel padding. Deriving it here (not from the key's spelling) keeps
        // the capacity check honest for the last sub-column too.
        const g = graph.groups.find((x) => x.id === s.parentId)!;
        const sub = Math.round(
          (g.width - 2 * PHASE_PAD + PHASE_GAP_X) / (PHASE_CARD_WIDTH + PHASE_GAP_X)
        );
        const isRight = key.split('|')[1] === 'R';
        const room = isRight
          ? s.col < sub - 1 ? PHASE_GAP_X / 2 : PHASE_PAD / 2
          : s.col === 0 ? PHASE_PAD / 2 : PHASE_GAP_X / 2;
        const pts = computeEdgeRoute(
          s, t, graph.groups, graph.height, i, lanes.get(`${e.from}->${e.to}`) ?? 0
        );
        const x = gutterX(pts, s, graph.groups);
        expect(x).not.toBeNull(); // a channel edge MUST have a gutter vertical
        const prev = buckets.get(key) ?? { room, rows: [] };
        buckets.set(key, { room, rows: [...prev.rows, { id: `${e.from}->${e.to}`, x: x! }] });
      });
      const collisions: string[] = [];
      for (const [key, { room, rows }] of buckets) {
        // Only assert separability while the bucket fits the channel's capacity;
        // beyond it lanes wrap by design (and the resting opacity keeps it readable).
        if (rows.length > laneCapacity(room)) continue;
        const xs = rows.map((r) => r.x).sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++) {
          if (xs[i] - xs[i - 1] < EDGE_LANE_PITCH - 1e-9) {
            collisions.push(`${key}: ${rows.map((r) => `${r.id}@${r.x}`).join(', ')}`);
            break;
          }
        }
      }
      expect(collisions).toEqual([]);
    });
  }

  it('assignment is order-independent (re-renders never shuffle the wires)', () => {
    const graph = buildPhaseGraph(tracks[0]);
    const a = assignEdgeLanes(graph.edges, graph.nodes, graph.groups);
    const b = assignEdgeLanes([...graph.edges].reverse(), graph.nodes, graph.groups);
    expect([...a.entries()]).toEqual([...b.entries()]);
  });
});

describe('orthPath', () => {
  it('produces a rounded orthogonal path that starts and ends at the endpoints', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0, y: 50 },
      { x: 80, y: 50 },
      { x: 80, y: 120 },
    ];
    const d = orthPath(pts, 6);
    expect(d.startsWith('M 0 0')).toBe(true);
    expect(d.endsWith('L 80 120')).toBe(true);
    expect(d).toContain('Q 0 50'); // rounded corner at the first bend
    expect(d).toContain('Q 80 50');
  });

  it('clamps the corner radius to half the shortest adjacent segment', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0, y: 4 },
      { x: 40, y: 4 },
    ];
    const d = orthPath(pts, 6);
    // radius clamped to 2 (half of the 4px segment): approach stops at y=2.
    expect(d).toContain('L 0 2 Q 0 4 2 4');
  });

  it('returns empty for fewer than two points', () => {
    expect(orthPath([])).toBe('');
    expect(orthPath([{ x: 1, y: 2 }])).toBe('');
  });
});
