/**
 * Track map derivation — the data behind the /track/:id/map page.
 *
 * The map is DERIVED from the same JSON bundles the sidebar reads: nodes are
 * modules, edges are the module-level prerequisite chain implied by the lesson
 * DAG. There is deliberately no separate "roadmap file" to author or drift out
 * of sync — drop a new module bundle in and the map grows an edge.
 *
 * Pure and React-free so it is unit-testable (trackMap.test.ts) and so the
 * React Flow page stays a thin renderer. Layout is deterministic: longest-path
 * ranks top→bottom, modules centered within each rank, ties broken by
 * (order, id) with code-point comparison (house convention: no localeCompare).
 *
 * Cross-track prerequisites (e.g. the architecture track reusing backend
 * lessons) are ignored for edges — a track map shows ITS track; the lesson
 * page still lists every prerequisite as "Recommended first".
 */
import type { Track } from './schema';

export interface TrackMapNode {
  id: string;
  title: string;
  description: string;
  /** Explicit module order from the bundle (display tie-breaker). */
  order: number;
  lessonCount: number;
  minutes: number;
  lessonIds: string[];
  firstLessonId: string;
  /** Longest-path depth from a root module (0-based). */
  rank: number;
  /** Index within the rank row, left→right. */
  column: number;
  position: { x: number; y: number };
}

export interface TrackMapEdge {
  /** Prerequisite module id (edge source, drawn above). */
  from: string;
  /** Dependent module id (edge target, drawn below). */
  to: string;
}

export interface TrackMapGraph {
  nodes: TrackMapNode[];
  edges: TrackMapEdge[];
  width: number;
  height: number;
}

/** Visual contract shared with TrackMap.tsx (node card size + gaps). */
export const MAP_NODE_WIDTH = 232;
export const MAP_NODE_HEIGHT = 112;
export const MAP_GAP_X = 48;
export const MAP_GAP_Y = 64;

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function buildTrackMap(track: Track): TrackMapGraph {
  // The loader already sorts modules by (order, id) and drops the numeric order
  // from the merged shape, so the array index IS the display order.
  const orderOf = new Map(track.modules.map((m, i) => [m.id, i]));
  const sorted = [...track.modules].sort(
    (a, b) => (orderOf.get(a.id) ?? 0) - (orderOf.get(b.id) ?? 0) || byCodePoint(a.id, b.id)
  );

  // lesson id → owning module (this track only).
  const owner = new Map<string, string>();
  for (const mod of sorted) {
    for (const lesson of mod.lessons) owner.set(lesson.id, mod.id);
  }

  // Module-level dependency sets: every prerequisite lesson's owner, minus self.
  const deps = new Map<string, Set<string>>();
  for (const mod of sorted) {
    const set = new Set<string>();
    for (const lesson of mod.lessons) {
      for (const prereq of lesson.prerequisites) {
        const prereqOwner = owner.get(prereq);
        if (prereqOwner && prereqOwner !== mod.id) set.add(prereqOwner);
      }
    }
    deps.set(mod.id, set);
  }

  // Transitive ancestor closure (memoized DFS). The lesson DAG is validated
  // elsewhere (schema.test.ts); a cycle here would mean module-level feedback,
  // which the lesson DAG cannot produce — still, fail loudly rather than loop.
  const ancestors = new Map<string, Set<string>>();
  const visiting = new Set<string>();
  const closure = (id: string): Set<string> => {
    const cached = ancestors.get(id);
    if (cached) return cached;
    if (visiting.has(id)) {
      throw new Error(`trackMap: module dependency cycle involving "${id}"`);
    }
    visiting.add(id);
    const acc = new Set<string>();
    for (const dep of deps.get(id) ?? []) {
      acc.add(dep);
      for (const a of closure(dep)) acc.add(a);
    }
    visiting.delete(id);
    ancestors.set(id, acc);
    return acc;
  };
  for (const mod of sorted) closure(mod.id);

  // Transitive reduction: u→v is redundant when another prerequisite w of v
  // already has u as an ancestor — the longer path implies the shortcut.
  const edges: TrackMapEdge[] = [];
  for (const mod of sorted) {
    for (const u of [...(deps.get(mod.id) ?? [])].sort(byCodePoint)) {
      const redundant = [...(deps.get(mod.id) ?? [])].some(
        (w) => w !== u && (ancestors.get(w) ?? new Set()).has(u)
      );
      if (!redundant) edges.push({ from: u, to: mod.id });
    }
  }
  edges.sort((a, b) => byCodePoint(a.from, b.from) || byCodePoint(a.to, b.to));

  // Longest-path ranks over the reduced edges (same ranks as the full graph).
  const reducedDeps = new Map<string, string[]>(sorted.map((m) => [m.id, []]));
  for (const e of edges) reducedDeps.get(e.to)!.push(e.from);
  const rankOf = new Map<string, number>();
  const rank = (id: string): number => {
    const cached = rankOf.get(id);
    if (cached !== undefined) return cached;
    const ds = reducedDeps.get(id) ?? [];
    const r = ds.length === 0 ? 0 : 1 + Math.max(...ds.map(rank));
    rankOf.set(id, r);
    return r;
  };

  // Group by rank; center each row on a common axis.
  const rows = new Map<number, typeof sorted>();
  for (const mod of sorted) {
    const r = rank(mod.id);
    const row = rows.get(r) ?? [];
    row.push(mod);
    rows.set(r, row);
  }
  const rowWidth = (count: number) => count * MAP_NODE_WIDTH + (count - 1) * MAP_GAP_X;
  const maxRowWidth = Math.max(...[...rows.values()].map((row) => rowWidth(row.length)));

  const nodes: TrackMapNode[] = [];
  for (const [r, row] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    const startX = (maxRowWidth - rowWidth(row.length)) / 2;
    row.forEach((mod, column) => {
      nodes.push({
        id: mod.id,
        title: mod.title,
        description: mod.description,
        order: orderOf.get(mod.id) ?? 0,
        lessonCount: mod.lessons.length,
        minutes: mod.lessons.reduce((sum, l) => sum + l.metadata.estimatedMinutes, 0),
        lessonIds: mod.lessons.map((l) => l.id),
        firstLessonId: mod.lessons[0]?.id ?? '',
        rank: r,
        column,
        position: {
          x: startX + column * (MAP_NODE_WIDTH + MAP_GAP_X),
          y: r * (MAP_NODE_HEIGHT + MAP_GAP_Y),
        },
      });
    });
  }

  const rankCount = rows.size;
  return {
    nodes,
    edges,
    width: maxRowWidth,
    height: rankCount * (MAP_NODE_HEIGHT + MAP_GAP_Y) - MAP_GAP_Y,
  };
}

export type ModuleState = 'complete' | 'in-progress' | 'not-started';

export interface ModuleProgress {
  completed: number;
  total: number;
  percent: number;
  state: ModuleState;
}

export function moduleProgress(lessonIds: string[], completedLessons: string[]): ModuleProgress {
  const done = new Set(completedLessons);
  const completed = lessonIds.filter((id) => done.has(id)).length;
  const total = lessonIds.length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const state: ModuleState =
    total > 0 && completed === total ? 'complete' : completed > 0 ? 'in-progress' : 'not-started';
  return { completed, total, percent, state };
}

/** Where a node click lands: first uncompleted lesson, else the first lesson.
 * Accepts any shape carrying lessonIds + firstLessonId (TrackMapNode, PhaseModule). */
export function nextLessonInModule(
  node: { lessonIds: string[]; firstLessonId: string },
  completedLessons: string[]
): string {
  const done = new Set(completedLessons);
  return node.lessonIds.find((id) => !done.has(id)) ?? node.firstLessonId;
}

// ─── Phases: the journey view + the phase-column graph ──────────────────────
//
// A 31-module track rendered as one longest-path chain is ~3600px tall, so a
// fit-to-screen graph zooms to ~0.18 and is unreadable. Real roadmaps group
// topics into phases. We derive phases from the module id's leading number
// (our authoring convention: m00..m06, m10..m19, m20..m28, m30..m32, m40, m50
// — and sd00/sa00 for the next tracks), banded by decade. No content edits and
// no per-track hardcoding of module lists: drop a module in and it lands in the
// right phase. Labels are a small optional table; unknown bands get "Phase N".

export const PHASE_CARD_WIDTH = 210;
export const PHASE_CARD_HEIGHT = 92;
export const PHASE_GAP_X = 28;
export const PHASE_GAP_Y = 18;
export const PHASE_PAD = 16;
export const PHASE_HEADER = 40;
export const PHASE_PAD_BOTTOM = 16;
export const PHASE_GAP = 90;
export const PHASE_MAX_PER_COL = 6;

const PHASE_LABELS: Record<string, Record<number, string>> = {
  backend: {
    0: 'Foundations',
    1: 'Core Backend',
    2: 'Scale & Production',
    3: 'AI Engineering',
    4: 'Projects',
    5: 'Mastery',
  },
};

/** Decade band of a module id's first integer (m17 -> 1, sd03 -> 0). */
export function phaseBandOf(moduleId: string): number {
  const m = /(\d+)/.exec(moduleId);
  return m ? Math.floor(parseInt(m[1], 10) / 10) : 0;
}

export interface PhaseModule {
  id: string;
  title: string;
  description: string;
  lessonCount: number;
  minutes: number;
  lessonIds: string[];
  firstLessonId: string;
}

export interface TrackPhase {
  id: string;
  label: string;
  index: number;
  modules: PhaseModule[];
  lessonCount: number;
  minutes: number;
}

function toPhaseModule(mod: Track['modules'][number]): PhaseModule {
  return {
    id: mod.id,
    title: mod.title,
    description: mod.description,
    lessonCount: mod.lessons.length,
    minutes: mod.lessons.reduce((s, l) => s + l.metadata.estimatedMinutes, 0),
    lessonIds: mod.lessons.map((l) => l.id),
    firstLessonId: mod.lessons[0]?.id ?? '',
  };
}

/** Ordered phases covering every module exactly once, in display order. */
export function buildTrackPhases(track: Track): TrackPhase[] {
  const labels = PHASE_LABELS[track.id] ?? {};
  const byBand = new Map<number, PhaseModule[]>();
  for (const mod of track.modules) {
    const b = phaseBandOf(mod.id);
    byBand.set(b, [...(byBand.get(b) ?? []), toPhaseModule(mod)]);
  }
  return [...byBand.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([band, modules], index) => ({
      id: `phase-${band}`,
      label: labels[band] ?? `Phase ${index + 1}`,
      index,
      modules,
      lessonCount: modules.reduce((s, m) => s + m.lessonCount, 0),
      minutes: modules.reduce((s, m) => s + m.minutes, 0),
    }));
}

export interface PhaseGroup {
  id: string;
  label: string;
  index: number;
  position: { x: number; y: number };
  width: number;
  height: number;
  lessonCount: number;
  minutes: number;
}

export interface PhaseGraphNode extends PhaseModule {
  parentId: string;
  position: { x: number; y: number };
}

export interface PhaseGraph {
  groups: PhaseGroup[];
  nodes: PhaseGraphNode[];
  edges: TrackMapEdge[];
  width: number;
  height: number;
}

/**
 * Phase-column layout for the graph view: phases left→right, modules stacked
 * within a phase and wrapped into sub-columns of PHASE_MAX_PER_COL so no phase
 * towers over the others. Edges are the same transitive reduction as
 * buildTrackMap. Groups are background panels (rendered behind, non-interactive);
 * module cards sit at absolute positions inside them.
 */
export function buildPhaseGraph(track: Track): PhaseGraph {
  const phases = buildTrackPhases(track);
  const edges = buildTrackMap(track).edges;
  const groups: PhaseGroup[] = [];
  const nodes: PhaseGraphNode[] = [];
  let x = 0;
  let height = 0;
  for (const phase of phases) {
    const subCols = Math.max(1, Math.ceil(phase.modules.length / PHASE_MAX_PER_COL));
    const rows = Math.min(phase.modules.length, PHASE_MAX_PER_COL);
    const width = subCols * (PHASE_CARD_WIDTH + PHASE_GAP_X) - PHASE_GAP_X + 2 * PHASE_PAD;
    const gHeight =
      PHASE_HEADER + rows * (PHASE_CARD_HEIGHT + PHASE_GAP_Y) - PHASE_GAP_Y + PHASE_PAD_BOTTOM;
    groups.push({
      id: phase.id,
      label: phase.label,
      index: phase.index,
      position: { x, y: 0 },
      width,
      height: gHeight,
      lessonCount: phase.lessonCount,
      minutes: phase.minutes,
    });
    phase.modules.forEach((mod, i) => {
      const subCol = Math.floor(i / PHASE_MAX_PER_COL);
      const row = i % PHASE_MAX_PER_COL;
      nodes.push({
        ...mod,
        parentId: phase.id,
        position: {
          x: x + PHASE_PAD + subCol * (PHASE_CARD_WIDTH + PHASE_GAP_X),
          y: PHASE_HEADER + row * (PHASE_CARD_HEIGHT + PHASE_GAP_Y),
        },
      });
    });
    x += width + PHASE_GAP;
    height = Math.max(height, gHeight);
  }
  return { groups, nodes, edges, width: x - PHASE_GAP, height };
}
