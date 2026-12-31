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

// ─── Cross-track foundations: the "start here" on-ramp ──────────────────────
//
// A track can sit ON TOP of another (System Design reuses Backend lessons as
// prerequisites). A learner who came only for this track must be told which
// foundations to pick up first — not "go do all 122 Backend lessons". The minimum
// on-ramp is DERIVED from the same lesson DAG: count how many lessons in this
// track depend on each cross-track prerequisite and surface the most-reused ones.
// No hand-authored pointer list to drift; drop a lesson in and the count updates.
// Advisory only — nothing is locked (open curriculum).

export interface TrackFoundation {
  id: string;
  title: string;
  /** Source track that owns this prerequisite lesson. */
  trackId: string;
  trackTitle: string;
  /** How many lessons in the dependent track list this as a prerequisite. */
  dependents: number;
  /** Learning order within the source track (module index, then lesson index). */
  order: number;
  completed: boolean;
}

export interface FoundationGroup {
  trackId: string;
  trackTitle: string;
  /** Every cross-track foundation from this source track, in learning order. */
  foundations: TrackFoundation[];
  completed: number;
}

export interface TrackFoundations {
  /** Source-track groups (a track may build on more than one other track). */
  groups: FoundationGroup[];
  /** Top `limit` by reuse, re-sorted into learning order for display. */
  top: TrackFoundation[];
  /** Distinct cross-track foundations across all source tracks. */
  total: number;
  /** Distinct cross-track foundations not yet completed. */
  remaining: number;
}

/**
 * The cross-track "start here" foundations for `track`, derived from the lesson
 * DAG. `top` is the most-reused `limit` prerequisites (ties broken by learning
 * order, then id code-point), presented in learning order; `groups` carries the
 * full set per source track for an expandable "show all". A track with no
 * cross-track prerequisites (e.g. Backend itself) returns empty groups/top.
 */
export function getTrackFoundations(
  track: Track,
  allTracks: Track[],
  completedLessons: string[],
  limit = 6
): TrackFoundations {
  // Global lesson index across every track: id -> owner + learning order.
  const index = new Map<
    string,
    { title: string; trackId: string; trackTitle: string; order: number }
  >();
  for (const t of allTracks) {
    t.modules.forEach((m, mi) => {
      m.lessons.forEach((l, li) => {
        index.set(l.id, {
          title: l.title,
          trackId: t.id,
          trackTitle: t.title,
          order: mi * 10000 + li,
        });
      });
    });
  }

  const done = new Set(completedLessons);
  const counts = new Map<string, number>();
  for (const m of track.modules) {
    for (const l of m.lessons) {
      for (const p of l.prerequisites) {
        const info = index.get(p);
        if (!info || info.trackId === track.id) continue; // unknown or same-track
        counts.set(p, (counts.get(p) ?? 0) + 1);
      }
    }
  }

  const foundations: TrackFoundation[] = [...counts.entries()].map(([id, dependents]) => {
    const info = index.get(id)!;
    return {
      id,
      title: info.title,
      trackId: info.trackId,
      trackTitle: info.trackTitle,
      dependents,
      order: info.order,
      completed: done.has(id),
    };
  });

  const byReuse = (a: TrackFoundation, b: TrackFoundation) =>
    b.dependents - a.dependents || a.order - b.order || byCodePoint(a.id, b.id);
  const byLearning = (a: TrackFoundation, b: TrackFoundation) =>
    a.order - b.order || byCodePoint(a.id, b.id);

  const top = [...foundations].sort(byReuse).slice(0, limit).sort(byLearning);

  const groupMap = new Map<string, FoundationGroup>();
  for (const f of [...foundations].sort(byLearning)) {
    let g = groupMap.get(f.trackId);
    if (!g) {
      g = { trackId: f.trackId, trackTitle: f.trackTitle, foundations: [], completed: 0 };
      groupMap.set(f.trackId, g);
    }
    g.foundations.push(f);
    if (f.completed) g.completed += 1;
  }
  const groups = [...groupMap.values()].sort((a, b) => byCodePoint(a.trackId, b.trackId));

  return {
    groups,
    top,
    total: foundations.length,
    remaining: foundations.filter((f) => !f.completed).length,
  };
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
export const PHASE_GAP_X = 32;
export const PHASE_GAP_Y = 18;
export const PHASE_PAD = 16;
export const PHASE_HEADER = 40;
export const PHASE_PAD_BOTTOM = 16;
export const PHASE_GAP = 90;
export const PHASE_MAX_PER_COL = 6;

const PHASE_LABELS: Record<string, Record<number, string>> = {
  'computer-science': {
    0: 'CS Foundations',
  },
  backend: {
    0: 'Foundations',
    1: 'Core Backend',
    2: 'Scale & Production',
    3: 'AI Engineering',
    4: 'Projects',
    5: 'Mastery',
  },
  'system-design': {
    0: 'Design Core',
    1: 'Advanced Cases & Mastery',
  },
  'software-architecture': {
    0: 'Architecture Spine',
  },
  frontend: {
    0: 'Foundations',
    1: 'Core Frontend',
    2: 'Quality & Production',
    3: 'AI-Assisted Frontend',
    4: 'Projects',
    5: 'Mastery',
  },
  fullstack: {
    0: 'Orientation',
    1: 'Feature Delivery',
    2: 'Deploy & Automate',
    4: 'Projects',
    5: 'Mastery',
  },
  'ai-productivity': {
    0: 'Foundations & Prompting',
    1: 'Workflows',
    4: 'Projects',
    5: 'Mastery',
  },
  dsa: {
    0: 'Structures, Algorithms & Techniques',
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
  /** Sub-column index within the phase panel (0-based). */
  col: number;
  /** Row index within the sub-column (0-based). */
  row: number;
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
    const n = phase.modules.length;
    const subCols = Math.max(1, Math.ceil(n / PHASE_MAX_PER_COL));
    // Balance the sub-columns: distribute n modules as evenly as possible across
    // subCols columns (the first n%subCols columns get one extra). The old
    // floor(i/MAX) split left a 6-card column beside a 1-card column (7 -> 6+1),
    // creating large dead pockets; 7 now lays out 4+3, 10 -> 5+5, 9 -> 5+4.
    const base = Math.floor(n / subCols);
    const rem = n % subCols;
    const rows = base + (rem > 0 ? 1 : 0);
    const colOf: number[] = [];
    const rowOf: number[] = [];
    let idx = 0;
    for (let c = 0; c < subCols; c++) {
      const cnt = base + (c < rem ? 1 : 0);
      for (let r = 0; r < cnt; r++) {
        colOf[idx] = c;
        rowOf[idx] = r;
        idx++;
      }
    }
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
      const subCol = colOf[i];
      const row = rowOf[i];
      nodes.push({
        ...mod,
        parentId: phase.id,
        col: subCol,
        row,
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

// ─── Obstacle-free orthogonal edge routing ──────────────────────────────────
//
// The review's recurring defect: connectors slicing through card interiors. The
// fix is to route every edge through channels that are card-free BY CONSTRUCTION:
// the 18px row gaps (horizontal), the 32px gutters between sub-columns and the
// 16px panel padding (vertical), and the 90px gap between phase panels. No segment
// ever crosses a card body, so lines never obscure text regardless of z-order.
//
// Pure + deterministic so graphRouting.test.ts can assert, for EVERY ordered card
// pair in a track, that no segment intersects any third card's interior.

export interface RoutePoint {
  x: number;
  y: number;
}

/**
 * Waypoints for the edge source→target. Endpoints sit on the two cards' borders;
 * every interior segment runs inside a channel. `stagger` separates parallel
 * cross-phase trunks so completed/pending lanes stay distinct.
 */
export function computeEdgeRoute(
  s: PhaseGraphNode,
  t: PhaseGraphNode,
  groups: PhaseGroup[],
  stagger = 0
): RoutePoint[] {
  const gs = groups.find((g) => g.id === s.parentId)!;
  const gt = groups.find((g) => g.id === t.parentId)!;
  const scx = s.position.x + PHASE_CARD_WIDTH / 2;
  const scy = s.position.y + PHASE_CARD_HEIGHT / 2;
  const tcx = t.position.x + PHASE_CARD_WIDTH / 2;
  const tcy = t.position.y + PHASE_CARD_HEIGHT / 2;
  const sBottom = s.position.y + PHASE_CARD_HEIGHT;
  const tTop = t.position.y;
  const sRight = s.position.x + PHASE_CARD_WIDTH;
  const sLeft = s.position.x;
  const tRight = t.position.x + PHASE_CARD_WIDTH;
  const tLeft = t.position.x;
  const subOf = (g: PhaseGroup) => Math.round((g.width - 2 * PHASE_PAD + PHASE_GAP_X) / (PHASE_CARD_WIDTH + PHASE_GAP_X));
  const rightLane = (col: number, g: PhaseGroup) =>
    g.position.x + PHASE_PAD + col * (PHASE_CARD_WIDTH + PHASE_GAP_X) + PHASE_CARD_WIDTH +
    (col < subOf(g) - 1 ? PHASE_GAP_X / 2 : PHASE_PAD / 2);
  const leftLane = (col: number, g: PhaseGroup) =>
    col === 0
      ? g.position.x + PHASE_PAD / 2
      : g.position.x + PHASE_PAD + col * (PHASE_CARD_WIDTH + PHASE_GAP_X) - PHASE_GAP_X / 2;
  const gapBelow = (row: number) => PHASE_HEADER + row * (PHASE_CARD_HEIGHT + PHASE_GAP_Y) + PHASE_CARD_HEIGHT + PHASE_GAP_Y / 2;
  const gapAbove = (row: number) => PHASE_HEADER + row * (PHASE_CARD_HEIGHT + PHASE_GAP_Y) - PHASE_GAP_Y / 2;

  if (s.parentId === t.parentId) {
    if (s.col === t.col) {
      if (t.row === s.row + 1) return [{ x: scx, y: sBottom }, { x: tcx, y: tTop }];
      if (t.row > s.row) {
        const lx = rightLane(s.col, gs);
        return [{ x: sRight, y: scy }, { x: lx, y: scy }, { x: lx, y: tcy }, { x: tRight, y: tcy }];
      }
      const lx = leftLane(s.col, gs);
      return [{ x: sLeft, y: scy }, { x: lx, y: scy }, { x: lx, y: tcy }, { x: tLeft, y: tcy }];
    }
    if (t.row === s.row) {
      return t.col > s.col
        ? [{ x: sRight, y: scy }, { x: tLeft, y: tcy }]
        : [{ x: sLeft, y: scy }, { x: tRight, y: tcy }];
    }
    if (Math.abs(t.col - s.col) === 1) {
      if (t.col > s.col) {
        const lx = rightLane(s.col, gs);
        return [{ x: sRight, y: scy }, { x: lx, y: scy }, { x: lx, y: tcy }, { x: tLeft, y: tcy }];
      }
      const lx = leftLane(s.col, gs);
      return [{ x: sLeft, y: scy }, { x: lx, y: scy }, { x: lx, y: tcy }, { x: tRight, y: tcy }];
    }
    const y1 = gapBelow(s.row);
    const y2 = gapAbove(t.row);
    const lx = rightLane(s.col, gs);
    return [{ x: scx, y: sBottom }, { x: scx, y: y1 }, { x: lx, y: y1 }, { x: lx, y: y2 }, { x: tcx, y: y2 }, { x: tcx, y: tTop }];
  }

  // Cross-phase: down into the row gap, across the inter-panel lane, into the row
  // gap above the target, then down onto its top border.
  const y1 = gapBelow(s.row);
  const y2 = gapAbove(t.row);
  const forward = gt.position.x > gs.position.x;
  const lx = forward
    ? gs.position.x + gs.width + 30 + (stagger % 3) * 15
    : gs.position.x - 30 - (stagger % 3) * 15;
  return [{ x: scx, y: sBottom }, { x: scx, y: y1 }, { x: lx, y: y1 }, { x: lx, y: y2 }, { x: tcx, y: y2 }, { x: tcx, y: tTop }];
}

/** Rounded orthogonal SVG path through waypoints (radius clamped to half the
 *  shortest adjacent segment so corners never overshoot a channel). */
export function orthPath(points: RoutePoint[], radius = 6): string {
  if (points.length < 2) return '';
  const dist = (a: RoutePoint, b: RoutePoint) => Math.hypot(b.x - a.x, b.y - a.y);
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i - 1];
    const c = points[i];
    const n = points[i + 1];
    const r = Math.min(radius, dist(p, c) / 2, dist(c, n) / 2);
    const inX = c.x - Math.sign(c.x - p.x) * r;
    const inY = c.y - Math.sign(c.y - p.y) * r;
    const outX = c.x + Math.sign(n.x - c.x) * r;
    const outY = c.y + Math.sign(n.y - c.y) * r;
    d += ` L ${inX} ${inY} Q ${c.x} ${c.y} ${outX} ${outY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}
