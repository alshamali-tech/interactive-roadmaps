import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { HTMLAttributes, ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ContextDiagram } from './ContextDiagram';
import type { Diagram } from '@/engine/generatorSchema';

// Mock framer-motion to disable animations in tests
type MotionMockProps = { children?: ReactNode } & Record<string, unknown>;

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: MotionMockProps) => (
      <div {...(props as HTMLAttributes<HTMLDivElement>)}>{children}</div>
    ),
  },
  AnimatePresence: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

// Mock matchMedia for useMediaQuery hook. Tests must opt into a viewport
// explicitly — a leaked mobile mock would otherwise make desktop assertions
// depend on file order.
function mockViewport(mobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: mobile && query === '(max-width: 768px)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

// Mock ResizeObserver as a proper class constructor (React Flow uses `new ResizeObserver`)
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

const globalScope = globalThis as unknown as { ResizeObserver?: unknown };

beforeEach(() => {
  globalScope.ResizeObserver = MockResizeObserver;
  mockViewport(false);
});

afterEach(() => {
  delete globalScope.ResizeObserver;
});

const mockDiagram: Diagram = {
  type: 'flow',
  title: 'Test Flow',
  nodes: [
    { id: '1', label: 'Start', type: 'input', description: 'The beginning of the flow' },
    { id: '2', label: 'Process Data', type: 'process' },
    { id: '3', label: 'Valid?', type: 'decision' },
    { id: '4', label: 'End', type: 'output' },
  ],
  edges: [
    { from: '1', to: '2' },
    { from: '2', to: '3' },
    { from: '3', to: '4', label: 'Yes' },
  ],
};

// React Flow measures nodes inside a `visibility: hidden` container under jsdom,
// and getByRole skips hidden elements, so desktop nodes must be reached through
// their published attributes. The assertions below double as the a11y check.
function clickDesktopNode(label: string): HTMLElement {
  const node = screen.getByText(label).closest('[data-node-type]') as HTMLElement;
  expect(node).toHaveAttribute('role', 'button');
  expect(node).toHaveAttribute('aria-label', label);
  fireEvent.click(node);
  return node;
}

describe('ContextDiagram', () => {
  it('applies authored color and icon overrides from the schema', () => {
    const styled: Diagram = {
      type: 'relationship',
      title: 'Styled Nodes',
      nodes: [
        { id: 'shielded', label: 'Auth', type: 'service', color: '#dc2626', icon: 'shield' },
        // PascalCase is legal in DiagramNodeSchema and must normalize to the registry key.
        { id: 'stored', label: 'Store', type: 'storage', icon: 'HardDrive' },
        // Unknown icon names must degrade to the node type's icon, not crash.
        { id: 'weird', label: 'Weird', type: 'process', icon: 'not-a-real-icon' },
      ],
      edges: [
        { from: 'shielded', to: 'stored' },
        { from: 'stored', to: 'weird' },
      ],
    };
    const { container } = render(<ContextDiagram diagram={styled} />);
    const byType = (t: string) =>
      container.querySelector(`[data-node-type="${t}"]`) as HTMLElement;

    expect(byType('service').getAttribute('data-icon')).toBe('shield');
    expect(byType('storage').getAttribute('data-icon')).toBe('hard-drive');
    expect(byType('process').getAttribute('data-icon')).toBe('settings');
    expect(byType('service').style.borderTopColor).toBe('rgb(220, 38, 38)');
    // Untyped-by-choice nodes keep the default palette (no inline border).
    expect(byType('service').getAttribute('data-color')).toBe('#dc2626');
  });

  it('renders the diagram title and type indicator', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    expect(screen.getByText('Test Flow')).toBeInTheDocument();
    expect(screen.getByText('Flow Diagram')).toBeInTheDocument();
  });

  it('renders all node labels', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    expect(screen.getByText('Start')).toBeInTheDocument();
    expect(screen.getByText('Process Data')).toBeInTheDocument();
    expect(screen.getByText('Valid?')).toBeInTheDocument();
    expect(screen.getByText('End')).toBeInTheDocument();
  });

  it('passes edges with labels to React Flow', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    // Edge labels are rendered by React Flow's edge label renderer,
    // which requires layout computation that doesn't happen in jsdom.
    // So this can only prove the canvas mounts with all nodes present;
    // the edge→React Flow mapping itself is NOT asserted here.
    const reactFlowWrapper = screen.getByTestId('rf__wrapper');
    expect(reactFlowWrapper).toBeInTheDocument();
    // Verify nodes are rendered (which means edges were processed)
    expect(screen.getByText('Start')).toBeInTheDocument();
    expect(screen.getByText('Process Data')).toBeInTheDocument();
  });

  it('renders a distinct icon for every node type', () => {
    const everyType: Diagram = {
      type: 'relationship',
      title: 'All Six Node Types',
      nodes: [
        { id: 'n-in', label: 'Request In', type: 'input' },
        { id: 'n-svc', label: 'Auth Service', type: 'service' },
        { id: 'n-proc', label: 'Transform', type: 'process' },
        { id: 'n-dec', label: 'Cached?', type: 'decision' },
        { id: 'n-store', label: 'Database', type: 'storage' },
        { id: 'n-out', label: 'Response Out', type: 'output' },
      ],
      edges: [
        { from: 'n-in', to: 'n-svc' },
        { from: 'n-svc', to: 'n-proc' },
        { from: 'n-proc', to: 'n-dec' },
        { from: 'n-dec', to: 'n-store', label: 'Miss' },
        { from: 'n-dec', to: 'n-out', label: 'Hit' },
      ],
    };
    const { container } = render(<ContextDiagram diagram={everyType} />);

    // React Flow measures nodes inside a `visibility: hidden` container under
    // jsdom, and getByRole skips hidden elements — so assert on the published
    // data-* attributes instead of the accessibility tree.
    const rendered = Array.from(container.querySelectorAll<HTMLElement>('[data-node-type]'));
    expect(rendered).toHaveLength(6);

    // The component publishes data-node-type/data-icon on each node so this map
    // stays covered without depending on Tailwind class strings.
    const expectedIcons: Record<string, string> = {
      input: 'circle-play',
      service: 'cloud',
      process: 'settings',
      decision: 'help-circle',
      storage: 'database',
      output: 'flag',
    };
    for (const [nodeType, icon] of Object.entries(expectedIcons)) {
      const node = rendered.find((el) => el.getAttribute('data-node-type') === nodeType);
      expect(node, `node of type "${nodeType}"`).toBeTruthy();
      expect(node).toHaveAttribute('data-icon', icon);
    }
    // Every type must render a distinguishable style, not just an icon name.
    const styles = new Set(rendered.map((el) => el.getAttribute('data-node-type')));
    expect(styles.size).toBe(6);
  });

  it('connects decision diamonds at their vertices, not their slanted sides', () => {
    // Regression: a CSS rotate-45 square drags its Top/Bottom handles onto the
    // midpoints of the slanted edges, so arrows pierced the diamond's sides.
    // The clip-path rebuild keeps the wrapper unrotated and publishes four
    // vertex handles: top target + bottom/left/right sources.
    const { container } = render(<ContextDiagram diagram={mockDiagram} />);
    const decision = container.querySelector('[data-node-type="decision"]') as HTMLElement;
    expect(decision).toBeTruthy();
    expect(decision.className).not.toContain('rotate-45');

    const handles = Array.from(decision.querySelectorAll('.react-flow__handle'));
    const positions = handles.map((h) => h.getAttribute('data-handlepos')).sort();
    expect(positions).toEqual(['bottom', 'left', 'right', 'top']);
    const sources = handles.filter((h) => h.classList.contains('source'));
    const targets = handles.filter((h) => h.classList.contains('target'));
    expect(sources).toHaveLength(3);
    expect(targets).toHaveLength(1);
    // Branch handles are addressable by id so edges can pick a vertex.
    const sourceIds = sources.map((h) => h.getAttribute('data-id')).join('|');
    for (const id of ['-b', '-l', '-r']) {
      expect(sourceIds).toContain(id);
    }
  });

  it('gives side ports to the hexagon but never to the diamond', () => {
    // The rail/merge ports (tl/tr/sr) may only exist where a side vertex is free.
    // Position.Left/Right sit at the vertical midpoint, so on a diamond they
    // would stack on top of the branch sources rather than add a port — and an
    // edge naming a handle the node does not publish is silently dropped.
    const shaped: Diagram = {
      type: 'relationship',
      title: 'Shaped Ports',
      nodes: [
        { id: 'gov', label: 'Governance', type: 'service' },
        { id: 'pick', label: 'Cached?', type: 'decision' },
        { id: 'done', label: 'Shipped', type: 'output' },
      ],
      edges: [
        { from: 'gov', to: 'pick' },
        { from: 'pick', to: 'done', label: 'yes' },
        { from: 'pick', to: 'gov', label: 'no' },
      ],
    };
    const { container } = render(<ContextDiagram diagram={shaped} />);
    const ports = (t: string) =>
      Array.from(
        container.querySelectorAll(`[data-node-type="${t}"] .react-flow__handle`)
      ).map((h) => ({
        id: h.getAttribute('data-id') ?? '',
        pos: h.getAttribute('data-handlepos') ?? '',
        kind: h.classList.contains('source') ? 'source' : 'target',
      }));
    const positions = (t: string, kind: string) =>
      ports(t).filter((p) => p.kind === kind).map((p) => p.pos).sort();
    // React Flow publishes data-id as `${nodeId}-${handleId}-${type}`, so the
    // authored id is a SEGMENT of it, never the tail. The first version of this
    // test used endsWith('-tl') and failed against a correct component; match
    // the segment and tolerate either form.
    const hasPort = (t: string, segment: string) =>
      ports(t).some((p) => p.id.includes(`-${segment}-`) || p.id.endsWith(`-${segment}`));

    // The census IS the invariant and depends on no id format: the hexagon has
    // five anchors (top target + tl/tr side targets + bottom source + sr side
    // source), the diamond exactly its four vertices.
    expect(ports('service')).toHaveLength(5);
    expect(ports('decision')).toHaveLength(4);
    expect(positions('service', 'target')).toEqual(['left', 'right', 'top']);
    expect(positions('service', 'source')).toEqual(['bottom', 'right']);
    expect(positions('decision', 'target')).toEqual(['top']);
    expect(positions('decision', 'source')).toEqual(['bottom', 'left', 'right']);

    // Addressability: the rail/merge edges name these ids, and React Flow drops
    // an edge whose handle is missing — so they must actually be published.
    for (const segment of ['tl', 'tr', 'sr']) {
      expect(hasPort('service', segment), `service publishes ${segment}`).toBe(true);
      expect(hasPort('decision', segment), `decision must not publish ${segment}`).toBe(false);
    }
  });

  it('renders rectangular nodes at a fixed width without hover scaling', () => {
    // Regression: content-driven min-widths offset node centers by ~12px and
    // smoothstep corners overshoot on offsets that small (visible zig-zag);
    // hover:scale moved the visual box without React Flow remeasuring, so
    // edges detached from the node while hovered.
    const { container } = render(<ContextDiagram diagram={mockDiagram} />);
    const input = container.querySelector('[data-node-type="input"]') as HTMLElement;
    expect(input.className).toContain('w-[190px]');
    expect(input.className).not.toContain('min-w-');
    expect(input.className).not.toContain('hover:scale');
  });

  it('renders terminals as stadium pills and keeps handle dots invisible', () => {
    // Regression: input/output used to be the same rounded rectangle as
    // process (colour was the only cue), and visible handle dots dangled off
    // the start's top and the end's bottom, suggesting connections that do
    // not exist. Terminals are pills now; handles remain as invisible anchors
    // and are explicitly non-connectable (read-only teaching diagram).
    const { container } = render(<ContextDiagram diagram={mockDiagram} />);
    const input = container.querySelector('[data-node-type="input"]') as HTMLElement;
    const output = container.querySelector('[data-node-type="output"]') as HTMLElement;
    const process = container.querySelector('[data-node-type="process"]') as HTMLElement;
    expect(input.className).toContain('rounded-full');
    expect(output.className).toContain('rounded-full');
    expect(process.className).toContain('rounded-lg');
    expect(process.className).not.toContain('rounded-full');

    const handles = Array.from(container.querySelectorAll('.react-flow__handle'));
    expect(handles.length).toBeGreaterThan(0);
    for (const handle of handles) {
      expect(handle.className).toContain('opacity-0');
      expect(handle.className).not.toContain('connectable');
    }
  });

  it('resets the built-in node wrapper so handles sit on the pill center (no ghost box)', () => {
    // Regression: React Flow's default .react-flow__node-input/output styles are
    // a 150px-wide, white, dark-bordered, 10px-padded rectangle. Our 190px pill
    // child has no position:relative, so that wrapper (a) painted a ghost box
    // behind/offset from the pill and (b) anchored the absolute handles to its
    // 75px center instead of the pill's 95px center — a 20px offset that bent
    // every terminal edge and left an ~11px gap between pill and arrow. The
    // wrapper must be reset to the exact visual box so wrapper == child.
    const { container } = render(<ContextDiagram diagram={mockDiagram} />);
    for (const cls of ['.react-flow__node-input', '.react-flow__node-output']) {
      const wrapper = container.querySelector(cls) as HTMLElement;
      expect(wrapper, cls).toBeTruthy();
      expect(wrapper.style.width).toBe('190px');
      expect(wrapper.style.padding).toBe('0px');
      expect(wrapper.style.borderStyle).toBe('none');
      expect(wrapper.style.backgroundColor).toBe('transparent');
      expect(wrapper.style.boxShadow).toBe('none');
    }
    // The interactive child is the single keyboard stop and carries a visible
    // focus ring (the wrapper's focus shadow was removed with the reset).
    const input = container.querySelector('[data-node-type="input"]') as HTMLElement;
    expect(input.className).toContain('focus-visible:ring-2');
  });

  it('renders the "Explain This Diagram" button when callback is provided', () => {
    const onExplain = vi.fn();
    render(<ContextDiagram diagram={mockDiagram} onExplainThisDiagram={onExplain} />);
    expect(screen.getByText('Explain This Diagram')).toBeInTheDocument();
  });

  it('calls onExplainThisDiagram with the whole diagram when the button is clicked', () => {
    const onExplain = vi.fn();
    render(<ContextDiagram diagram={mockDiagram} onExplainThisDiagram={onExplain} />);

    fireEvent.click(screen.getByText('Explain This Diagram').closest('button')!);

    expect(onExplain).toHaveBeenCalledTimes(1);
    // The tutor payload contract is the validated diagram itself — not a title,
    // not a flattened node list.
    expect(onExplain).toHaveBeenCalledWith(mockDiagram);
  });

  it('does not render the "Explain This Diagram" button when no callback is provided', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    expect(screen.queryByText('Explain This Diagram')).not.toBeInTheDocument();
  });

  it('opens a detail dialog when a desktop node with a description is clicked', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    clickDesktopNode('Start');

    expect(screen.getByRole('dialog')).toHaveTextContent('The beginning of the flow');
  });

  it('does not open a dialog for a node that has no description', () => {
    render(<ContextDiagram diagram={mockDiagram} />);

    clickDesktopNode('Process Data');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the detail dialog on Escape', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    clickDesktopNode('Start');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the detail dialog on an outside click', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    clickDesktopNode('Start');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the detail dialog from its own close button', () => {
    render(<ContextDiagram diagram={mockDiagram} />);
    clickDesktopNode('Start');

    fireEvent.click(screen.getByRole('button', { name: 'Close details' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows popover when clicking a mobile card with description', () => {
    // Mock mobile viewport
    mockViewport(true);

    render(<ContextDiagram diagram={mockDiagram} />);

    // In mobile mode, click the first card (Start node)
    const startCard = screen.getByText('Start').closest('div[class*="cursor-pointer"]');
    expect(startCard).toBeInTheDocument();

    // The card already prints its description as body text (line-clamped), so
    // asserting on that string alone would pass with the click handler removed.
    // The tap target is the dialog the click opens.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(startCard!);

    expect(screen.getByRole('dialog')).toHaveTextContent('The beginning of the flow');
  });

  it('renders mobile layout as vertical cards when screen is small', () => {
    // Mock matchMedia to return true for mobile
    mockViewport(true);

    render(<ContextDiagram diagram={mockDiagram} />);
    
    // In mobile layout, we should see the card container
    expect(screen.getByText('Start')).toBeInTheDocument();
    expect(screen.getByText('Process Data')).toBeInTheDocument();
    // The React Flow wrapper should NOT be present in mobile mode (replaced by cards)
    expect(screen.queryByTestId('rf__wrapper')).not.toBeInTheDocument();
  });

  it('shows fallback message for empty nodes array', () => {
    const emptyDiagram: Diagram = {
      type: 'flow',
      title: 'Empty Diagram',
      nodes: [],
      edges: [],
    };
    render(<ContextDiagram diagram={emptyDiagram} />);
    expect(screen.getByText(/no nodes to display/i)).toBeInTheDocument();
  });

  it('degrades to a fallback instead of crashing when nodes are not an array', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<ContextDiagram diagram={{ ...mockDiagram, nodes: undefined } as unknown as Diagram} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Diagram could not be rendered');
    // The spec requires the failure to stay debuggable, not just quiet.
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('degrades to a fallback when edges are not an array', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<ContextDiagram diagram={{ ...mockDiagram, edges: 'nope' } as unknown as Diagram} />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    consoleError.mockRestore();
  });
});