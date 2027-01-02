/**
 * TrackMap — the whole track as a readable roadmap (/track/:id/map).
 *
 * Two views of the SAME derived data (src/curriculum/trackMap.ts):
 *
 *  - Journey (default): semantic phase sections with module cards, progress and
 *    an expandable lesson list. Readable at 100% zoom, keyboard/screen-reader
 *    friendly, and the view a first-time visitor should see. Nothing is locked.
 *  - Graph: a React Flow canvas of phase panels + module cards laid out
 *    left→right by phase. It opens focused on YOUR current module at a readable
 *    zoom (not fit-to-a-3600px-chain), with "You are here" / "Fit" controls.
 *
 * Why not one fit-to-screen graph: a 31-module longest-path chain is ~3600px
 * tall, so fitView zooms to ~0.18 and every card is unreadable. Phases + a
 * readable default zoom fix that; the Journey view avoids it entirely.
 *
 * Open curriculum: every module and lesson is reachable from the first visit;
 * prerequisites are recommendations, not gates.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BaseEdge,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type EdgeProps,
  type NodeProps,
  type ReactFlowInstance,
  type MiniMapNodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  CheckCircle2,
  CirclePlay,
  Circle,
  Clock,
  Map as MapIcon,
  List,
  Crosshair,
  Maximize2,
  ChevronRight,
  BookOpen,
} from 'lucide-react';
import { tracks } from '@/curriculum/graph';
import {
  buildTrackPhases,
  buildPhaseGraph,
  moduleProgress,
  nextLessonInModule,
  getTrackFoundations,
  computeEdgeRoute,
  assignEdgeLanes,
  orthPath,
  PHASE_CARD_WIDTH,
  PHASE_CARD_HEIGHT,
  PHASE_BOTTOM_CLEAR,
  PHASE_TRUNK_MAX,
  type ModuleState,
  type PhaseModule,
} from '@/curriculum/trackMap';
import { useProgressStore } from '@/engine/progress';
import { usePageMeta } from '@/hooks/usePageMeta';
import { formatDuration } from '@/lib/duration';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const STATE_LABEL: Record<ModuleState, string> = {
  complete: 'Complete',
  'in-progress': 'In progress',
  'not-started': 'Not started',
};

const STATE_ICON: Record<ModuleState, typeof CheckCircle2> = {
  complete: CheckCircle2,
  'in-progress': CirclePlay,
  'not-started': Circle,
};

const STATE_CARD: Record<ModuleState, string> = {
  complete: 'border-green-500/60 bg-green-50/60 dark:bg-green-950/20',
  'in-progress': 'border-primary bg-primary/5',
  'not-started': 'border-border bg-card',
};

const STATE_ICON_COLOR: Record<ModuleState, string> = {
  // green-700 on white is 5.02:1 (AA normal text); green-600 was 3.3:1 and
  // green-500 2.28:1 — both failed for the small "Complete" label.
  complete: 'text-green-700 dark:text-green-400',
  'in-progress': 'text-primary',
  'not-started': 'text-muted-foreground',
};

const STATE_BAR: Record<ModuleState, string> = {
  complete: 'bg-green-500',
  'in-progress': 'bg-primary',
  'not-started': 'bg-muted-foreground/40',
};

// Minimap node fills, matched to the canvas state accents so the overview reads the
// same as the main graph. In-progress uses var(--primary) — the SAME token the card
// border / progress bar / legend dot use — instead of a hardcoded indigo that showed
// blue/purple in the minimap while the canvas rendered the dark primary accent.
const EDGE_COLOR: Record<ModuleState, string> = {
  complete: '#16a34a',
  'in-progress': 'var(--primary)',
  'not-started': '#64748b',
};

function ProgressBar({
  percent,
  state,
  label,
}: {
  percent: number;
  state: ModuleState;
  label: string;
}) {
  return (
    <div
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
    >
      <div
        className={cn('h-full rounded-full motion-reduce:transition-none transition-all duration-500', STATE_BAR[state])}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

// ─── Journey view ────────────────────────────────────────────────────────────

function JourneyModuleCard({
  mod,
  completedLessons,
  isCurrent,
  titles,
}: {
  mod: PhaseModule;
  completedLessons: string[];
  isCurrent: boolean;
  /** lessonId -> title for this track. Passed in rather than read from module state. */
  titles: Map<string, string>;
}) {
  const navigate = useNavigate();
  const progress = moduleProgress(mod.lessonIds, completedLessons);
  const Icon = STATE_ICON[progress.state];
  const done = new Set(completedLessons);
  const action =
    progress.state === 'complete' ? 'Review' : progress.state === 'in-progress' ? 'Continue' : 'Start';
  return (
    <div
      className={cn(
        'rounded-lg border-2 p-4 flex flex-col gap-3 shadow-sm',
        STATE_CARD[progress.state],
        isCurrent && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
      )}
    >
      <div className="flex items-start gap-2">
        <Icon className={cn('size-5 shrink-0 mt-0.5', STATE_ICON_COLOR[progress.state])} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground leading-snug">{mod.title}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {progress.completed}/{progress.total} lessons · {formatDuration(mod.minutes)}
          </p>
        </div>
        {isCurrent && (
          <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-primary bg-primary/10 rounded-full px-2 py-0.5">
            You are here
          </span>
        )}
      </div>

      <ProgressBar
        percent={progress.percent}
        state={progress.state}
        label={`${mod.title}: ${progress.completed} of ${progress.total} lessons complete`}
      />

      <div className="flex items-center justify-between gap-2">
        <span className={cn('text-xs font-medium', STATE_ICON_COLOR[progress.state])}>
          {STATE_LABEL[progress.state]}
        </span>
        <Button size="sm" onClick={() => navigate(`/lesson/${nextLessonInModule(mod, completedLessons)}`)}>
          {action}
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <details className="group">
        <summary className="cursor-pointer select-none text-xs font-medium text-primary hover:text-primary/80 list-none inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
          Show lessons
        </summary>
        <ol className="mt-2 space-y-1 border-l border-border pl-3">
          {mod.lessonIds.map((id, i) => {
            const isDone = done.has(id);
            return (
              <li key={id}>
                <Link
                  to={`/lesson/${id}`}
                  className="flex items-center gap-2 text-xs text-foreground/90 hover:text-primary rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isDone ? (
                    <CheckCircle2 className="size-3.5 text-green-600 dark:text-green-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {i + 1}. {titles.get(id) ?? id}
                  </span>
                  {isDone && <span className="sr-only">(complete)</span>}
                </Link>
              </li>
            );
          })}
        </ol>
      </details>
    </div>
  );
}

// Lesson titles come from the live track so the list shows real names, not ids.
// Built once per page render (cheap: ~122 entries) and passed down as a prop.

// ─── Graph view ──────────────────────────────────────────────────────────────

interface ModuleNodeData extends Record<string, unknown> {
  title: string;
  lessonCount: number;
  minutes: number;
  completed: number;
  percent: number;
  state: ModuleState;
  isCurrent: boolean;
  onOpen: () => void;
  /** Focus + neighbour highlighting: dimmed when a hovered card's prereq/dependent
   *  closure does not include this module. */
  dimmed: boolean;
  /** Long-range (cross-phase, skip>=1 phase) prerequisites, shown as a port badge
   *  instead of a long horizontal wire. Click to jump + focus the source. */
  fromLong: { id: string; title: string }[];
  /** Long-range dependents in later phases (outgoing port badge). */
  toLong: { id: string; title: string }[];
  onHover: () => void;
  onLeave: () => void;
  onJump: (id: string) => void;
}
type ModuleNode = Node<ModuleNodeData, 'moduleCard'>;

function GraphModuleCardInner({ data }: NodeProps<ModuleNode>) {
  const Icon = STATE_ICON[data.state];
  const hasPorts = data.fromLong.length > 0 || data.toLong.length > 0;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={data.onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          data.onOpen();
        }
      }}
      onMouseEnter={data.onHover}
      onMouseLeave={data.onLeave}
      onFocus={data.onHover}
      onBlur={data.onLeave}
      aria-label={`${data.title} — ${STATE_LABEL[data.state]}, ${data.completed} of ${data.lessonCount} lessons complete. Open lesson.`}
      className={cn(
        // OPAQUE base layer: the state tints below are translucent (green-50/60,
        // primary/5), and edges render underneath — without this base the wires
        // showed THROUGH the card and over its text (the review's z-order finding).
        'relative w-full h-full text-left rounded-lg bg-card shadow-sm cursor-pointer transition-shadow hover:shadow-md',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        data.isCurrent && 'ring-2 ring-ring'
      )}
      style={{ width: PHASE_CARD_WIDTH, height: PHASE_CARD_HEIGHT, opacity: data.dimmed ? 0.3 : 1, transition: 'opacity 150ms' }}
    >
      {/* Invisible connection handles. React Flow's getEdgePosition() returns null
          for a node with no handles (isNodeInitialized requires handleBounds), which
          makes EdgeWrapper render null — so BOTH the wire and its arrowhead vanish.
          The route itself is drawn from edge.data.path (obstacle-free channels), so
          these handles only need to exist for the edge to render; opacity 0 keeps
          them measurable but invisible (no stray dot) and pointer-events:none lets
          clicks fall through to the card. */}
      <Handle type="target" position={Position.Top} isConnectable={false} style={{ opacity: 0, pointerEvents: 'none' }} />
      <Handle type="source" position={Position.Bottom} isConnectable={false} style={{ opacity: 0, pointerEvents: 'none' }} />
      <div className={cn('w-full h-full rounded-lg border-2 px-3 py-2 flex flex-col gap-1.5', STATE_CARD[data.state])}>
        <div className={cn('flex items-start gap-1.5', hasPorts && 'pr-11')}>
          <Icon className={cn('size-4 shrink-0 mt-0.5', STATE_ICON_COLOR[data.state])} aria-hidden="true" />
          <span className="text-xs font-semibold text-foreground leading-snug line-clamp-2">{data.title}</span>
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {data.completed}/{data.lessonCount}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3" aria-hidden="true" />
            {formatDuration(data.minutes)}
          </span>
        </div>
        <ProgressBar percent={data.percent} state={data.state} label={`${data.title} progress`} />
        {hasPorts && (
          <span className="absolute top-1 right-1 flex items-center gap-1">
            {data.fromLong.length > 0 && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); data.onJump(data.fromLong[0].id); }}
                title={`Builds on ${data.fromLong.length} earlier-phase module(s): ${data.fromLong.map((f) => f.title).join(', ')}. Click to jump.`}
                aria-label={`Jump to prerequisite ${data.fromLong[0].title}`}
                className="inline-flex items-center gap-0.5 rounded border border-border bg-card px-1 py-0.5 text-[0.6rem] font-medium text-foreground/80 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                ↤{data.fromLong.length}
              </button>
            )}
            {data.toLong.length > 0 && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); data.onJump(data.toLong[0].id); }}
                title={`Feeds ${data.toLong.length} later-phase module(s): ${data.toLong.map((f) => f.title).join(', ')}. Click to jump.`}
                aria-label={`Jump to dependent ${data.toLong[0].title}`}
                className="inline-flex items-center gap-0.5 rounded border border-border bg-card px-1 py-0.5 text-[0.6rem] font-medium text-foreground/80 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                ↦{data.toLong.length}
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

// Memoised with an explicit comparator: nodes are derived purely (no render-phase
// ref cache — that was concurrent-unsafe and made the React Compiler bail), so a
// focus change rebuilds node objects; this comparator is what keeps unchanged
// cards from re-rendering their DOM. Callbacks are excluded deliberately: every
// behaviour change they could carry is reflected in a compared field (progress
// changes completed/percent/state; ports change fromLong/toLong).
const samePorts = (a: { id: string }[], b: { id: string }[]) =>
  a.length === b.length && a.every((p, i) => p.id === b[i].id);
const GraphModuleCard = memo(GraphModuleCardInner, (prev, next) => {
  const a = prev.data;
  const b = next.data;
  return (
    a.title === b.title &&
    a.state === b.state &&
    a.completed === b.completed &&
    a.percent === b.percent &&
    a.lessonCount === b.lessonCount &&
    a.minutes === b.minutes &&
    a.isCurrent === b.isCurrent &&
    a.dimmed === b.dimmed &&
    samePorts(a.fromLong, b.fromLong) &&
    samePorts(a.toLong, b.toLong)
  );
});

// Custom edge: renders the precomputed obstacle-free route (computeEdgeRoute in
// trackMap.ts). Waypoints live in edge.data so the routing stays pure/testable and
// the component is a thin renderer. Edges keep zIndex 0 (below cards at zIndex 1).
//
// GAP CASING: a wider background-coloured stroke is painted directly UNDER the
// coloured wire. SVG paints in document order, so a later edge's casing cuts a
// visible break in an earlier edge's wire wherever they cross — a crossing reads
// as a crossing, never as a T-junction/branch (the review's "no visual gap at
// crossings" finding).
//
// The casing is painted at FULL opacity, not the wire's. Inheriting the resting
// opacity (0.3) was the bug: a 30%-background stroke over a 30% wire barely
// lightens it, so two faint wires still merged into an X with no break. The
// casing is the BACKGROUND colour, so at full opacity it is invisible against
// the canvas and only erases other wires — exactly the intended "hop". Paint
// order (below) keeps a faint edge from punching a hole in a highlighted one.
function RouteEdge({ id, data, style, markerEnd }: EdgeProps) {
  const path = (data as { path?: string } | undefined)?.path ?? '';
  return (
    <>
      <path
        d={path}
        fill="none"
        stroke="var(--background)"
        strokeWidth={5}
        strokeOpacity={1}
        style={{ pointerEvents: 'none' }}
      />
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
    </>
  );
}
const edgeTypes = { route: RouteEdge };

// A real, simple minimap: draw each module as a state-coloured rect, skip the
// background panels. MiniMapNodeProps carries the RESOLVED per-node colour in
// `color` (from the nodeColor prop) — it does NOT carry `type`/`data`, so the old
// `node.type !== 'moduleCard'` guard was always true and returned null for EVERY
// node, which is why the minimap rendered as a blank box. Skip the transparent
// panels/extent by colour instead.
function MiniMapNode(props: MiniMapNodeProps) {
  const fill = props.color;
  if (!fill || fill === 'transparent') return null;
  return <rect x={props.x} y={props.y} width={props.width} height={props.height} rx={3} fill={fill} />;
}

interface PhasePanelData extends Record<string, unknown> {
  label: string;
  lessonCount: number;
  minutes: number;
  width: number;
  height: number;
}
type PhasePanelNode = Node<PhasePanelData, 'phasePanel'>;

function PhasePanel({ data }: NodeProps<PhasePanelNode>) {
  return (
    <div
      aria-hidden="true"
      className="rounded-xl border border-dashed border-border/70 bg-muted/20 pointer-events-none"
      style={{ width: data.width, height: data.height }}
    >
      <div className="px-3 pt-2">
        <span className="text-xs font-bold uppercase tracking-wide text-foreground/80">{data.label}</span>
        <span className="ml-2 text-xs text-muted-foreground">
          {data.lessonCount} lessons · {formatDuration(data.minutes)}
        </span>
      </div>
    </div>
  );
}

const nodeTypes = { moduleCard: GraphModuleCard, phasePanel: PhasePanel, extent: () => null };

function GraphView({ trackId }: { trackId: string }) {
  // React Flow needs stable node/edge object identity across unrelated re-renders.
  // The upstream memos (graph, stateOf, related, baseNodes, posOf) are preservable
  // by the React Compiler; the focus-dependent `nodes`/`edges` rebuilds below are
  // plain derivations the compiler auto-memoizes on their reactive inputs. Keeping
  // them as manual useMemo made the compiler bail (preserve-manual-memoization), so
  // we let it own that memoization instead of fighting it. GraphModuleCard's memo
  // comparator remains the guard that stops unchanged cards re-rendering their DOM.
  const navigate = useNavigate();
  const completedLessons = useProgressStore((s) => s.completedLessons);
  const track = tracks.find((t) => t.id === trackId)!;
  const graph = useMemo(() => buildPhaseGraph(track), [track]);
  const flowRef = useRef<ReactFlowInstance | null>(null);
  // Focus + neighbour highlighting: hovering/focusing a card highlights its full
  // upstream prerequisite chain and downstream dependents, and dims everything
  // else. This is the review's primary fix for long-range edge clutter — the wires
  // stay subtle by default and only the relevant path lights up on demand.
  const [focusId, setFocusId] = useState<string | null>(null);

  const stateOf = useMemo(() => {
    const m = new Map<string, ModuleState>();
    for (const n of graph.nodes) m.set(n.id, moduleProgress(n.lessonIds, completedLessons).state);
    return m;
  }, [graph, completedLessons]);

  const currentId = useMemo(() => {
    return (
      graph.nodes.find((n) => stateOf.get(n.id) === 'in-progress')?.id ??
      graph.nodes.find((n) => stateOf.get(n.id) === 'not-started')?.id ??
      graph.nodes[0]?.id
    );
  }, [graph, stateOf]);

  const titleOf = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n.title])), [graph]);
  const phaseOfNode = useMemo(() => {
    const idx = new Map(graph.groups.map((g) => [g.id, g.index]));
    return new Map(graph.nodes.map((n) => [n.id, idx.get(n.parentId) ?? 0]));
  }, [graph]);

  // Adjacency + transitive closure for focus highlighting (both directions).
  const adjacency = useMemo(() => {
    const up = new Map<string, string[]>();
    const down = new Map<string, string[]>();
    for (const e of graph.edges) {
      down.set(e.from, [...(down.get(e.from) ?? []), e.to]);
      up.set(e.to, [...(up.get(e.to) ?? []), e.from]);
    }
    return { up, down };
  }, [graph]);
  const related = useMemo(() => {
    if (!focusId) return null;
    const set = new Set<string>([focusId]);
    for (const adj of [adjacency.up, adjacency.down]) {
      const stack = [...(adj.get(focusId) ?? [])];
      while (stack.length) {
        const x = stack.pop()!;
        if (set.has(x)) continue;
        set.add(x);
        stack.push(...(adj.get(x) ?? []));
      }
    }
    return set;
  }, [focusId, adjacency]);

  // Partition edges: same-phase or adjacent-phase edges stay drawn (short, local);
  // edges that skip >=1 phase become port badges on the cards instead of long
  // horizontal beams that blur into parallel bus channels.
  const { drawnEdges, longIncoming, longOutgoing } = useMemo(() => {
    const drawn: typeof graph.edges = [];
    const inc = new Map<string, string[]>();
    const out = new Map<string, string[]>();
    for (const e of graph.edges) {
      const d = Math.abs((phaseOfNode.get(e.from) ?? 0) - (phaseOfNode.get(e.to) ?? 0));
      if (d >= 2) {
        inc.set(e.to, [...(inc.get(e.to) ?? []), e.from]);
        out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
      } else {
        drawn.push(e);
      }
    }
    return { drawnEdges: drawn, longIncoming: inc, longOutgoing: out };
  }, [graph, phaseOfNode]);

  // Debounced hover intent: moving the pointer across cards no longer flips the
  // highlight on every mouseenter/leave (the "constant refreshing" annoyance).
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onHover = useCallback((id: string) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setFocusId(id), 60);
  }, []);
  const onLeave = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setFocusId(null), 120);
  }, []);
  const onJump = useCallback((id: string) => {
    const t = graph.nodes.find((x) => x.id === id);
    if (t && flowRef.current) {
      flowRef.current.setCenter(t.position.x + PHASE_CARD_WIDTH / 2, t.position.y + PHASE_CARD_HEIGHT / 2, { zoom: 0.8, duration: 300 });
    }
    setFocusId(id);
  }, [graph]);
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  // Stable base nodes: everything EXCEPT the focus-dependent `dimmed` flag. This
  // memo does not depend on `related`, so hovering never rebuilds it. Explicit
  // width/height give the minimap real bounds without waiting on measurement.
  const baseNodes = useMemo<Node[]>(() => {
    const panels: PhasePanelNode[] = graph.groups.map((g) => ({
      id: g.id,
      type: 'phasePanel' as const,
      position: g.position,
      width: g.width,
      height: g.height,
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: -1,
      style: { width: g.width, height: g.height, padding: 0, border: 'none', background: 'transparent', boxShadow: 'none' },
      data: { label: g.label, lessonCount: g.lessonCount, minutes: g.minutes, width: g.width, height: g.height },
    }));
    const cards: ModuleNode[] = graph.nodes.map((n) => {
      const p = moduleProgress(n.lessonIds, completedLessons);
      return {
        id: n.id,
        type: 'moduleCard' as const,
        position: n.position,
        width: PHASE_CARD_WIDTH,
        height: PHASE_CARD_HEIGHT,
        draggable: false,
        selectable: true,
        focusable: false,
        zIndex: 1,
        style: { width: PHASE_CARD_WIDTH, height: PHASE_CARD_HEIGHT, padding: 0, border: 'none', background: 'transparent', boxShadow: 'none' },
        data: {
          title: n.title,
          lessonCount: n.lessonCount,
          minutes: n.minutes,
          completed: p.completed,
          percent: p.percent,
          state: p.state,
          isCurrent: n.id === currentId,
          onOpen: () => navigate(`/lesson/${nextLessonInModule(n, completedLessons)}`),
          dimmed: false,
          fromLong: (longIncoming.get(n.id) ?? []).map((id) => ({ id, title: titleOf.get(id) ?? id })),
          toLong: (longOutgoing.get(n.id) ?? []).map((id) => ({ id, title: titleOf.get(id) ?? id })),
          onHover: () => onHover(n.id),
          onLeave,
          onJump,
        },
      };
    });
    return [...panels, ...cards, {
      // Invisible extent node: cross-phase trunks run BELOW the tallest panel
      // (PHASE_BOTTOM_CLEAR + trunkStep, max PHASE_TRUNK_MAX). fitView bounds are
      // computed from nodes, so without this the bottom bus would clip. Renders
      // null; minimap skips it.
      id: '__extent__',
      type: 'extent' as const,
      position: { x: 0, y: graph.height + PHASE_BOTTOM_CLEAR + PHASE_TRUNK_MAX },
      width: graph.width,
      height: 1,
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: -2,
      style: { width: graph.width, height: 1, opacity: 0, pointerEvents: 'none' as const },
      data: {},
    }];
  }, [graph, completedLessons, currentId, navigate, longIncoming, longOutgoing, titleOf, onHover, onLeave, onJump]);

  // Pure derivation — no ref mutation during render (the old nodeCache wrote a
  // ref inside useMemo, which is concurrent-unsafe: a discarded render left the
  // cache reflecting work that never committed). The React Compiler auto-memoizes
  // this on [baseNodes, related]; GraphModuleCard's comparator prevents unchanged
  // cards from re-rendering their DOM.
  const nodes: Node[] = baseNodes.map((n) => {
    if (n.type !== 'moduleCard') return n;
    const dimmed = related ? !related.has(n.id) : false;
    return { ...n, data: { ...n.data, dimmed } };
  });

  const posOf = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  // One lane per edge inside its vertical channel. Without this, every edge in a
  // gutter resolved to the same x and independent prerequisites fused into a
  // single trunk (green painted over grey, read as one branching wire).
  const laneOf = useMemo(
    () => assignEdgeLanes(drawnEdges, graph.nodes, graph.groups),
    [drawnEdges, graph]
  );
  const edges: Edge[] = drawnEdges.map((e, i) => {
    const done = stateOf.get(e.from) === 'complete' && stateOf.get(e.to) === 'complete';
    const onPath = related ? related.has(e.from) && related.has(e.to) : false;
    const stroke = done ? '#16a34a' : '#475569';
    // Resting wires are deliberately faint: the canvas is for scanning cards, and
    // the dependency path lights up on hover/focus. At 0.65 every wire competed
    // with the cards; 0.3 keeps the structure legible without the spaghetti feel.
    const opacity = related ? (onPath ? 1 : 0.06) : done ? 0.42 : 0.3;
    const s = posOf.get(e.from);
    const t = posOf.get(e.to);
    // Obstacle-free channel routing (computeEdgeRoute): every segment runs in a
    // row gap, sub-column gutter or inter-panel lane — never through a card.
    const path =
      s && t
        ? orthPath(
            computeEdgeRoute(s, t, graph.groups, graph.height, i, laneOf.get(`${e.from}->${e.to}`) ?? 0),
            6
          )
        : '';
    return {
      id: `e-${e.from}-${e.to}`,
      source: e.from,
      target: e.to,
      type: 'route',
      data: { path },
      // zIndex 0 keeps edges BELOW the cards (zIndex 1); with the cards' opaque
      // base layer, a wire can never obscure text even at a crossing.
      zIndex: 0,
      style: { stroke, strokeWidth: onPath ? 2.5 : 1.5, opacity },
      markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
    } as Edge;
  })
    // Paint order within the edge layer follows array order (all edges share
    // zIndex 0, below the cards). Faint first, bright last, so a highlighted
    // path's casing cuts the resting wires and never the reverse.
    .sort((a, b) => Number(a.style?.opacity ?? 1) - Number(b.style?.opacity ?? 1));

  const centerOn = (id: string | undefined, zoom = 0.8) => {
    const n = graph.nodes.find((x) => x.id === id);
    if (n && flowRef.current) {
      flowRef.current.setCenter(n.position.x + PHASE_CARD_WIDTH / 2, n.position.y + PHASE_CARD_HEIGHT / 2, { zoom, duration: 300 });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => centerOn(currentId)}>
          <Crosshair className="size-3.5 mr-1" aria-hidden="true" /> You are here
        </Button>
        <Button variant="outline" size="sm" onClick={() => flowRef.current?.fitView({ padding: 0.15, duration: 300 })}>
          <Maximize2 className="size-3.5 mr-1" aria-hidden="true" /> Fit whole track
        </Button>
        <div className="flex flex-wrap items-center gap-1.5 ml-auto" role="group" aria-label="Jump to phase">
          {graph.groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => centerOn(graph.nodes.find((n) => n.parentId === g.id)?.id, 0.7)}
              className="text-[0.7rem] font-medium rounded-full border border-border px-2.5 py-1 text-foreground/80 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <p className="sr-only">
        Interactive graph of the track. Each module is a button; activate it to open its next lesson.
        Use the phase buttons above to jump, or the zoom controls. Nothing is locked.
      </p>

      <div className="relative rounded-lg border border-border overflow-hidden bg-background h-[calc(100dvh-16rem)] min-h-[420px]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(inst) => {
            flowRef.current = inst;
            // Open focused on the learner's current module at a readable zoom,
            // not fit-to-the-whole-chain (which is unreadable at ~0.18).
            const n = graph.nodes.find((x) => x.id === currentId);
            if (n) inst.setCenter(n.position.x + PHASE_CARD_WIDTH / 2, n.position.y + PHASE_CARD_HEIGHT / 2, { zoom: 0.8 });
          }}
          minZoom={0.3}
          maxZoom={1.6}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesReconnectable={false}
          elementsSelectable={true}
          disableKeyboardA11y={true}
          deleteKeyCode={null}
          edgesFocusable={false}
          zoomOnScroll={true}
          zoomOnDoubleClick={true}
          preventScrolling={true}
          panOnDrag={true}
          zoomOnPinch={true}
          attributionPosition="bottom-right"
        >
          <Background color="var(--border)" gap={20} />
          <Controls
            className="!bg-card !border-border [&_button]:!bg-card [&_button]:!border-border [&_button]:!text-foreground [&_button]:hover:!bg-muted"
            showInteractive={false}
          />
          <MiniMap
            className="!bg-card !border-border hidden md:block"
            ariaLabel="Track overview minimap"
            nodeComponent={MiniMapNode}
            nodeColor={(n) => (n.type === 'moduleCard' ? EDGE_COLOR[(n.data as ModuleNodeData).state] : 'transparent')}
            pannable
            zoomable
          />
        </ReactFlow>
        {/* Right-edge fade: signals that the canvas continues (the clipped Projects
            card) instead of reading as a broken layout. Pointer-events-none so it
            never blocks panning; the "Fit whole track" button above fits it all. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-background to-transparent"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Scroll to zoom, drag to pan. Hover a module to highlight its prerequisites and dependents;
        the ↤/↦ badges jump across phases. Click a module to open its next lesson — nothing is
        locked; prerequisites are recommendations.
      </p>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export function TrackMap() {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const completedLessons = useProgressStore((s) => s.completedLessons);
  const track = tracks.find((t) => t.id === trackId);
  // View choice persists (localStorage) and is deep-linkable (?view=graph), so a
  // returning learner keeps their view and a shared link opens the right one.
  const [view, setViewState] = useState<'journey' | 'graph'>(() => {
    if (typeof window === 'undefined') return 'journey';
    const param = new URLSearchParams(window.location.search).get('view');
    if (param === 'graph' || param === 'journey') return param;
    try {
      const saved = localStorage.getItem('trackmap-view');
      if (saved === 'graph' || saved === 'journey') return saved;
    } catch {
      /* localStorage unavailable */
    }
    return 'journey';
  });
  const setView = (v: 'journey' | 'graph') => {
    setViewState(v);
    try {
      localStorage.setItem('trackmap-view', v);
    } catch {
      /* ignore */
    }
    const url = new URL(window.location.href);
    url.searchParams.set('view', v);
    window.history.replaceState(null, '', url.toString());
  };

  usePageMeta({
    title: track ? `${track.title} — Roadmap · Interactive Roadmaps` : 'Roadmap · Interactive Roadmaps',
    description:
      track?.description ?? 'The whole track as a readable roadmap: phases, modules, prerequisites and your progress.',
  });

  const phases = useMemo(() => (track ? buildTrackPhases(track) : []), [track]);

  // Cross-track "start here" on-ramp, derived from the lesson DAG (no hand-authored
  // pointers). A System Design visitor who skips Backend is told the most-reused
  // foundations; a Backend-only track returns none and the banner stays hidden.
  const foundations = useMemo(
    () => (track ? getTrackFoundations(track, tracks, completedLessons, 6) : null),
    [track, completedLessons]
  );

  // Rebuild the lesson-title index for the Journey lesson lists. Used to be a
  // module-level `let` reassigned inside a side-effect useMemo, which made it
  // shared mutable state across instances and invisible to the render model.
  const lessonTitles = useMemo(() => {
    const map = new Map<string, string>();
    if (track) for (const m of track.modules) for (const l of m.lessons) map.set(l.id, l.title);
    return map;
  }, [track]);

  const currentModuleId = useMemo(() => {
    for (const ph of phases) {
      for (const m of ph.modules) {
        if (moduleProgress(m.lessonIds, completedLessons).state === 'in-progress') return m.id;
      }
    }
    for (const ph of phases) {
      for (const m of ph.modules) {
        if (moduleProgress(m.lessonIds, completedLessons).state === 'not-started') return m.id;
      }
    }
    return phases[0]?.modules[0]?.id;
  }, [phases, completedLessons]);

  const currentModule = useMemo(() => {
    for (const ph of phases) for (const m of ph.modules) if (m.id === currentModuleId) return m;
    return phases[0]?.modules[0];
  }, [phases, currentModuleId]);

  if (!track) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <p className="text-muted-foreground">No track named “{trackId}” exists.</p>
        <Button onClick={() => navigate('/')}>
          <ArrowLeft className="size-4 mr-1" aria-hidden="true" /> All tracks
        </Button>
      </div>
    );
  }

  const totalLessons = phases.reduce((s, p) => s + p.lessonCount, 0);
  const totalMinutes = phases.reduce((s, p) => s + p.minutes, 0);
  const doneLessons = phases.reduce(
    (s, p) => s + p.modules.reduce((x, m) => x + moduleProgress(m.lessonIds, completedLessons).completed, 0),
    0
  );

  return (
    <div className="space-y-4" data-testid="track-map">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate(`/track/${track.id}`)} className="-ml-2 text-muted-foreground">
          <ArrowLeft className="size-4 mr-1" aria-hidden="true" />
          {track.title}
        </Button>
        <h1 className="text-lg font-bold text-foreground tracking-tight">Roadmap</h1>
        <span className="text-xs text-muted-foreground">
          {doneLessons}/{totalLessons} lessons · {formatDuration(totalMinutes)} · {phases.reduce((s, p) => s + p.modules.length, 0)} modules
        </span>
        <div className="ml-auto flex items-center gap-3">
          <div role="group" aria-label="Roadmap view" className="inline-flex rounded-lg border border-border overflow-hidden">
            <button
              type="button"
              aria-pressed={view === 'journey'}
              onClick={() => setView('journey')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                view === 'journey' ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground/80 hover:bg-muted'
              )}
            >
              <List className="size-3.5" aria-hidden="true" /> Journey
            </button>
            <button
              type="button"
              aria-pressed={view === 'graph'}
              onClick={() => setView('graph')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                view === 'graph' ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground/80 hover:bg-muted'
              )}
            >
              <MapIcon className="size-3.5" aria-hidden="true" /> Graph
            </button>
          </div>
          <Link to={`/track/${track.id}`} className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80">
            <List className="size-3.5" aria-hidden="true" /> List view
          </Link>
        </div>
      </div>

      <ul className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground list-none p-0 m-0">
        <li className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-green-600" aria-hidden="true" /> complete</li>
        <li className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-primary" aria-hidden="true" /> in progress</li>
        <li className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-muted-foreground/60" aria-hidden="true" /> not started</li>
      </ul>

      {foundations && foundations.remaining > 0 && (
        <div className="rounded-lg border border-border bg-muted/30 px-4 py-3 space-y-2">
          <div className="flex items-start gap-2">
            <BookOpen className="size-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-foreground">
                {track.title} builds on {foundations.groups.map((g) => g.trackTitle).join(' & ')}.
              </p>
              <p className="text-xs text-muted-foreground">
                New here? Start with the lessons this track leans on most — or jump straight in.
                Nothing is locked, and each idea is summarized inline.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {foundations.top.map((f) => (
              <Link
                key={f.id}
                to={`/lesson/${f.id}`}
                title={`${f.title} — used by ${f.dependents} lesson${f.dependents > 1 ? 's' : ''} in this track`}
                className="inline-flex items-center gap-1.5 text-xs bg-card border border-border rounded-full px-3 py-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {f.completed ? (
                  <CheckCircle2 className="size-3 text-green-600 dark:text-green-400" aria-hidden="true" />
                ) : (
                  <CirclePlay className="size-3 text-primary" aria-hidden="true" />
                )}
                {f.title}
                <span className="text-[0.6rem] text-muted-foreground border-l border-border pl-1.5">
                  {f.trackTitle}
                </span>
              </Link>
            ))}
          </div>
          {foundations.total > foundations.top.length && (
            <details className="group">
              <summary className="cursor-pointer select-none text-xs font-medium text-primary hover:text-primary/80 list-none inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">
                <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
                Show all {foundations.total} foundations ({foundations.total - foundations.remaining} done)
              </summary>
              <div className="mt-2 space-y-2">
                {foundations.groups.map((g) => (
                  <div key={g.trackId} className="space-y-1">
                    <p className="text-xs font-medium text-foreground">
                      {g.trackTitle} · {g.completed}/{g.foundations.length} done
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {g.foundations.map((f) => (
                        <Link
                          key={f.id}
                          to={`/lesson/${f.id}`}
                          className="inline-flex items-center gap-1.5 text-xs bg-card border border-border rounded-full px-2.5 py-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {f.completed ? (
                            <CheckCircle2 className="size-3 text-green-600 dark:text-green-400" aria-hidden="true" />
                          ) : (
                            <Circle className="size-3 text-muted-foreground" aria-hidden="true" />
                          )}
                          {f.title}
                        </Link>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
          <div className="flex flex-wrap gap-3 pt-0.5">
            {foundations.groups.map((g) => (
              <Link
                key={g.trackId}
                to={`/track/${g.trackId}/map`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
              >
                Open the {g.trackTitle} roadmap
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {currentModule && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-primary">Continue where you left off</p>
            <p className="text-sm font-semibold text-foreground truncate">{currentModule.title}</p>
          </div>
          <Button onClick={() => navigate(`/lesson/${nextLessonInModule(currentModule, completedLessons)}`)}>
            {moduleProgress(currentModule.lessonIds, completedLessons).state === 'not-started' ? 'Start' : 'Continue'}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      )}

      {view === 'journey' ? (
        <div className="space-y-8">
          {phases.map((phase) => {
            const phaseDone = phase.modules.reduce((s, m) => s + moduleProgress(m.lessonIds, completedLessons).completed, 0);
            const headingId = `phase-heading-${phase.id}`;
            return (
              <section key={phase.id} aria-labelledby={headingId} className="space-y-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-2">
                  <h2 id={headingId} className="text-base font-bold text-foreground">
                    <span className="text-muted-foreground font-medium mr-2">Phase {phase.index + 1}</span>
                    {phase.label}
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {phaseDone}/{phase.lessonCount} lessons · {formatDuration(phase.minutes)} · {phase.modules.length} modules
                  </span>
                </div>
                <ProgressBar
                  percent={phase.lessonCount > 0 ? Math.round((phaseDone / phase.lessonCount) * 100) : 0}
                  state={phase.lessonCount > 0 && phaseDone === phase.lessonCount ? 'complete' : phaseDone > 0 ? 'in-progress' : 'not-started'}
                  label={`${phase.label} progress`}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {phase.modules.map((mod) => (
                    <JourneyModuleCard
                      key={mod.id}
                      mod={mod}
                      completedLessons={completedLessons}
                      isCurrent={mod.id === currentModuleId}
                      titles={lessonTitles}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <GraphView trackId={track.id} />
      )}
    </div>
  );
}