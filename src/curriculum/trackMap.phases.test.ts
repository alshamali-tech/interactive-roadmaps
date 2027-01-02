/**
 * Phase derivation + phase-column graph tests.
 *
 * The Journey view and the Graph view both read these pure builders. Assert:
 * phases cover every module exactly once in display order with exact totals;
 * the backend track lands in the six expected phases; the phase graph keeps
 * every card inside its panel, panels non-overlapping, cards non-overlapping,
 * edges referencing real modules, and the layout deterministic.
 */
import { describe, it, expect } from 'vitest';
import { tracks } from './graph';
import type { Track, Lesson } from './schema';
import {
  buildTrackPhases,
  buildPhaseGraph,
  phaseBandOf,
  PHASE_CARD_WIDTH,
  PHASE_CARD_HEIGHT,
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
function mkTrack(id: string, mods: { id: string; lessons: Lesson[] }[]): Track {
  return {
    id,
    title: id,
    description: '',
    modules: mods.map((m) => ({ id: m.id, title: m.id, description: '', lessons: m.lessons })),
  };
}

describe('phaseBandOf', () => {
  it('bands by the decade of the first integer', () => {
    expect(phaseBandOf('m00-web-foundations')).toBe(0);
    expect(phaseBandOf('m17-testing-delivery')).toBe(1);
    expect(phaseBandOf('m28-data-and-time-correctness')).toBe(2);
    expect(phaseBandOf('m40-projects')).toBe(4);
    expect(phaseBandOf('sd03-case-studies')).toBe(0);
    expect(phaseBandOf('no-digits')).toBe(0);
  });
});

describe('buildTrackPhases — synthetic', () => {
  const track = mkTrack('fixture', [
    { id: 'm00-a', lessons: [mkLesson('a1')] },
    { id: 'm01-b', lessons: [mkLesson('b1', ['a1'])] },
    { id: 'm10-c', lessons: [mkLesson('c1', ['b1'])] },
    { id: 'm20-d', lessons: [mkLesson('d1', ['c1'])] },
  ]);
  const phases = buildTrackPhases(track);

  it('covers every module exactly once, in display order', () => {
    const seen = phases.flatMap((p) => p.modules.map((m) => m.id));
    expect(seen).toEqual(['m00-a', 'm01-b', 'm10-c', 'm20-d']);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('groups by decade and sums lessons/minutes', () => {
    expect(phases.map((p) => p.modules.length)).toEqual([2, 1, 1]);
    expect(phases[0].lessonCount).toBe(2);
    expect(phases[0].minutes).toBe(20);
    expect(phases.reduce((s, p) => s + p.lessonCount, 0)).toBe(4);
  });

  it('uses generic labels for an unknown track', () => {
    expect(phases[0].label).toBe('Phase 1');
  });
});

describe('buildTrackPhases / buildPhaseGraph — live backend', () => {
  const backend = tracks.find((t) => t.id === 'backend');
  it('exists (non-vacuous)', () => expect(backend).toBeDefined());
  if (!backend) return;
  const phases = buildTrackPhases(backend);
  const graph = buildPhaseGraph(backend);

  it('has the six expected phases with the expected module counts', () => {
    expect(phases.map((p) => p.label)).toEqual([
      'Foundations',
      'Core Backend',
      'Scale & Production',
      'AI Engineering',
      'Projects',
      'Mastery',
    ]);
    expect(phases.map((p) => p.modules.length)).toEqual([7, 10, 9, 4, 1, 1]);
  });

  it('phase totals match the track totals', () => {
    const lessons = backend.modules.reduce((s, m) => s + m.lessons.length, 0);
    const minutes = backend.modules.reduce(
      (s, m) => s + m.lessons.reduce((x, l) => x + l.metadata.estimatedMinutes, 0),
      0
    );
    expect(phases.reduce((s, p) => s + p.lessonCount, 0)).toBe(lessons);
    expect(phases.reduce((s, p) => s + p.minutes, 0)).toBe(minutes);
    expect(graph.nodes.length).toBe(backend.modules.length);
  });

  it('keeps every card inside its panel and panels non-overlapping', () => {
    const gmap = new Map(graph.groups.map((g) => [g.id, g]));
    for (const n of graph.nodes) {
      const g = gmap.get(n.parentId)!;
      expect(g).toBeDefined();
      expect(n.position.x).toBeGreaterThanOrEqual(g.position.x);
      expect(n.position.y).toBeGreaterThanOrEqual(g.position.y);
      expect(n.position.x + PHASE_CARD_WIDTH).toBeLessThanOrEqual(g.position.x + g.width);
      expect(n.position.y + PHASE_CARD_HEIGHT).toBeLessThanOrEqual(g.position.y + g.height);
    }
    for (let i = 1; i < graph.groups.length; i++) {
      const a = graph.groups[i - 1];
      const b = graph.groups[i];
      expect(b.position.x).toBeGreaterThanOrEqual(a.position.x + a.width);
    }
  });

  it('has no overlapping module cards', () => {
    for (let i = 0; i < graph.nodes.length; i++) {
      for (let j = i + 1; j < graph.nodes.length; j++) {
        const a = graph.nodes[i];
        const b = graph.nodes[j];
        const overlap = !(
          a.position.x + PHASE_CARD_WIDTH <= b.position.x ||
          b.position.x + PHASE_CARD_WIDTH <= a.position.x ||
          a.position.y + PHASE_CARD_HEIGHT <= b.position.y ||
          b.position.y + PHASE_CARD_HEIGHT <= a.position.y
        );
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('edges reference real modules and the layout is deterministic', () => {
    const ids = new Set(graph.nodes.map((n) => n.id));
    for (const e of graph.edges) {
      expect(ids.has(e.from)).toBe(true);
      expect(ids.has(e.to)).toBe(true);
    }
    expect(buildPhaseGraph(backend)).toEqual(graph);
  });
});