/**
 * Context Diagram Widget (W1.4) — read-only, interactive AI-generated diagrams.
 *
 * Renders a validated W1.2 `Diagram` with React Flow:
 *   - Desktop (≥768px): auto-laid-out graph with zoom controls + panning.
 *     Nodes are NOT draggable (read-only); clicking a node with a description
 *     opens a detail popover (closes on outside click / Escape / ✕).
 *   - Mobile (<768px): vertical stack of cards with flow arrows — far more
 *     usable on touch screens. Tapping a card opens a bottom sheet.
 *
 * Extras:
 *   - Distinct visual style + Lucide icon per node type (6 types).
 *   - Staggered fade-in for nodes; edges reveal after the nodes.
 *   - "Explain This Diagram" button (only when `onExplainThisDiagram` is given).
 *   - Error boundary: malformed data degrades to a friendly fallback instead
 *     of crashing the lesson.
 *   - Full dark-mode support via Tailwind `dark:` classes + theme CSS vars.
 *
 * Two deliberate departures from the original W1.4 brief:
 *   - The node detail opens as a fixed panel (bottom-right on desktop, bottom
 *     sheet on mobile) instead of a tooltip anchored to the clicked node.
 *     Anchoring would have to recompute through React Flow's fitView transform
 *     on every pan/zoom; the fixed panel is stable and never occludes a node.
 *   - The breakpoint query stays `(max-width: 768px)`, so a viewport of exactly
 *     768px gets the mobile cards rather than the desktop ≥768px graph. Three
 *     test mocks match on that literal string, and the integration suite's
 *     mobile block matches `includes('max-width: 768px')` — tightening it to
 *     767px would quietly make those mobile assertions render the desktop path.
 */

import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  BaseEdge,
  EdgeLabelRenderer,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDownToLine,
  Settings,
  HelpCircle,
  ArrowUpFromLine,
  CirclePlay,
  Flag,
  Database,
  Cloud,
  MessageCircle,
  X,
  ChevronDown,
  ArrowRight,
  AlertTriangle,
  Server,
  Layers,
  Globe,
  Box,
  FileText,
  HardDrive,
  Shield,
  Zap,
  GitBranch,
  Workflow,
  Cpu,
  Network,
  Lock,
  Key,
  Search,
  Send,
  Users,
  Bot,
  Terminal,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Diagram, DiagramNode, DiagramNodeType } from '@/engine/generatorSchema';
import {
  calculateDiagramLayout,
  decisionSourceHandle,
  nodeVisualWidth,
  annotationRailIds,
} from '@/lib/diagramLayout';

// ─── Props ───────────────────────────────────────────────────────────────────

export interface ContextDiagramProps {
  /** Validated diagram data (see DiagramSchema in engine/generatorSchema.ts). */
  diagram: Diagram;
  /** Optional callback for the "Explain This Diagram" button (AI tutor hook). */
  onExplainThisDiagram?: (diagram: Diagram) => void;
}

// ─── Responsive hook ─────────────────────────────────────────────────────────

function useMediaQuery(query: string): boolean {
  // Lazy init avoids a desktop-graph flash on mobile first paint.
  const [matches, setMatches] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(query).matches
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    // No synchronous setMatches here: the lazy useState initializer above already
    // read the current value at first render, and re-setting it in the effect body
    // only causes a second render for the same answer (react-hooks/set-state-in-effect).
    const listener = () => setMatches(media.matches);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [query]);

  return matches;
}

// ─── Node type → visual style mapping ────────────────────────────────────────

type CustomNodeData = {
  label: string;
  description?: string;
  /** Authored hex colour override (W1.2 schema). */
  color?: string;
  /** Authored Lucide icon name; falls back to the node type's icon. */
  icon?: string;
  /** Stagger index for the fade-in animation (100ms steps). */
  index: number;
  onClick: () => void;
};

type CustomNode = Node<CustomNodeData, DiagramNodeType>;

const nodeStyles: Record<DiagramNodeType, string> = {
  input:
    'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-700 text-blue-900 dark:text-blue-100',
  process:
    'bg-gray-50 dark:bg-gray-800/60 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100',
  decision:
    'bg-yellow-50 dark:bg-yellow-950/40 border-yellow-500 dark:border-yellow-600 text-yellow-900 dark:text-yellow-100',
  output:
    'bg-green-50 dark:bg-green-950/40 border-green-500 dark:border-green-600 text-green-900 dark:text-green-100',
  storage:
    'bg-purple-50 dark:bg-purple-950/40 border-purple-500 dark:border-purple-600 text-purple-900 dark:text-purple-100',
  service:
    'bg-teal-50 dark:bg-teal-950/40 border-teal-500 dark:border-teal-600 text-teal-900 dark:text-teal-100',
};

/**
 * Layer styles for the clip-path shaped nodes (decision diamond, service
 * hexagon). The shape is painted by three stacked clipped layers — border
 * colour, opaque canvas colour, translucent fill — so the 2px "border" follows
 * the slanted edges. Handles live OUTSIDE the clipped layers (clipping is
 * paint-only, but a handle inside would be half cut off), and the wrapper is
 * NOT rotated: a CSS rotate-45 square drags its Top/Bottom handles onto the
 * slanted edge midpoints, which is exactly where edges used to connect.
 * Colours mirror nodeStyles above; keep both in step.
 */
const shapedNodeLayers: Record<
  'decision' | 'service',
  { edge: string; fill: string; text: string; clip: string; box: string; labelMax: string }
> = {
  decision: {
    edge: 'bg-yellow-500 dark:bg-yellow-600',
    fill: 'bg-yellow-50 dark:bg-yellow-950/40',
    text: 'text-yellow-900 dark:text-yellow-100',
    clip: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)',
    box: 'w-32 h-32', // 128×128 — DECISION_SIZE in diagramLayout.ts
    labelMax: 'max-w-[84px]',
  },
  service: {
    edge: 'bg-teal-500 dark:bg-teal-600',
    fill: 'bg-teal-50 dark:bg-teal-950/40',
    text: 'text-teal-900 dark:text-teal-100',
    clip: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)',
    box: 'w-40 h-20', // 160×80 — SERVICE_WIDTH/HEIGHT in diagramLayout.ts
    labelMax: 'max-w-[112px]',
  },
};

/**
 * Handles are invisible anchors. This is a read-only teaching diagram: the
 * learner never draws connections, and a visible dot on the start node's top
 * or the end node's bottom suggests a connection that does not exist. The
 * element stays in the DOM (edges still anchor to it); only the paint goes.
 */
const HANDLE_CLASS = '!size-2 !opacity-0';

/**
 * Read-only handle contract. `isConnectable={false}` alone is NOT enough in
 * React Flow v12: `isConnectableStart`/`isConnectableEnd` are independent
 * props that default to true (see @xyflow/system HandleProps), so handles
 * still advertise connection affordances (`connectablestart`/`connectableend`
 * classes) even when `connectable` is gone. All three must be off for a
 * teaching diagram where the learner never draws connections.
 */
const READ_ONLY_HANDLE = {
  isConnectable: false,
  isConnectableStart: false,
  isConnectableEnd: false,
} as const;

/**
 * Short type badges for the mobile card stack. Words are deliberately NOT the
 * same as common node labels ("Start"/"End") so a badge never duplicates a
 * label in the accessibility tree / text queries. Shape + word carry meaning
 * without relying on colour alone.
 */
const nodeTypeBadge: Record<DiagramNodeType, string> = {
  input: 'Begin',
  process: 'Step',
  decision: 'Choice',
  output: 'Finish',
  storage: 'Store',
  service: 'Service',
};

const nodeIcons: Record<DiagramNodeType, React.ComponentType<{ className?: string }>> = {
  input: CirclePlay,
  process: Settings,
  decision: HelpCircle,
  output: Flag,
  storage: Database,
  service: Cloud,
};

/** Stable icon identifiers — also exposed as data-icon for tests. */
const nodeIconNames: Record<DiagramNodeType, string> = {
  input: 'circle-play',
  process: 'settings',
  decision: 'help-circle',
  output: 'flag',
  storage: 'database',
  service: 'cloud',
};

/**
 * Curated registry for node-authored `icon` names.
 *
 * Deliberately a fixed list rather than lucide-react's full set: the package
 * tree-shakes per named export, so accepting arbitrary names would mean bundling
 * every icon to serve one optional field. An unknown name falls back to the node
 * type's icon, so a hallucinated value degrades appearance only — never a crash.
 */
const iconRegistry: Record<string, React.ComponentType<{ className?: string }>> = {
  'arrow-down-to-line': ArrowDownToLine,
  settings: Settings,
  'help-circle': HelpCircle,
  'arrow-up-from-line': ArrowUpFromLine,
  'circle-play': CirclePlay,
  flag: Flag,
  database: Database,
  cloud: Cloud,
  server: Server,
  layers: Layers,
  globe: Globe,
  box: Box,
  'file-text': FileText,
  'hard-drive': HardDrive,
  shield: Shield,
  zap: Zap,
  'git-branch': GitBranch,
  workflow: Workflow,
  cpu: Cpu,
  network: Network,
  lock: Lock,
  key: Key,
  search: Search,
  send: Send,
  users: Users,
  bot: Bot,
  terminal: Terminal,
};

/** DiagramNodeSchema allows kebab-case or PascalCase; registry keys are kebab-case. */
function normalizeIconName(name: string): string {
  return name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
}

/** Resolves an authored icon, falling back to the node type's default. */
function resolveIcon(
  nodeType: DiagramNodeType,
  iconName?: string
): { Icon: React.ComponentType<{ className?: string }>; name: string } {
  const key = iconName ? normalizeIconName(iconName) : '';
  const custom = key ? iconRegistry[key] : undefined;
  if (custom) return { Icon: custom, name: key };
  return {
    Icon: nodeIcons[nodeType] ?? Settings,
    name: nodeIconNames[nodeType] ?? 'settings',
  };
}

/**
 * Hex override for authored colours. The fill uses color-mix so a strong hex
 * tints the node instead of replacing it and destroying label contrast.
 */
function colorOverrides(color?: string): React.CSSProperties {
  if (!color) return {};
  return {
    borderColor: color,
    backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`,
  };
}

function DiagramNodeComponent({ data, type }: NodeProps<CustomNode>) {
  const nodeType = (type ?? 'process') as DiagramNodeType;
  const { Icon, name: iconName } = resolveIcon(nodeType, data.icon);
  const style = nodeStyles[nodeType] ?? nodeStyles.process;

  const isDecision = nodeType === 'decision';
  const isService = nodeType === 'service';

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      data.onClick();
    }
  };

  // ── Shaped nodes: clip-path layers inside an UNROTATED wrapper ──
  // Handles sit on the wrapper (outside the clip), exactly on the shape's
  // vertices: top vertex = target, bottom/left/right vertices = sources.
  // Branch edges pick left/right/bottom via decisionSourceHandle so a decision
  // reads like a classic flowchart diamond instead of leaking arrows through
  // its slanted sides.
  if (isDecision || isService) {
    const shape = shapedNodeLayers[isDecision ? 'decision' : 'service'];
    return (
      <div
        data-node-type={nodeType}
        data-icon={iconName}
        data-color={data.color}
        role="button"
        tabIndex={0}
        aria-label={data.label}
        aria-haspopup={data.description ? 'dialog' : undefined}
        className={cn(
          'relative cursor-pointer transition-[filter] duration-150 hover:drop-shadow-lg',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          shape.box
        )}
        // borderColor is published for the authored-colour contract (tests read
        // it); the visible border is the clipped edge layer below.
        style={data.color ? { borderColor: data.color } : undefined}
        onClick={data.onClick}
        onKeyDown={handleKeyDown}
      >
        <div
          aria-hidden
          className={cn('absolute inset-0', shape.edge)}
          style={{
            clipPath: shape.clip,
            ...(data.color ? { backgroundColor: data.color } : {}),
          }}
        />
        <div
          aria-hidden
          className="absolute inset-[3px] bg-background"
          style={{ clipPath: shape.clip }}
        />
        <div
          aria-hidden
          className={cn('absolute inset-[3px]', shape.fill)}
          style={{
            clipPath: shape.clip,
            ...(data.color
              ? { backgroundColor: `color-mix(in srgb, ${data.color} 14%, transparent)` }
              : {}),
          }}
        />

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: data.index * 0.1, duration: 0.4 }}
          className={cn(
            'absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-2',
            shape.text
          )}
        >
          <Icon className="size-4 shrink-0" />
          <span className={cn('text-xs font-medium text-center leading-tight', shape.labelMax)}>
            {data.label}
          </span>
        </motion.div>

        <Handle type="target" position={Position.Top} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
        {/* Side ports (tl/tr) exist only where the side vertex is FREE. React Flow
            puts Position.Left/Right at the vertical midpoint, which on a diamond
            IS the left/right vertex — already spent on the branch sources below.
            Adding tl/tr there stacked duplicate anchors on one point instead of
            creating a port. The hexagon has no side sources, so its side vertices
            are available and the annotation rail can enter from the left. */}
        {isService && (
          <>
            <Handle id="tl" type="target" position={Position.Left} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
            <Handle id="tr" type="target" position={Position.Right} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
          </>
        )}
        {isDecision ? (
          <>
            <Handle id="b" type="source" position={Position.Bottom} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
            <Handle id="l" type="source" position={Position.Left} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
            <Handle id="r" type="source" position={Position.Right} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
          </>
        ) : (
          <Handle type="source" position={Position.Bottom} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
        )}
        {isService && (
          <Handle id="sr" type="source" position={Position.Right} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
        )}
      </div>
    );
  }

  // ── Rectangular nodes: FIXED width so every center sits on the layout's
  // axis. Content-driven min-widths used to offset centers by ~12px, and
  // smoothstep corners overshoot on offsets that small (visible zig-zug).
  // No hover:scale — scaling moves the visual box without React Flow
  // remeasuring, so edges detach from the node while hovered.
  // Terminals (input/output) render as stadium pills — the classic flowchart
  // start/end shape — so they read as endpoints at a glance instead of being
  // another process box distinguished only by colour. Shape carries meaning
  // even without colour vision. Width stays fixed at 190px (layout contract).
  const isTerminal = nodeType === 'input' || nodeType === 'output';
  return (
    <div
      data-node-type={nodeType}
      data-icon={iconName}
      data-color={data.color}
      role="button"
      tabIndex={0}
      aria-label={data.label}
      aria-haspopup={data.description ? 'dialog' : undefined}
      className={cn(
        'border-2 shadow-md cursor-pointer transition-shadow hover:shadow-lg flex items-center justify-center text-sm font-medium px-4 py-3 w-[190px]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isTerminal ? 'rounded-full' : 'rounded-lg',
        style
      )}
      style={colorOverrides(data.color)}
      onClick={data.onClick}
      onKeyDown={handleKeyDown}
    >
      <Handle type="target" position={Position.Top} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
      <Handle id="tl" type="target" position={Position.Left} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
      <Handle id="tr" type="target" position={Position.Right} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: data.index * 0.1, duration: 0.4 }}
        className="flex items-center gap-2"
      >
        <Icon className="size-4 shrink-0" />
        <span className="text-center leading-snug">{data.label}</span>
      </motion.div>

      <Handle type="source" position={Position.Bottom} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
      <Handle id="sr" type="source" position={Position.Right} {...READ_ONLY_HANDLE} className={HANDLE_CLASS} />
    </div>
  );
}

const nodeTypes = {
  input: DiagramNodeComponent,
  process: DiagramNodeComponent,
  decision: DiagramNodeComponent,
  output: DiagramNodeComponent,
  storage: DiagramNodeComponent,
  service: DiagramNodeComponent,
};

// ─── Annotation-rail edge ────────────────────────────────────────────────────

/**
 * Orthogonal path from a rail node's RIGHT handle into a target's LEFT handle,
 * bending in a dedicated vertical CHANNEL that sits between the rail and the
 * left-most flow node. React Flow's built-in smoothstep bends at the midpoint
 * between the two handles, which for a rail fanning out to three different
 * ranks put the vertical segment straight through an unrelated node. Owning
 * the channel x makes "no wire crosses a node body" a property of the geometry
 * rather than a happy accident of the layout.
 */
function railPath(sx: number, sy: number, channelX: number, tx: number, ty: number): string {
  if (Math.abs(sy - ty) < 1) return `M ${sx},${sy} L ${tx},${ty}`;
  const dir = ty > sy ? 1 : -1;
  const r = Math.max(
    0,
    Math.min(8, Math.abs(ty - sy) / 2, Math.abs(channelX - sx), Math.abs(tx - channelX))
  );
  return [
    `M ${sx},${sy}`,
    `L ${channelX - r},${sy}`,
    `Q ${channelX},${sy} ${channelX},${sy + dir * r}`,
    `L ${channelX},${ty - dir * r}`,
    `Q ${channelX},${ty} ${channelX + r},${ty}`,
    `L ${tx},${ty}`,
  ].join(' ');
}

function RailEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style,
  markerEnd,
  label,
  data,
}: EdgeProps) {
  const channelX = (data?.channelX as number | undefined) ?? (sourceX + targetX) / 2;
  const path = railPath(sourceX, sourceY, channelX, targetX, targetY);
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${channelX}px, ${(sourceY + targetY) / 2}px)`,
              background: 'var(--background)',
              color: 'var(--muted-foreground)',
              fontSize: 11,
              fontWeight: 600,
              padding: '3px 6px',
              borderRadius: 6,
              pointerEvents: 'none',
            }}
          >
            {String(label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const edgeTypes = { rail: RailEdge };

const diagramTypeLabels: Record<Diagram['type'], string> = {
  flow: 'Flow Diagram',
  relationship: 'Relationship Diagram',
  architecture: 'Architecture Diagram',
  sequence: 'Sequence Diagram',
};

// ─── Error boundary ──────────────────────────────────────────────────────────

interface DiagramErrorBoundaryState {
  hasError: boolean;
}

/** Catches any rendering failure and shows a graceful, non-blocking fallback. */
class DiagramErrorBoundary extends Component<{ children: ReactNode }, DiagramErrorBoundaryState> {
  state: DiagramErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): DiagramErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: unknown): void {
    console.error('[ContextDiagram] Diagram rendering failed:', error, errorInfo);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="my-5 rounded-lg border border-dashed border-border bg-card p-6 text-center shadow-sm"
        >
          <AlertTriangle className="size-5 mx-auto mb-2 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">Diagram could not be rendered</p>
          <p className="text-xs text-muted-foreground mt-1">
            The diagram data appears to be malformed. The surrounding lesson text still covers the
            same concepts.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Main component ──────────────────────────────────────────────────────────

/** Public widget — wraps the renderer in an error boundary. */
export function ContextDiagram(props: ContextDiagramProps) {
  return (
    <DiagramErrorBoundary>
      <ContextDiagramInner {...props} />
    </DiagramErrorBoundary>
  );
}

function ContextDiagramInner({ diagram, onExplainThisDiagram }: ContextDiagramProps) {
  const isMobile = useMediaQuery('(max-width: 768px)');
  // Selection is keyed by diagram identity, so swapping the diagram drops the
  // open detail without needing a reset effect (react-hooks/set-state-in-effect).
  const [selection, setSelection] = useState<{ diagram: Diagram; node: DiagramNode } | null>(
    null
  );
  const selectedNode = selection?.diagram === diagram ? selection.node : null;
  // Same trick for the edge reveal: the timer is the only write, and "not yet
  // revealed for this diagram" is derived rather than reset in an effect body.
  const [revealedFor, setRevealedFor] = useState<Diagram | null>(null);
  const edgesVisible = revealedFor === diagram;
  const popoverRef = useRef<HTMLDivElement>(null);
  // Mobile card anchors so a branch chip can scroll to its target card.
  const cardRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());

  const jumpTo = (id: string) => {
    cardRefs.current.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // Keyboard/AT users land on the target card, not just a scroll position.
    cardRefs.current.get(id)?.focus({ preventScroll: true });
    const orig = diagram.nodes.find((n) => n.id === id);
    if (orig?.description) setSelection({ diagram, node: orig });
  };

  const isValidShape =
    !!diagram && Array.isArray(diagram.nodes) && Array.isArray(diagram.edges);
  const nodeCount = isValidShape ? diagram.nodes.length : 0;

  // Auto-layout (W1.5). Computed once and shared by the node list and the
  // adaptive canvas height below.
  const layout = useMemo(
    () =>
      isValidShape ? calculateDiagramLayout(diagram.nodes, diagram.edges, diagram.type) : null,
    [diagram, isValidShape]
  );

  // Convert diagram nodes → React Flow nodes.
  const layoutNodes = useMemo<CustomNode[]>(() => {
    if (!layout) return [];
    return layout.nodes.map((n, index) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      draggable: false,
      selectable: true,
      // The custom child is the single keyboard stop (role=button, tabIndex=0,
      // focus ring below). React Flow's own wrapper tab stop is redundant and,
      // once its box-shadow is reset, would be an invisible focus trap.
      focusable: false,
      // React Flow ships built-in styles for the `input`/`output`/`default`
      // wrapper classes: a 150px-wide, white, dark-bordered, 10px-padded, 3px-
      // rounded rectangle (see @xyflow/react/dist/style.css). Our custom child
      // is a 190px pill with no `position:relative`, so that default wrapper
      // (a) paints a ghost rectangle behind/offset from the pill and (b) anchors
      // the absolute-positioned handles to ITS 75px center instead of the pill's
      // 95px center — a 20px offset that bent every terminal edge and left an
      // ~11px padding gap between pill and arrow. Resetting the wrapper to the
      // exact visual box (width = nodeVisualWidth, no padding/border/background/
      // shadow) makes wrapper == child, so handles land on the pill's true
      // center/edges. `process`/`decision`/`service`/`storage` are custom types
      // with no default wrapper styles, but we reset them too for uniformity.
      style: {
        width: nodeVisualWidth(n.type),
        padding: 0,
        border: 'none',
        borderRadius: 0,
        background: 'transparent',
        boxShadow: 'none',
      },
      data: {
        label: n.label,
        description: n.description,
        color: n.color,
        icon: n.icon,
        index,
        onClick: () => {
          const original = diagram.nodes.find((nd) => nd.id === n.id);
          if (original?.description) setSelection({ diagram, node: original });
        },
      },
    }));
  }, [layout, diagram]);

  // Size the canvas to the laid-out diagram so fitView never has to shrink a
  // tall vertical flow into unreadable labels. Bounded so one diagram cannot
  // dominate the lesson page; beyond the cap the learner pans (Controls + drag).
  const canvasHeight = layout
    ? Math.max(460, Math.min(780, Math.round(layout.height * 0.82) + 96))
    : 500;

  // Convert diagram edges → React Flow edges (respecting optional W1.2 styling).
  // Decision sources route through the left/right/bottom vertex handle so
  // branches leave the diamond the way flowcharts are read, instead of through
  // a slanted side.
  //
  // Edge routing: a single-parent chain shares one exact vertical axis (the
  // layout guarantees it, and the wrapper reset above puts each handle on that
  // axis). For those aligned bottom→top edges we use a STRAIGHT edge — a clean
  // `M x y L x y`. The old smoothstep-on-everything emitted degenerate center
  // points (duplicate `L x midY` vertices and sub-pixel `Q` corners) on aligned
  // edges, which rendered as stray dots/jogs. Side-exiting decision branches and
  // genuinely offset merges keep smoothstep for their right-angle bends.
  //
  // Label plates use the OPAQUE canvas colour with no border: a 0.92-opacity
  // plate let the line ghost through and read as a "broken" line; a fully opaque
  // chip reads as an intentional flowchart label (the convention every diagram
  // tool uses). fontSize 11 / weight 600 / muted keeps it quiet, not node-like.
  const flowEdges = useMemo<Edge[]>(() => {
    if (!isValidShape || !layout) return [];
    const centerOf = new Map(
      layout.nodes.map((n) => [n.id, n.position.x + nodeVisualWidth(n.type) / 2])
    );
    const typeOf = new Map(diagram.nodes.map((n) => [n.id, n.type]));

    // Annotation rails (all-dashed pure sources) get their own channel so their
    // wires never bend through a flow node. See RailEdge.
    const rails = annotationRailIds(diagram.nodes, diagram.edges);
    const flowXs = layout.nodes.filter((n) => !rails.has(n.id)).map((n) => n.position.x);
    const flowLeft = flowXs.length ? Math.min(...flowXs) : 0;
    const channelOf = new Map<string, number>();
    [...rails].sort().forEach((rid, i) => {
      const n = layout.nodes.find((x) => x.id === rid);
      if (!n) return;
      const right = n.position.x + nodeVisualWidth(n.type);
      channelOf.set(rid, (right + flowLeft) / 2 - i * 12);
    });

    // Merge separation: when several BUILD edges enter one node, the first keeps
    // the top port and the rest take the left/right port on their own side, so
    // two distinct inputs never share one arrowhead stem.
    const inbound = new Map<string, number>();
    for (const e of diagram.edges) {
      if (rails.has(e.from)) continue;
      inbound.set(e.to, (inbound.get(e.to) ?? 0) + 1);
    }
    const taken = new Map<string, number>();

    return diagram.edges.map((e, i) => {
      const sc = centerOf.get(e.from) ?? 0;
      const tc = centerOf.get(e.to) ?? 0;
      const isRail = rails.has(e.from);
      // A decision diamond publishes exactly four vertex handles (top target +
      // bottom/left/right sources) and NO side ports — see DiagramNodeComponent.
      // Never name a handle a node does not have: React Flow drops an edge whose
      // handle id is missing, which would silently delete a wire from the canvas.
      const decSource = typeOf.get(e.from) === 'decision';
      const decTarget = typeOf.get(e.to) === 'decision';
      const sourceHandle = isRail
        ? (decSource ? 'r' : 'sr')
        : decSource
          ? decisionSourceHandle(sc, tc)
          : undefined;
      let targetHandle: string | undefined = isRail && !decTarget ? 'tl' : undefined;
      if (!isRail && (inbound.get(e.to) ?? 1) > 1) {
        const k = taken.get(e.to) ?? 0;
        taken.set(e.to, k + 1);
        if (k > 0 && !decTarget) targetHandle = sc <= tc ? 'tl' : 'tr';
      }
      const isSideExit = sourceHandle === 'l' || sourceHandle === 'r';
      const aligned = sc === tc && !isSideExit && !targetHandle;
      return {
        id: `e-${i}`,
        source: e.from,
        target: e.to,
        sourceHandle,
        targetHandle,
        label: e.label,
        type: isRail ? 'rail' : aligned ? 'straight' : 'smoothstep',
        data: isRail ? { channelX: channelOf.get(e.from) } : undefined,
        animated: e.animated ?? false,
        style: {
          stroke: e.style?.stroke ?? 'var(--primary)',
          strokeWidth: e.style?.strokeWidth ?? 2,
          strokeDasharray: e.style?.dashed ? '6 4' : undefined,
          opacity: e.style?.opacity ?? 1,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: e.style?.stroke ?? 'var(--primary)' },
        labelStyle: { fill: 'var(--muted-foreground)', fontWeight: 600, fontSize: 11 },
        labelBgStyle: { fill: 'var(--background)', fillOpacity: 1 },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6,
      };
    });
  }, [diagram, isValidShape, layout]);

  // Edges reveal AFTER the staggered node fade-in (100ms per node).
  useEffect(() => {
    if (nodeCount === 0) return;
    const revealDelay = Math.min(nodeCount * 100 + 350, 1500);
    const timer = setTimeout(() => setRevealedFor(diagram), revealDelay);
    return () => clearTimeout(timer);
  }, [diagram, nodeCount]);

  // Dismiss the detail popover on outside click or Escape.
  useEffect(() => {
    if (!selectedNode) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as HTMLElement)) {
        setSelection(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelection(null);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedNode]);

  // Move focus into the detail panel when it opens so a screen reader reads the
  // description instead of leaving the learner on the node they tapped.
  useEffect(() => {
    if (selectedNode) popoverRef.current?.focus();
  }, [selectedNode]);

  // Malformed data → throw into the error boundary (graceful fallback UI).
  if (!isValidShape) {
    throw new Error('ContextDiagram: invalid diagram data — nodes and edges must be arrays.');
  }

  if (diagram.nodes.length === 0) {
    return (
      <div className="my-5 rounded-lg border border-border overflow-hidden bg-card shadow-sm p-8 text-center">
        <p className="text-muted-foreground text-sm">No nodes to display in this diagram.</p>
      </div>
    );
  }

  const typeLabel = diagramTypeLabels[diagram.type] ?? 'Diagram';

  // Shared detail popover: bottom-right panel on desktop, bottom sheet on mobile.
  const detailPopover = (
    <AnimatePresence>
      {selectedNode && (
        <motion.div
          ref={popoverRef}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          role="dialog"
          aria-label={`${selectedNode.label} details`}
          tabIndex={-1}
          className={cn(
            'absolute z-20 bg-card border border-border rounded-lg shadow-xl p-4 focus:outline-none',
            isMobile ? 'bottom-2 left-2 right-2' : 'bottom-4 right-4 w-80'
          )}
        >
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              {(() => {
                const { Icon } = resolveIcon(selectedNode.type, selectedNode.icon);
                return <Icon className="size-4 text-primary" />;
              })()}
              <h3 className="font-semibold text-sm text-foreground">{selectedNode.label}</h3>
            </div>
            <button
              onClick={() => setSelection(null)}
              className="text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Close details"
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">{selectedNode.description}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // Flow/sequence read top-to-bottom; relationship/architecture do NOT imply a
  // sequence, so their cards show "connects to" chips instead of down-arrows.
  const sequential = diagram.type === 'flow' || diagram.type === 'sequence';
  const orderIndex = new Map(layoutNodes.map((n, i) => [n.id, i]));

  // ── Mobile: vertical card stack (no graph canvas) ──
  if (isMobile) {
    return (
      <div
        data-testid="context-diagram-mobile"
        className="my-5 rounded-lg border border-border overflow-hidden bg-card shadow-sm relative"
      >
        <div className="flex items-center gap-2 bg-muted/50 px-4 py-2 border-b border-border">
          <span className="text-xs font-semibold text-muted-foreground">{typeLabel}</span>
          <span className="text-sm font-semibold text-foreground truncate">{diagram.title}</span>
        </div>
        <div className="p-4 flex flex-col gap-3" data-testid="diagram-card-stack">
          {layoutNodes.map((node, idx) => {
            const originalNode = diagram.nodes.find((n) => n.id === node.id);
            const outEdges = diagram.edges.filter((e) => e.from === node.id);
            const nodeType = (originalNode?.type ?? 'process') as DiagramNodeType;
            const { Icon, name: iconName } = resolveIcon(nodeType, originalNode?.icon);
            const style = nodeStyles[nodeType] ?? nodeStyles.process;
            const hasDescription = !!originalNode?.description;

            return (
              <motion.div
                key={node.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.1 }}
              >
                <div
                  ref={(el) => {
                    cardRefs.current.set(node.id, el);
                  }}
                  data-testid="diagram-card"
                  data-node-id={node.id}
                  data-node-type={nodeType}
                  data-icon={iconName}
                  data-color={originalNode?.color}
                  role={hasDescription ? 'button' : undefined}
                  tabIndex={hasDescription ? 0 : undefined}
                  aria-haspopup={hasDescription ? 'dialog' : undefined}
                  className={cn(
                    'p-3 rounded-lg border-2 shadow-sm',
                    style,
                    hasDescription && 'cursor-pointer'
                  )}
                  style={colorOverrides(originalNode?.color)}
                  onClick={() => hasDescription && originalNode && setSelection({ diagram, node: originalNode })}
                  onKeyDown={(event) => {
                    if (hasDescription && originalNode && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      setSelection({ diagram, node: originalNode });
                    }
                  }}
                >
                  <div className="flex items-center gap-2 font-medium text-sm">
                    {sequential && (
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[0.65rem] font-bold text-foreground">
                        {idx + 1}
                      </span>
                    )}
                    <Icon className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1">{node.data.label}</span>
                    <span className="ml-auto shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide text-muted-foreground">
                      {sequential
                        ? nodeTypeBadge[nodeType]
                        : nodeType === 'input'
                          ? 'Input'
                          : nodeType === 'output'
                            ? 'Output'
                            : nodeTypeBadge[nodeType]}
                    </span>
                  </div>
                  {originalNode?.description && (
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                      {originalNode.description}
                    </p>
                  )}
                </div>
                {outEdges.length > 0 &&
                  (sequential &&
                  outEdges.length === 1 &&
                  orderIndex.get(outEdges[0].to) === idx + 1 ? (
                    /* Linear next-step: a plain down arrow reads cleanly. */
                    <div className="flex flex-col items-center py-1 text-muted-foreground">
                      {outEdges[0].label && (
                        <span className="text-xs font-medium">{outEdges[0].label}</span>
                      )}
                      <ChevronDown className="size-4" />
                    </div>
                  ) : (
                    /* Branch / skip / non-flow: name the TARGET so the learner knows
                       where this edge goes, and tap to jump to that card. */
                    <div className="flex flex-wrap gap-1.5 py-1.5 pl-1">
                      {outEdges.map((e, i) => {
                        const target = diagram.nodes.find((n) => n.id === e.to);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => jumpTo(e.to)}
                            aria-label={`${e.label ? `${e.label}: ` : ''}Go to ${target?.label ?? e.to}`}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-1.5 min-h-8 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                          >
                            {e.label && (
                              <span className="font-semibold text-primary">{e.label}</span>
                            )}
                            <ArrowRight className="size-3 shrink-0" />
                            <span className="max-w-[140px] truncate">{target?.label ?? e.to}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
              </motion.div>
            );
          })}
        </div>
        {onExplainThisDiagram && (
          <div className="px-4 py-3 border-t border-border bg-muted/30">
            <button
              onClick={() => onExplainThisDiagram(diagram)}
              className="w-full flex items-center justify-center gap-2 text-sm text-primary hover:text-primary/80 font-medium transition-colors"
            >
              <MessageCircle className="size-4" />
              Explain This Diagram
            </button>
          </div>
        )}
        {detailPopover}
      </div>
    );
  }

  // ── Desktop: read-only React Flow canvas ──
  return (
    <div className="my-5 rounded-lg border border-border overflow-hidden bg-card shadow-sm relative">
      <div className="flex items-center gap-2 bg-muted/50 px-4 py-2 border-b border-border">
        <span className="text-xs font-semibold text-muted-foreground">{typeLabel}</span>
        <span className="text-sm font-semibold text-foreground truncate">{diagram.title}</span>
        {onExplainThisDiagram && (
          <button
            onClick={() => onExplainThisDiagram(diagram)}
            className="ml-auto flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 font-medium transition-colors"
          >
            <MessageCircle className="size-3" />
            Explain This Diagram
          </button>
        )}
      </div>

      <div className="bg-background" style={{ height: canvasHeight }}>
        <ReactFlow
          nodes={layoutNodes}
          edges={edgesVisible ? flowEdges : []}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          fitViewOptions={{ padding: 0.08, minZoom: 0.5, maxZoom: 1 }}
          minZoom={0.4}
          maxZoom={1.5}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesReconnectable={false}
          elementsSelectable={true}
          deleteKeyCode={null}
          edgesFocusable={false}
          zoomOnScroll={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          panOnDrag={true}
          zoomOnPinch={true}
          attributionPosition="bottom-right"
        >
          <Background color="var(--border)" gap={16} />
          <Controls
            className="!bg-card !border-border [&_button]:!bg-card [&_button]:!border-border [&_button]:!text-foreground [&_button]:hover:!bg-muted"
            showInteractive={false}
          />
        </ReactFlow>
      </div>

      {/* Two-line-style diagrams need a key, or the reader has to guess what the
          dashes mean. Rendered only when a dashed edge actually exists. */}
      {diagram.edges.some((e) => e.style?.dashed) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-muted/30 px-4 py-2 text-[0.7rem] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0 w-6 border-t-2 border-primary" />
            build / data flow
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-0 w-6 border-t-2 border-dashed border-primary"
            />
            governs (constrains, does not build)
          </span>
        </div>
      )}

      {detailPopover}
    </div>
  );
}
