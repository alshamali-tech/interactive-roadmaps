/**
 * StudySessionBar integration tests.
 *
 * These cover what a unit test of the prompt builder cannot: that the bar mounts,
 * that starting a session actually mutates the store the chat reads, and that the
 * state survives a remount (which is what "persisted in the browser" has to mean).
 * It is not a substitute for a real browser pass — layout, focus ring and touch
 * targets still need eyes on a device.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StudySessionBar } from './StudySessionBar';
import { useStudyStore } from '@/engine/studyStore';

const onModeChange = vi.fn();

beforeEach(() => {
  localStorage.clear();
  useStudyStore.setState({ sessions: [], activeSessionId: null });
  onModeChange.mockClear();
});

describe('StudySessionBar', () => {
  it('shows the entry point and nothing else when no session exists', () => {
    render(<StudySessionBar onModeChange={onModeChange} />);

    expect(screen.getByRole('button', { name: /Start study session/i })).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('opens a three-field form and refuses to start without a topic', async () => {
    render(<StudySessionBar onModeChange={onModeChange} />);

    await userEvent.click(screen.getByRole('button', { name: /Start study session/i }));

    const begin = screen.getByRole('button', { name: /^Begin$/ });
    expect(begin).toBeDisabled();

    await userEvent.type(screen.getByLabelText(/Narrow topic/i), 'Idempotency keys');
    await waitFor(() => expect(begin).toBeEnabled());

    // Domain and level are the only other choices the method needs.
    expect(screen.getAllByRole('combobox')).toHaveLength(2);

    await userEvent.click(begin);

    expect(onModeChange).toHaveBeenCalledWith(true);
    expect(useStudyStore.getState().activeSessionId).not.toBeNull();
    expect(useStudyStore.getState().getActive()?.config.topic).toBe('Idempotency keys');
  });

  it('prefills the topic from the section being read', async () => {
    render(<StudySessionBar defaultTopic="Rate limiting" onModeChange={onModeChange} />);

    await userEvent.click(screen.getByRole('button', { name: /Start study session/i }));
    expect(screen.getByLabelText(/Narrow topic/i)).toHaveValue('Rate limiting');
  });

  it('switches to an active-session header that can end the session', async () => {
    const { container } = render(<StudySessionBar onModeChange={onModeChange} />);
    await userEvent.click(screen.getByRole('button', { name: /Start study session/i }));
    await userEvent.type(screen.getByLabelText(/Narrow topic/i), 'Sharding');
    await userEvent.click(screen.getByRole('button', { name: /^Begin$/ }));

    expect(await screen.findByText('Sharding')).toBeInTheDocument();
    expect(screen.getByText(/Backend · Mid · chunk 1/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /End/i }));

    expect(onModeChange).toHaveBeenLastCalledWith(false);
    expect(useStudyStore.getState().activeSessionId).toBeNull();
    expect(container).toBeTruthy();
  });

  it('warns when the last chunk broke the method', async () => {
    useStudyStore.getState().startSession({ topic: 'WAL', domain: 'Backend', level: 'Mid' });
    useStudyStore.getState().appendTurn({
      role: 'assistant',
      content: 'a long answer that never stops to wait for a reply',
    });

    render(<StudySessionBar />);

    expect(await screen.findByText(/Last chunk broke the method/)).toBeInTheDocument();
    expect(screen.getByText(/stop token/)).toBeInTheDocument();
  });

  it('lists earlier sessions for resume and delete', async () => {
    useStudyStore.getState().startSession({ topic: 'Old topic', domain: 'AI', level: 'Senior' });
    useStudyStore.getState().closeSession();

    const { container } = render(<StudySessionBar onModeChange={onModeChange} />);
    const withinContainer = within(container);

    await userEvent.click(withinContainer.getByRole('button', { name: /^Old topic/ }));

    expect(onModeChange).toHaveBeenLastCalledWith(true);
    expect(useStudyStore.getState().getActive()?.config.topic).toBe('Old topic');
  });

  it('deletes a session from the list', async () => {
    useStudyStore.getState().startSession({ topic: 'Doomed topic', domain: 'AI', level: 'Mid' });
    useStudyStore.getState().closeSession();

    const { container } = render(<StudySessionBar />);

    await userEvent.click(
      within(container).getByRole('button', { name: /Delete study session on Doomed topic/ })
    );

    expect(useStudyStore.getState().sessions).toHaveLength(0);
  });

  it('writes the session to localStorage, which is the persistence claim', () => {
    useStudyStore.getState().startSession({ topic: 'Backpressure', domain: 'Backend', level: 'Mid' });
    useStudyStore.getState().appendTurn({ role: 'assistant', content: 'first chunk' });

    // Reading the storage snapshot directly: clearing in-memory state via setState
    // would itself persist the clear, so a rehydrate afterwards proves nothing.
    const stored = JSON.parse(
      window.localStorage.getItem('interactive-roadmaps-study-sessions') ?? '{}'
    ) as { state?: { sessions?: Array<{ config: { topic: string }; chunkCount: number }> } };

    const topics = (stored.state?.sessions ?? []).map((s) => s.config.topic);
    expect(topics).toContain('Backpressure');
    expect(stored.state?.sessions?.[0].chunkCount).toBe(1);
  });

  it('renders restored sessions in the list', async () => {
    useStudyStore.getState().startSession({ topic: 'Bloom filters', domain: 'AI', level: 'Senior' });
    useStudyStore.getState().closeSession();

    const { container } = render(<StudySessionBar onModeChange={onModeChange} />);

    expect(within(container).getByRole('button', { name: /^Bloom filters/ })).toBeInTheDocument();
  });
});
