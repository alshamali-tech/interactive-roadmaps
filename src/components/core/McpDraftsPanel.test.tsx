import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { McpDraftsPanel } from './McpDraftsPanel';
import {
  probeBridge,
  listDrafts,
  fetchDraftLessons,
} from '@/engine/mcpBridge';
import { saveGeneratedCourse } from '@/engine/localCourses';

const navigate = vi.fn();

vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

vi.mock('@/engine/mcpBridge', () => ({
  probeBridge: vi.fn(),
  listDrafts: vi.fn(),
  fetchDraftLessons: vi.fn(),
  previewCourseId: (id: string) => `draft-preview:${id}`,
  isDraftPreview: (id: string) => id.startsWith('draft-preview:'),
}));

vi.mock('@/engine/localCourses', () => ({ saveGeneratedCourse: vi.fn() }));

const lesson = {
  id: 'lesson-1',
  title: 'Index Selectivity',
  metadata: { difficulty: 'intermediate', estimatedMinutes: 8, tags: [], version: '1.0.0' },
  prerequisites: [],
  content: { markdown: 'Body', widgets: [] },
} as never;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('McpDraftsPanel', () => {
  it('renders nothing when the bridge is not running', async () => {
    vi.mocked(probeBridge).mockResolvedValue({ reachable: false, drafts: 0 });

    const { container } = render(<McpDraftsPanel />);

    // "Checking…" is fine while probing, but an unavailable bridge must leave no
    // dead panel, error, or disabled button behind.
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByText(/MCP drafts/i)).not.toBeInTheDocument();
  });

  it('lists drafts when the bridge is reachable', async () => {
    vi.mocked(probeBridge).mockResolvedValue({ reachable: true, drafts: 2 });
    vi.mocked(listDrafts).mockResolvedValue([
      { id: 'alpha-lesson', bytes: 2048, mtime: Date.now() },
      { id: 'beta-lesson', bytes: 1024, mtime: Date.now() },
    ]);

    render(<McpDraftsPanel />);

    expect(await screen.findByText('alpha-lesson')).toBeInTheDocument();
    expect(screen.getByText('beta-lesson')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Preview/i })).toHaveLength(2);
    // Size and timestamp render as one node; the date is locale-dependent so
    // only the size part is asserted.
    expect(screen.getByText(/^2 KB ·/)).toBeInTheDocument();
    expect(screen.getByText(/^1 KB ·/)).toBeInTheDocument();
  });

  it('explains how to create a draft when none exist', async () => {
    vi.mocked(probeBridge).mockResolvedValue({ reachable: true, drafts: 0 });
    vi.mocked(listDrafts).mockResolvedValue([]);

    render(<McpDraftsPanel />);

    expect(await screen.findByText(/create_lesson_draft/)).toBeInTheDocument();
  });

  it('previews a draft by storing a local course and opening it', async () => {
    vi.mocked(probeBridge).mockResolvedValue({ reachable: true, drafts: 1 });
    vi.mocked(listDrafts).mockResolvedValue([{ id: 'alpha', bytes: 512, mtime: Date.now() }]);
    vi.mocked(fetchDraftLessons).mockResolvedValue([lesson] as never);
    vi.mocked(saveGeneratedCourse).mockResolvedValue('draft-preview:alpha');

    render(<McpDraftsPanel />);

    await userEvent.click(await screen.findByRole('button', { name: /Preview/i }));

    await waitFor(() => expect(saveGeneratedCourse).toHaveBeenCalledTimes(1));
    const [course, id] = vi.mocked(saveGeneratedCourse).mock.calls[0];
    expect(id).toBe('draft-preview:alpha');
    expect(course.title).toBe('Draft preview: alpha');
    expect(course.lessons).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith('/course/draft-preview:alpha');
  });

  it('shows why a preview failed instead of navigating nowhere', async () => {
    vi.mocked(probeBridge).mockResolvedValue({ reachable: true, drafts: 1 });
    vi.mocked(listDrafts).mockResolvedValue([{ id: 'broken', bytes: 1, mtime: Date.now() }]);
    vi.mocked(fetchDraftLessons).mockRejectedValue(
      new Error('draft "broken" is not valid: lesson 1: content — Required')
    );

    render(<McpDraftsPanel />);
    await userEvent.click(await screen.findByRole('button', { name: /Preview/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('is not valid');
    expect(navigate).not.toHaveBeenCalled();
    // The button becomes usable again rather than stuck on "Loading…".
    expect(screen.getByRole('button', { name: /Preview/i })).toBeEnabled();
  });

  it('refreshes the list on demand', async () => {
    vi.mocked(probeBridge).mockResolvedValue({ reachable: true, drafts: 1 });
    vi.mocked(listDrafts).mockResolvedValue([{ id: 'alpha', bytes: 1, mtime: Date.now() }]);

    render(<McpDraftsPanel />);
    await screen.findByText('alpha');

    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }));

    await waitFor(() => expect(listDrafts).toHaveBeenCalledTimes(2));
  });
});
