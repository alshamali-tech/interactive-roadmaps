import { describe, it, expect } from 'vitest';
import {
  calculateDiagramLayout,
  decisionSourceHandle,
  nodeVisualWidth,
  NODE_WIDTH,
  NODE_HEIGHT,
  DECISION_SIZE,
  type LayoutNode,
} from './diagramLayout';
import type { DiagramNode, DiagramEdge } from '@/engine/generatorSchema';

// Helper to create nodes
function makeNode(id: string, type: DiagramNode['type'], label?: string): DiagramNode {
  return { id, label: label || id, type, description: `Description for ${id}` };
}

/**
 * Rendered visual boxes, mirrored from ContextDiagram.tsx. React Flow `position`
 * is the TOP-LEFT anchor of the node box. Decision nodes are 128px clip-path
 * diamonds and service nodes 160×80 clip-path hexagons — both painted inside an
 * UNROTATED box, so layout size equals visual size and no offset modeling is
 * needed (the old rotate-45 square inflated the visual box to ~159px and bled
 * ~24px above/left of the anchor). Everything else uses the fixed 190×60 box.
 */
function boxOf(node: LayoutNode): { x: number; y: number; w: number; h: number } {
  return {
    x: node.position.x,
    y: node.position.y,
    w: nodeVisualWidth(node.type),
    h: node.type === 'decision' ? DECISION_SIZE : node.type === 'service' ? 80 : NODE_HEIGHT,
  };
}

/**
 * Exact axis-aligned bounding-box intersection for top-left anchors. The previous
 * center-distance heuristic (|dx| < max(w) && |dy| < max(h)) over-reported when a
 * short node sat above a tall one (e.g. a 60px process above a 159px decision with
 * a 56px gap) — a false positive that would reject a correct, compact layout.
 * True AABB intersection is geometrically exact and still catches every real overlap.
 */
function findOverlap(nodes: LayoutNode[]): string | null {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = boxOf(nodes[i]);
      const b = boxOf(nodes[j]);
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        return `${nodes[i].id}/${nodes[j].id}`;
      }
    }
  }
  return null;
}

/** 8-node fixtures — the DiagramSchema maximum, where spacing gets tightest. */
const EIGHT_NODE_FIXTURES: Record<
  'flow' | 'relationship' | 'architecture' | 'sequence',
  { nodes: DiagramNode[]; edges: DiagramEdge[] }
> = {
  flow: {
    nodes: [
      makeNode('req', 'input'),
      makeNode('gw', 'service'),
      makeNode('auth', 'process'),
      makeNode('check', 'decision'),
      makeNode('cache', 'storage'),
      makeNode('db', 'storage'),
      makeNode('fmt', 'process'),
      makeNode('res', 'output'),
    ],
    edges: [
      { from: 'req', to: 'gw' },
      { from: 'gw', to: 'auth' },
      { from: 'auth', to: 'check' },
      { from: 'check', to: 'cache', label: 'hit' },
      { from: 'check', to: 'db', label: 'miss' },
      { from: 'cache', to: 'fmt' },
      { from: 'db', to: 'fmt' },
      { from: 'fmt', to: 'res' },
    ],
  },
  relationship: {
    nodes: [
      makeNode('hub', 'service'),
      makeNode('alpha', 'process'),
      makeNode('beta', 'process'),
      makeNode('gamma', 'storage'),
      makeNode('delta', 'storage'),
      makeNode('epsilon', 'input'),
      makeNode('zeta', 'output'),
      makeNode('eta', 'decision'),
    ],
    edges: [
      { from: 'hub', to: 'alpha' },
      { from: 'hub', to: 'beta' },
      { from: 'hub', to: 'gamma' },
      { from: 'hub', to: 'delta' },
      { from: 'hub', to: 'epsilon' },
      { from: 'hub', to: 'zeta' },
      { from: 'hub', to: 'eta' },
    ],
  },
  architecture: {
    nodes: [
      makeNode('ui', 'input'),
      makeNode('mobile', 'input'),
      makeNode('api', 'service'),
      makeNode('worker', 'service'),
      makeNode('rule', 'decision'),
      makeNode('sql', 'storage'),
      makeNode('blob', 'storage'),
      makeNode('email', 'output'),
    ],
    edges: [
      { from: 'ui', to: 'api' },
      { from: 'mobile', to: 'api' },
      { from: 'api', to: 'rule' },
      { from: 'rule', to: 'sql' },
      { from: 'rule', to: 'blob' },
      { from: 'api', to: 'worker' },
      { from: 'worker', to: 'email' },
    ],
  },
  sequence: {
    nodes: [
      makeNode('user', 'input'),
      makeNode('browser', 'service'),
      makeNode('edge', 'service'),
      makeNode('app', 'service'),
      makeNode('cache', 'storage'),
      makeNode('store', 'storage'),
      makeNode('audit', 'process'),
      makeNode('reply', 'output'),
    ],
    edges: [
      { from: 'user', to: 'browser' },
      { from: 'browser', to: 'edge' },
      { from: 'edge', to: 'app' },
      { from: 'app', to: 'cache' },
      { from: 'app', to: 'store' },
      { from: 'app', to: 'audit' },
      { from: 'audit', to: 'reply' },
    ],
  },
};

describe('calculateDiagramLayout', () => {
  describe('Edge cases', () => {
    it('returns empty result for no nodes', () => {
      const result = calculateDiagramLayout([], [], 'flow');
      expect(result.nodes).toHaveLength(0);
      expect(result.width).toBe(0);
      expect(result.height).toBe(0);
    });

    it('centers a single node at origin', () => {
      const nodes = [makeNode('a', 'process')];
      const result = calculateDiagramLayout(nodes, [], 'flow');
      expect(result.nodes).toHaveLength(1);
      expect(result.nodes[0].position).toEqual({ x: 0, y: 0 });
    });

    it('handles two nodes for flow (top to bottom)', () => {
      const nodes = [makeNode('a', 'input'), makeNode('b', 'output')];
      const edges: DiagramEdge[] = [{ from: 'a', to: 'b' }];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(result.nodes).toHaveLength(2);
      const nodeA = result.nodes.find((n) => n.id === 'a')!;
      const nodeB = result.nodes.find((n) => n.id === 'b')!;
      // Flow reads downward: same column, a above b.
      expect(nodeA.position.x).toBe(nodeB.position.x);
      expect(nodeA.position.y).toBeLessThan(nodeB.position.y);
    });
  });

  describe('Flow diagram layout', () => {
    it('places nodes top-to-bottom in topological order', () => {
      const nodes = [
        makeNode('start', 'input', 'Start'),
        makeNode('process', 'process', 'Process'),
        makeNode('end', 'output', 'End'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'start', to: 'process' },
        { from: 'process', to: 'end' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(result.nodes).toHaveLength(3);

      const startY = result.nodes.find((n) => n.id === 'start')!.position.y;
      const processY = result.nodes.find((n) => n.id === 'process')!.position.y;
      const endY = result.nodes.find((n) => n.id === 'end')!.position.y;

      expect(startY).toBeLessThan(processY);
      expect(processY).toBeLessThan(endY);
    });

    it('groups parallel nodes in the same rank', () => {
      const nodes = [
        makeNode('start', 'input'),
        makeNode('a', 'process'),
        makeNode('b', 'process'),
        makeNode('end', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'start', to: 'a' },
        { from: 'start', to: 'b' },
        { from: 'a', to: 'end' },
        { from: 'b', to: 'end' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');

      const nodeA = result.nodes.find((n) => n.id === 'a')!;
      const nodeB = result.nodes.find((n) => n.id === 'b')!;

      // a and b share a rank (same y) but sit side by side (different x)
      expect(nodeA.position.y).toBe(nodeB.position.y);
      expect(nodeA.position.x).not.toBe(nodeB.position.x);
    });

    it('handles cycles gracefully (places remaining nodes)', () => {
      const nodes = [
        makeNode('a', 'process'),
        makeNode('b', 'process'),
        makeNode('c', 'process'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'a' }, // Cycle
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(result.nodes).toHaveLength(3);
      // All nodes should have positions
      result.nodes.forEach((node) => {
        expect(node.position.x).toBeGreaterThanOrEqual(0);
        expect(node.position.y).toBeGreaterThanOrEqual(0);
      });
    });

    it('produces deterministic output (same input = same output)', () => {
      const nodes = [
        makeNode('c', 'process'),
        makeNode('a', 'input'),
        makeNode('b', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a', to: 'c' },
        { from: 'c', to: 'b' },
      ];

      const result1 = calculateDiagramLayout(nodes, edges, 'flow');
      const result2 = calculateDiagramLayout(nodes, edges, 'flow');

      expect(JSON.stringify(result1)).toBe(JSON.stringify(result2));
    });
  });

  describe('Relationship diagram layout', () => {
    it('places the most-connected node at the center', () => {
      const nodes = [
        makeNode('hub', 'service', 'Hub'),
        makeNode('a', 'process'),
        makeNode('b', 'process'),
        makeNode('c', 'process'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'hub', to: 'a' },
        { from: 'hub', to: 'b' },
        { from: 'hub', to: 'c' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'relationship');
      expect(result.nodes).toHaveLength(4);

      // The hub should be closest to the center of the bounding box
      const hubNode = result.nodes.find((n) => n.id === 'hub')!;
      const centerX = result.width / 2 - NODE_WIDTH / 2;
      const centerY = result.height / 2 - NODE_HEIGHT / 2;

      // Hub should be near center
      const distanceFromCenter = Math.sqrt(
        Math.pow(hubNode.position.x - centerX, 2) + Math.pow(hubNode.position.y - centerY, 2)
      );
      expect(distanceFromCenter).toBeLessThan(100);
    });

    it('arranges other nodes in a circle around the center', () => {
      const nodes = [
        makeNode('center', 'service'),
        makeNode('a', 'process'),
        makeNode('b', 'process'),
        makeNode('c', 'process'),
        makeNode('d', 'process'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'center', to: 'a' },
        { from: 'center', to: 'b' },
        { from: 'center', to: 'c' },
        { from: 'center', to: 'd' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'relationship');
      expect(result.nodes).toHaveLength(5);

      const centerNode = result.nodes.find((n) => n.id === 'center')!;
      const otherNodes = result.nodes.filter((n) => n.id !== 'center');

      // All other nodes should be approximately the same distance from center
      const distances = otherNodes.map((n) => {
        return Math.sqrt(
          Math.pow(n.position.x - centerNode.position.x, 2) +
            Math.pow(n.position.y - centerNode.position.y, 2)
        );
      });

      // Check that all distances are approximately equal (within 10%)
      const avgDistance = distances.reduce((sum, d) => sum + d, 0) / distances.length;
      distances.forEach((d) => {
        expect(Math.abs(d - avgDistance)).toBeLessThan(avgDistance * 0.1);
      });
    });
  });

  describe('Architecture diagram layout', () => {
    it('groups nodes by type in vertical layers', () => {
      const nodes = [
        makeNode('input-1', 'input', 'User Request'),
        makeNode('process-1', 'process', 'Validate'),
        makeNode('service-1', 'service', 'API'),
        makeNode('storage-1', 'storage', 'Database'),
        makeNode('output-1', 'output', 'Response'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'input-1', to: 'process-1' },
        { from: 'process-1', to: 'service-1' },
        { from: 'service-1', to: 'storage-1' },
        { from: 'storage-1', to: 'output-1' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'architecture');
      expect(result.nodes).toHaveLength(5);

      const inputNode = result.nodes.find((n) => n.id === 'input-1')!;
      const processNode = result.nodes.find((n) => n.id === 'process-1')!;
      const serviceNode = result.nodes.find((n) => n.id === 'service-1')!;
      const storageNode = result.nodes.find((n) => n.id === 'storage-1')!;
      const outputNode = result.nodes.find((n) => n.id === 'output-1')!;

      // Inputs should be above processes (smaller y)
      expect(inputNode.position.y).toBeLessThan(processNode.position.y);
      // Processes should be above outputs
      expect(processNode.position.y).toBeLessThan(outputNode.position.y);
      // Storage should be in the middle layers
      expect(serviceNode.position.y).toBeGreaterThanOrEqual(processNode.position.y);
      expect(storageNode.position.y).toBeGreaterThanOrEqual(serviceNode.position.y);
    });

    it('places multiple nodes of the same type in the same horizontal layer', () => {
      const nodes = [
        makeNode('p1', 'process'),
        makeNode('p2', 'process'),
        makeNode('p3', 'process'),
        makeNode('o1', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'p1', to: 'o1' },
        { from: 'p2', to: 'o1' },
        { from: 'p3', to: 'o1' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'architecture');

      const processNodes = result.nodes.filter((n) => n.type === 'process');
      // All process nodes should have the same y coordinate
      const yPositions = processNodes.map((n) => n.position.y);
      expect(new Set(yPositions).size).toBe(1);
    });
  });

  describe('Sequence diagram layout', () => {
    it('places actors in horizontal lanes and messages vertically', () => {
      const nodes = [
        makeNode('client', 'service', 'Client'),
        makeNode('server', 'service', 'Server'),
        makeNode('request', 'input', 'Request'),
        makeNode('response', 'output', 'Response'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'client', to: 'request' },
        { from: 'request', to: 'server' },
        { from: 'server', to: 'response' },
        { from: 'response', to: 'client' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'sequence');
      expect(result.nodes).toHaveLength(4);

      const client = result.nodes.find((n) => n.id === 'client')!;
      const server = result.nodes.find((n) => n.id === 'server')!;

      // Actors should be at the top (smaller y)
      const request = result.nodes.find((n) => n.id === 'request')!;
      const response = result.nodes.find((n) => n.id === 'response')!;

      expect(client.position.y).toBeLessThan(request.position.y);
      expect(server.position.y).toBeLessThan(response.position.y);
    });

    it('falls back to vertical stack when no actors present', () => {
      const nodes = [
        makeNode('step1', 'input'),
        makeNode('step2', 'decision'),
        makeNode('step3', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'step1', to: 'step2' },
        { from: 'step2', to: 'step3' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'sequence');
      expect(result.nodes).toHaveLength(3);

      // All nodes should have the same x (vertical stack)
      const xPositions = result.nodes.map((n) => n.position.x);
      expect(new Set(xPositions).size).toBe(1);

      // Y positions should increase (top to bottom)
      const step1 = result.nodes.find((n) => n.id === 'step1')!;
      const step2 = result.nodes.find((n) => n.id === 'step2')!;
      const step3 = result.nodes.find((n) => n.id === 'step3')!;

      expect(step1.position.y).toBeLessThan(step2.position.y);
      expect(step2.position.y).toBeLessThan(step3.position.y);
    });
  });

  describe('Disconnected subgraphs', () => {
    it('layouts each subgraph separately and stacks them vertically', () => {
      // Two disconnected components
      const nodes = [
        makeNode('a1', 'input'),
        makeNode('a2', 'output'),
        makeNode('b1', 'input'),
        makeNode('b2', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a1', to: 'a2' },
        { from: 'b1', to: 'b2' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(result.nodes).toHaveLength(4);

      // Component A nodes
      const a1 = result.nodes.find((n) => n.id === 'a1')!;
      const a2 = result.nodes.find((n) => n.id === 'a2')!;

      // Component B nodes
      const b1 = result.nodes.find((n) => n.id === 'b1')!;
      const b2 = result.nodes.find((n) => n.id === 'b2')!;

      // Component A and B should be separated vertically
      const aMaxY = Math.max(a1.position.y, a2.position.y);
      const bMinY = Math.min(b1.position.y, b2.position.y);

      // There should be a gap between components
      expect(bMinY).toBeGreaterThan(aMaxY);
    });
  });

  describe('Position normalization', () => {
    it('ensures all positions are non-negative (normalized to start at 0,0)', () => {
      const nodes = [
        makeNode('a', 'input'),
        makeNode('b', 'process'),
        makeNode('c', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');

      result.nodes.forEach((node) => {
        expect(node.position.x).toBeGreaterThanOrEqual(0);
        expect(node.position.y).toBeGreaterThanOrEqual(0);
      });
    });
  });

  describe('No overlapping nodes', () => {
    it('ensures no two nodes occupy the same position', () => {
      const nodes = [
        makeNode('a', 'process'),
        makeNode('b', 'process'),
        makeNode('c', 'process'),
        makeNode('d', 'process'),
        makeNode('e', 'process'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c' },
        { from: 'b', to: 'd' },
        { from: 'c', to: 'd' },
        { from: 'd', to: 'e' },
      ];

      const result = calculateDiagramLayout(nodes, edges, 'flow');

      // Check that no two nodes have the same position
      const positions = result.nodes.map((n) => `${n.position.x},${n.position.y}`);
      const uniquePositions = new Set(positions);
      expect(uniquePositions.size).toBe(result.nodes.length);
    });

    it('detects an overlap when one is actually present (guards this suite)', () => {
      // findOverlap is the instrument for every assertion below — if it were
      // trivially null, the whole suite would pass against a broken layout.
      const overlapping: LayoutNode[] = [
        { id: 'x', label: 'X', type: 'process', position: { x: 0, y: 0 } },
        { id: 'y', label: 'Y', type: 'process', position: { x: NODE_WIDTH - 1, y: NODE_HEIGHT - 1 } },
      ];
      expect(findOverlap(overlapping)).toContain('x/y');

      const apart: LayoutNode[] = [
        overlapping[0],
        { id: 'y', label: 'Y', type: 'process', position: { x: 0, y: NODE_HEIGHT } },
      ];
      expect(findOverlap(apart)).toBeNull();
    });

    it('does not false-positive a short node above a tall decision (compact ranks)', () => {
      // Regression for the AABB helper: a service (80px) directly above a decision
      // (128px clip-path diamond) with a 56px rank gap is NOT an overlap, but the
      // old center-distance heuristic flagged it because dy < max height.
      const nodes = [
        makeNode('svc', 'service'),
        makeNode('dec', 'decision'),
        makeNode('out1', 'output'),
        makeNode('out2', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'svc', to: 'dec' },
        { from: 'dec', to: 'out1', label: 'yes' },
        { from: 'dec', to: 'out2', label: 'no' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(findOverlap(result.nodes)).toBeNull();
      const svc = result.nodes.find((n) => n.id === 'svc')!;
      const dec = result.nodes.find((n) => n.id === 'dec')!;
      // Per-rank height keeps the gap compact (80 + 56 = 136) instead of
      // inflating every row to the tallest node in the whole diagram.
      expect(dec.position.y - svc.position.y).toBe(136);
    });

    it('still detects a genuine overlap involving a decision diamond (non-vacuous)', () => {
      const clashing: LayoutNode[] = [
        { id: 'd', label: 'D', type: 'decision', position: { x: 0, y: 0 } },
        { id: 'p', label: 'P', type: 'process', position: { x: 100, y: 100 } },
      ];
      expect(findOverlap(clashing)).toContain('d/p');
    });

    it('orders siblings under their parent via barycenter, not raw ID', () => {
      // rank0 {a,b}; cross edges a→n, b→m mean n belongs under a (left) and m
      // under b (right). Pure ID sort would put m before n — barycenter reverses it.
      const nodes = [
        makeNode('a', 'input'),
        makeNode('b', 'input'),
        makeNode('m', 'process'),
        makeNode('n', 'process'),
        makeNode('end', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a', to: 'n' },
        { from: 'b', to: 'm' },
        { from: 'm', to: 'end' },
        { from: 'n', to: 'end' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      const m = result.nodes.find((x) => x.id === 'm')!;
      const n = result.nodes.find((x) => x.id === 'n')!;
      expect(n.position.y).toBe(m.position.y);
      expect(n.position.x).toBeLessThan(m.position.x);
    });

    it('keeps bounding boxes apart for every diagram type at the 8-node maximum', () => {
      for (const [type, fixture] of Object.entries(EIGHT_NODE_FIXTURES)) {
        const result = calculateDiagramLayout(
          fixture.nodes,
          fixture.edges,
          type as 'flow' | 'relationship' | 'architecture' | 'sequence'
        );
        expect(result.nodes).toHaveLength(8);
        expect(findOverlap(result.nodes), `overlap in "${type}" layout`).toBeNull();
      }
    });

    it('keeps bounding boxes apart for the dense (>8 node) compressed path', () => {
      const fixture = EIGHT_NODE_FIXTURES.relationship;
      const nodes = [...fixture.nodes, makeNode('theta', 'process')];
      const edges = [...fixture.edges, { from: 'hub', to: 'theta' }];
      const result = calculateDiagramLayout(nodes, edges, 'relationship');
      expect(result.nodes).toHaveLength(9);
      expect(findOverlap(result.nodes)).toBeNull();
    });
    it('does not overlap a decision node on a sequence timeline', () => {
      // Regression: SEQUENCE_ROW_PITCH was a fixed 150px while a decision node
      // occupies 128px vertically, so every decision collided with its row.
      const nodes = [
        makeNode('user', 'service', 'User'),
        makeNode('valid', 'decision', 'Valid?'),
        makeNode('done', 'process', 'Done'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'user', to: 'valid' },
        { from: 'valid', to: 'done' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'sequence');
      expect(findOverlap(result.nodes)).toBeNull();

      const y = (id: string) => result.nodes.find((n) => n.id === id)!.position.y;
      // Row pitch = tallest node (128) + SEQUENCE_ROW_GAP (90).
      expect(y('valid') - y('user')).toBe(218);
    });

    it('does not overlap sibling decision nodes in a compressed (>8 node) flow rank', () => {
      const nodes = [
        makeNode('start', 'input'),
        makeNode('decA', 'decision'),
        makeNode('decB', 'decision'),
        makeNode('p1', 'process'),
        makeNode('p2', 'process'),
        makeNode('p3', 'process'),
        makeNode('p4', 'process'),
        makeNode('p5', 'process'),
        makeNode('p6', 'process'),
        makeNode('end', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'start', to: 'decA' },
        { from: 'start', to: 'decB' },
        { from: 'decA', to: 'p1' },
        { from: 'decA', to: 'p2' },
        { from: 'decA', to: 'p3' },
        { from: 'decB', to: 'p4' },
        { from: 'decB', to: 'p5' },
        { from: 'decB', to: 'p6' },
        { from: 'p1', to: 'end' },
        { from: 'p4', to: 'end' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(result.nodes).toHaveLength(10);
      expect(findOverlap(result.nodes)).toBeNull();

      const decA = result.nodes.find((n) => n.id === 'decA')!;
      const decB = result.nodes.find((n) => n.id === 'decB')!;
      // Both decisions share rank 1 (same y); siblings are spread horizontally
      // by exactly (128 + 128)/2 + dense gap 68 = 196 center-to-center.
      expect(decA.position.y).toBe(decB.position.y);
      expect(Math.abs(decA.position.x - decB.position.x)).toBe(196);
    });

    it('reports a taller layout height when a decision node is present', () => {
      const plain = calculateDiagramLayout(
        [makeNode('a', 'input'), makeNode('b', 'output')],
        [{ from: 'a', to: 'b' }],
        'sequence'
      );
      const tall = calculateDiagramLayout(
        [makeNode('a', 'input'), makeNode('b', 'decision')],
        [{ from: 'a', to: 'b' }],
        'sequence'
      );
      expect(tall.height).toBeGreaterThan(plain.height);
    });
  });

  describe('Center-axis placement (straight edges, classic branch grammar)', () => {
    const centerOf = (result: { nodes: LayoutNode[] }, id: string): number => {
      const n = result.nodes.find((x) => x.id === id)!;
      return n.position.x + nodeVisualWidth(n.type) / 2;
    };

    it('aligns a mixed-width chain on one exact vertical axis', () => {
      // input(190) → service(160) → decision(128) → output(190): content-driven
      // min-widths used to offset every center by ~12px, which made smoothstep
      // corners overshoot (a visible down-right-UP-right-down wiggle).
      const nodes = [
        makeNode('i', 'input'),
        makeNode('s', 'service'),
        makeNode('d', 'decision'),
        makeNode('o', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'i', to: 's' },
        { from: 's', to: 'd' },
        { from: 'd', to: 'o' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      const axis = centerOf(result, 'i');
      for (const id of ['s', 'd', 'o']) {
        expect(centerOf(result, id), `${id} off-axis`).toBe(axis);
      }
      // Single-child decision exits straight down: rank delta = 128 + 56.
      const d = result.nodes.find((n) => n.id === 'd')!;
      const o = result.nodes.find((n) => n.id === 'o')!;
      expect(o.position.y - d.position.y).toBe(DECISION_SIZE + 56);
    });

    it('places branch children symmetrically under their decision parent', () => {
      const nodes = [
        makeNode('s', 'input'),
        makeNode('d', 'decision'),
        makeNode('l', 'output'),
        makeNode('r', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 's', to: 'd' },
        { from: 'd', to: 'l', label: 'yes' },
        { from: 'd', to: 'r', label: 'no' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      const dc = centerOf(result, 'd');
      const lc = centerOf(result, 'l');
      const rc = centerOf(result, 'r');
      expect(centerOf(result, 's')).toBe(dc);
      // Integer rounding may skew the midpoint by at most 1px.
      expect(Math.abs((lc + rc) / 2 - dc)).toBeLessThanOrEqual(1);
      expect(lc).toBeLessThan(dc);
      expect(rc).toBeGreaterThan(dc);
      // The branch offsets are far above the smoothstep corner-overshoot zone.
      expect(Math.abs(lc - dc)).toBeGreaterThanOrEqual(14);
      expect(Math.abs(rc - dc)).toBeGreaterThanOrEqual(14);
    });

    it('centers a merge node under the midpoint of its parents (no leftward swing)', () => {
      // Regression: left-aligned ranks sent root→tld ~119px back across the
      // diagram. A child must sit under its parent's center, and a merge under
      // the mean of its parents.
      const nodes = [
        makeNode('d', 'decision'),
        makeNode('a', 'process'),
        makeNode('b', 'process'),
        makeNode('m', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'd', to: 'a', label: 'hit' },
        { from: 'd', to: 'b', label: 'miss' },
        { from: 'a', to: 'm' },
        { from: 'b', to: 'm' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      const mid = (centerOf(result, 'a') + centerOf(result, 'b')) / 2;
      expect(Math.abs(centerOf(result, 'm') - mid)).toBeLessThanOrEqual(1);
      expect(Math.abs(centerOf(result, 'm') - centerOf(result, 'd'))).toBeLessThanOrEqual(1);
    });

    it('keeps the rect-to-rect rank gap at exactly 116 (60 + 56)', () => {
      const result = calculateDiagramLayout(
        [makeNode('a', 'input'), makeNode('b', 'process')],
        [{ from: 'a', to: 'b' }],
        'flow'
      );
      const a = result.nodes.find((n) => n.id === 'a')!;
      const b = result.nodes.find((n) => n.id === 'b')!;
      expect(b.position.y - a.position.y).toBe(NODE_HEIGHT + 56);
    });

    it('routes decision branches through left/right/bottom vertex handles', () => {
      expect(decisionSourceHandle(230, 95)).toBe('l');
      expect(decisionSourceHandle(230, 365)).toBe('r');
      expect(decisionSourceHandle(230, 230)).toBe('b');
      // ±2px dead-zone: sub-pixel jogs stay on the bottom handle.
      expect(decisionSourceHandle(100, 102)).toBe('b');
      expect(decisionSourceHandle(100, 98)).toBe('b');
      expect(decisionSourceHandle(100, 103)).toBe('r');
      expect(decisionSourceHandle(100, 97)).toBe('l');
    });
  });

  describe('Determinism', () => {
    it('returns byte-identical output on repeat calls for every diagram type', () => {
      for (const [type, fixture] of Object.entries(EIGHT_NODE_FIXTURES)) {
        const first = JSON.stringify(
          calculateDiagramLayout(fixture.nodes, fixture.edges, type as never)
        );
        const second = JSON.stringify(
          calculateDiagramLayout(fixture.nodes, fixture.edges, type as never)
        );
        expect(first, `"${type}" layout is unstable`).toBe(second);
      }
    });

    it('breaks ties by code point, not by locale collation', () => {
      // localeCompare puts "a" before "B"; code point puts "B" (0x42) first.
      // The layout must not change when the runtime default locale changes.
      const nodes = [makeNode('a', 'process'), makeNode('B', 'process'), makeNode('z', 'input')];
      const edges: DiagramEdge[] = [
        { from: 'z', to: 'a' },
        { from: 'z', to: 'B' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      const a = result.nodes.find((n) => n.id === 'a')!;
      const b = result.nodes.find((n) => n.id === 'B')!;

      // Same rank (both depth 1), ordered left-to-right by code point: B left of a.
      expect(b.position.y).toBe(a.position.y);
      expect(b.position.x).toBeLessThan(a.position.x);
    });
  });

  describe('Sequence ordering with actor lanes', () => {
    it('orders messages in time order, not merely below their actor', () => {
      const nodes = [
        makeNode('client', 'service', 'Client'),
        makeNode('server', 'service', 'Server'),
        makeNode('request', 'input', 'Request'),
        makeNode('response', 'output', 'Response'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'client', to: 'request' },
        { from: 'request', to: 'server' },
        { from: 'server', to: 'response' },
        { from: 'response', to: 'client' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'sequence');
      const y = (id: string) => result.nodes.find((n) => n.id === id)!.position.y;

      // Time flows strictly top to bottom across the whole timeline.
      expect(y('client')).toBeLessThan(y('request'));
      expect(y('request')).toBeLessThan(y('server'));
      expect(y('server')).toBeLessThan(y('response'));
      expect(y('request')).toBeLessThan(y('response'));
    });

    it('gives each distinct actor its own lane', () => {
      const fixture = EIGHT_NODE_FIXTURES.sequence;
      const result = calculateDiagramLayout(fixture.nodes, fixture.edges, 'sequence');
      const actorX = new Set(
        fixture.nodes
          .filter((n) => n.type === 'process' || n.type === 'service')
          .map((n) => result.nodes.find((r) => r.id === n.id)!.position.x)
      );
      expect(actorX.size).toBeGreaterThanOrEqual(4);
    });
  });

  describe('Disconnected subgraph spacing', () => {
    it('leaves the full 300px gap between stacked components', () => {
      const nodes = [
        makeNode('a1', 'input'),
        makeNode('a2', 'output'),
        makeNode('b1', 'input'),
        makeNode('b2', 'output'),
      ];
      const edges: DiagramEdge[] = [
        { from: 'a1', to: 'a2' },
        { from: 'b1', to: 'b2' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      const aMaxY = Math.max(
        ...nodes
          .filter((n) => n.id.startsWith('a'))
          .map((n) => result.nodes.find((r) => r.id === n.id)!.position.y)
      );
      const bMinY = Math.min(
        ...nodes
          .filter((n) => n.id.startsWith('b'))
          .map((n) => result.nodes.find((r) => r.id === n.id)!.position.y)
      );

      // COMPONENT_GAP is measured edge-to-edge, so the anchor delta includes
      // the height of the box above it.
      expect(bMinY - (aMaxY + NODE_HEIGHT)).toBe(300);
    });
  });

  describe('Styling pass-through', () => {
    it('carries authored color and icon through the layout to the renderer', () => {
      // Without this the W1.2 optional styling fields are validated, then dropped.
      const nodes: DiagramNode[] = [
        { id: 'a', label: 'A', type: 'input', color: '#123456', icon: 'shield' },
        { id: 'b', label: 'B', type: 'output' },
      ];
      const result = calculateDiagramLayout(nodes, [{ from: 'a', to: 'b' }], 'flow');
      const a = result.nodes.find((n) => n.id === 'a')!;
      const b = result.nodes.find((n) => n.id === 'b')!;

      expect(a.color).toBe('#123456');
      expect(a.icon).toBe('shield');
      expect(b.color).toBeUndefined();
      expect(b.icon).toBeUndefined();
    });

    it('preserves styling across the disconnected-component path', () => {
      const nodes: DiagramNode[] = [
        { id: 'a1', label: 'A1', type: 'input', color: '#abcdef' },
        { id: 'a2', label: 'A2', type: 'output' },
        { id: 'b1', label: 'B1', type: 'service', icon: 'database' },
        { id: 'b2', label: 'B2', type: 'storage' },
      ];
      const edges: DiagramEdge[] = [
        { from: 'a1', to: 'a2' },
        { from: 'b1', to: 'b2' },
      ];
      const result = calculateDiagramLayout(nodes, edges, 'flow');
      expect(result.nodes.find((n) => n.id === 'a1')!.color).toBe('#abcdef');
      expect(result.nodes.find((n) => n.id === 'b1')!.icon).toBe('database');
    });
  });

  describe('Input immutability', () => {
    it('never mutates the caller node objects', () => {
      const nodes = [makeNode('a', 'input'), makeNode('b', 'output')];
      const snapshot = JSON.stringify(nodes);
      calculateDiagramLayout(nodes, [{ from: 'a', to: 'b' }], 'flow');
      expect(JSON.stringify(nodes)).toBe(snapshot);
    });
  });
});
