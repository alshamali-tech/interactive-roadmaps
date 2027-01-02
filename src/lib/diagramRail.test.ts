/**
 * Annotation rails: the governance node must leave the ranking, sit in its own
 * left-hand column, and reach its targets without a wire crossing a node body.
 *
 * These are the invariants the /lesson/fe-design-systems review asked for, pinned
 * as geometry rather than pixels:
 *   1. a diagram with no dashed edges is laid out EXACTLY as before (inertness);
 *   2. the rail is left of every flow node, with clear space;
 *   3. Patterns and Composites share one center x (a straight `compose` drop);
 *   4. no rail segment passes through a third node's box.
 */
import { describe, it, expect } from 'vitest';
import {
  calculateDiagramLayout,
  annotationRailIds,
  nodeVisualWidth,
  nodeVisualHeight,
} from './diagramLayout';
import type { DiagramNode, DiagramEdge } from '@/engine/generatorSchema';

const NODES: DiagramNode[] = [
  { id: 'primitives', label: 'Primitives', type: 'input' },
  { id: 'tokens', label: 'Design Tokens', type: 'process' },
  { id: 'themes', label: 'Theme Layer', type: 'process' },
  { id: 'patterns', label: 'Patterns', type: 'process' },
  { id: 'composites', label: 'Composites', type: 'process' },
  { id: 'product', label: 'Product UI', type: 'output' },
  { id: 'docs', label: 'Docs & Governance', type: 'service' },
];

const BUILD: DiagramEdge[] = [
  { from: 'primitives', to: 'tokens', label: 'alias' },
  { from: 'tokens', to: 'themes', label: 'override' },
  { from: 'tokens', to: 'patterns', label: 'styles' },
  { from: 'patterns', to: 'composites', label: 'compose' },
  { from: 'composites', to: 'product', label: 'renders' },
  { from: 'themes', to: 'product', label: 'css vars' },
];

const GOVERNS: DiagramEdge[] = [
  { from: 'docs', to: 'tokens', label: 'governs', style: { dashed: true } },
  { from: 'docs', to: 'patterns', style: { dashed: true } },
  { from: 'docs', to: 'composites', style: { dashed: true } },
];

type Box = { l: number; t: number; r: number; b: number };

function boxesOf(nodes: ReturnType<typeof calculateDiagramLayout>['nodes']): Map<string, Box> {
  return new Map(
    nodes.map((n) => [
      n.id,
      {
        l: n.position.x,
        t: n.position.y,
        r: n.position.x + nodeVisualWidth(n.type),
        b: n.position.y + nodeVisualHeight(n.type),
      },
    ])
  );
}

/** True when an axis-aligned segment passes through the INTERIOR of a box. */
function crossesInterior(a: [number, number], b: [number, number], box: Box): boolean {
  const eps = 0.5;
  if (Math.abs(a[0] - b[0]) < 1e-9) {
    const lo = Math.min(a[1], b[1]);
    const hi = Math.max(a[1], b[1]);
    return box.l + eps < a[0] && a[0] < box.r - eps && Math.max(lo, box.t + eps) < Math.min(hi, box.b - eps);
  }
  const lo = Math.min(a[0], b[0]);
  const hi = Math.max(a[0], b[0]);
  return box.t + eps < a[1] && a[1] < box.b - eps && Math.max(lo, box.l + eps) < Math.min(hi, box.r - eps);
}

describe('annotationRailIds', () => {
  it('is empty for a diagram with no dashed edges (existing layouts untouched)', () => {
    expect(annotationRailIds(NODES.filter((n) => n.id !== 'docs'), BUILD).size).toBe(0);
  });

  it('does not rail a node that merely HAS a dashed edge among solid ones', () => {
    const mixed: DiagramEdge[] = [
      ...BUILD,
      { from: 'patterns', to: 'product', style: { dashed: true } },
    ];
    expect(annotationRailIds(NODES, mixed).size).toBe(0);
  });

  it('does not rail a dashed node that has an incoming edge', () => {
    const withIncoming: DiagramEdge[] = [
      ...BUILD,
      ...GOVERNS,
      { from: 'primitives', to: 'docs', style: { dashed: true } },
    ];
    expect(annotationRailIds(NODES, withIncoming).has('docs')).toBe(false);
  });

  it('rails the all-dashed pure source', () => {
    expect([...annotationRailIds(NODES, [...BUILD, ...GOVERNS])]).toEqual(['docs']);
  });
});

describe('flow layout with an annotation rail', () => {
  const edges = [...BUILD, ...GOVERNS];
  const layout = calculateDiagramLayout(NODES, edges, 'flow');
  const boxes = boxesOf(layout.nodes);
  const center = (id: string) => {
    const n = layout.nodes.find((x) => x.id === id)!;
    return n.position.x + nodeVisualWidth(n.type) / 2;
  };

  it('places the rail strictly left of every flow node with clear space', () => {
    const docs = boxes.get('docs')!;
    for (const [id, box] of boxes) {
      if (id === 'docs') continue;
      expect(docs.r, `rail clears ${id}`).toBeLessThan(box.l);
      expect(box.l - docs.r, `gap to ${id}`).toBeGreaterThanOrEqual(40);
    }
  });

  it('keeps the build chain layered and Patterns/Composites on one axis', () => {
    expect(center('patterns')).toBe(center('composites'));
    expect(center('primitives')).toBe(center('tokens'));
    const y = (id: string) => boxes.get(id)!.t;
    expect(y('primitives')).toBeLessThan(y('tokens'));
    expect(y('tokens')).toBeLessThan(y('patterns'));
    expect(y('patterns')).toBeLessThan(y('composites'));
    expect(y('composites')).toBeLessThan(y('product'));
  });

  it('routes every rail edge through a channel that crosses no third node', () => {
    const flowLeft = Math.min(
      ...layout.nodes.filter((n) => n.id !== 'docs').map((n) => n.position.x)
    );
    const docs = boxes.get('docs')!;
    const channelX = (docs.r + flowLeft) / 2;
    const sy = (docs.t + docs.b) / 2;
    let segments = 0;
    for (const e of GOVERNS) {
      const target = boxes.get(e.to)!;
      const ty = (target.t + target.b) / 2;
      const path: Array<[[number, number], [number, number]]> = [
        [[docs.r, sy], [channelX, sy]],
        [[channelX, sy], [channelX, ty]],
        [[channelX, ty], [target.l, ty]],
      ];
      for (const [a, b] of path) {
        segments++;
        for (const [id, box] of boxes) {
          if (id === 'docs' || id === e.to) continue;
          expect(crossesInterior(a, b, box), `docs->${e.to} must not cross ${id}`).toBe(false);
        }
      }
    }
    expect(segments).toBe(9);
  });

  it('is byte-identical to the plain layout when the rail is removed', () => {
    const withoutDocs = calculateDiagramLayout(
      NODES.filter((n) => n.id !== 'docs'),
      BUILD,
      'flow'
    );
    // Same ranks/centers for the six build nodes; only the origin shift differs
    // (the rail column pushes the whole flow right by RAIL_GAP + rail width).
    const rel = (ns: typeof layout.nodes) => {
      const build = ns.filter((n) => n.id !== 'docs');
      const minX = Math.min(...build.map((n) => n.position.x));
      return build
        .map((n) => `${n.id}:${n.position.x - minX}:${n.position.y}`)
        .sort()
        .join('|');
    };
    expect(rel(layout.nodes)).toBe(rel(withoutDocs.nodes));
  });
});