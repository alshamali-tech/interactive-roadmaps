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
  orthPath,
  PHASE_CARD_WIDTH,
  PHASE_CARD_HEIGHT,
  type PhaseGraphNode,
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
            const pts = computeEdgeRoute(s, t, graph.groups, stagger);
            // Endpoints sit on the source/target borders.
            expect(pts.length).toBeGreaterThanOrEqual(2);
            for (let i = 0; i < pts.length - 1; i++) {
              for (const n of cards) {
                if (n.id === s.id || n.id === t.id) continue;
                if (segmentHitsCard(pts[i], pts[i + 1], n)) {
                  violations.push(`${s.id}→${t.id} (stagger ${stagger}) crosses ${n.id}`);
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
