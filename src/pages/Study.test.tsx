/**
 * The study page is the front door to Prof. Stack, so these tests are about
 * reachability: can a learner get from the page to a live loop without first
 * finding a lesson, a floating bubble and a bar inside that bubble?
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Study } from './Study';
import { useStudyStore } from '@/engine/studyStore';
import { useSettingsStore } from '@/engine/settings';

vi.stubGlobal('crypto', {
  randomUUID: () => 'test-uuid-' + Math.random().toString(36).slice(2),
});

const mockAIStream = vi.hoisted(() => ({
  streamingText: '',
  isLoading: false,
  error: null,
  startStream: vi.fn(),
  abortStream: vi.fn(),
}));

vi.mock('@/hooks/useAIStream', () => ({
  useAIStream: () => mockAIStream,
}));

vi.mock('@/engine/settings', () => ({
  useSettingsStore: vi.fn(),
}));

function mockConnected(isConnected: boolean): void {
  vi.mocked(useSettingsStore).mockImplementation(
    ((selector: (state: { isAIConnected: boolean }) => unknown) =>
      selector ? selector({ isAIConnected: isConnected }) : { isAIConnected: isConnected }) as never
  );
}

function renderStudy(): void {
  render(
    <MemoryRouter initialEntries={['/study']}>
      <Study />
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  useStudyStore.setState({ sessions: [], activeSessionId: null });
  mockConnected(true);
  mockAIStream.isLoading = false;
});

describe('Study page', () => {
  it('opens on a topic form and explains the loop before any session exists', () => {
    renderStudy();
    expect(screen.getByRole('heading', { name: /Study with Prof. Stack/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Postgres connection pooling/i)).toBeInTheDocument();
    expect(screen.getByText('No session open')).toBeInTheDocument();
    expect(screen.getByText(/6 · A cliffhanger/)).toBeInTheDocument();
  });

  it('starts a session from the topic and hands the chat to it', async () => {
    renderStudy();
    await userEvent.type(screen.getByLabelText(/Narrow topic/i), 'idempotency keys');
    await userEvent.click(screen.getByRole('button', { name: /Begin session/i }));

    expect(screen.getByText('idempotency keys')).toBeInTheDocument();
    expect(useStudyStore.getState().sessions).toHaveLength(1);
    expect(
      screen.getByPlaceholderText(/Commit to a prediction/i)
    ).toBeInTheDocument();
  });

  it('offers mock interview mode on the same topic', async () => {
    useStudyStore.getState().startSession({ topic: 'rate limiting', domain: 'Backend', level: 'Mid' });
    renderStudy();

    await userEvent.click(screen.getByRole('button', { name: /Interview/i }));
    expect(screen.getByPlaceholderText(/Answer the interview question/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Study loop/i }));
    expect(screen.getByPlaceholderText(/Commit to a prediction/i)).toBeInTheDocument();
  });

  it('lists earlier sessions for resume and shows what they remember', async () => {
    useStudyStore.getState().startSession({ topic: 'old topic', domain: 'AI', level: 'Senior' });
    useStudyStore.getState().appendTurn({
      role: 'assistant',
      content: `Wrong.\nWEAK: cosine vs dot\n${'--- YOUR BET, THEN I CONTINUE ---'}`,
    });
    useStudyStore.getState().startSession({ topic: 'current topic', domain: 'Backend', level: 'Mid' });

    renderStudy();
    const aside = screen.getByRole('button', { name: /^old topic/i });
    expect(aside).toBeInTheDocument();
    expect(screen.getByText(/1 chunks · 1 weak/)).toBeInTheDocument();

    await userEvent.click(aside);
    expect(useStudyStore.getState().getActive()?.config.topic).toBe('old topic');
  });

  it('turns a recorded weak spot into a new topic', async () => {
    useStudyStore.getState().startSession({ topic: 'WAL tuning', domain: 'Backend', level: 'Mid' });
    useStudyStore.getState().appendTurn({
      role: 'assistant',
      content: `No.\nWEAK: fsync on commit`,
    });

    renderStudy();
    const chip = screen.getByRole('button', { name: /fsync on commit/i });
    await userEvent.click(chip);

    expect((screen.getByLabelText(/Narrow topic/i) as HTMLInputElement).value).toBe(
      'fsync on commit'
    );
  });

  it('tells an unconnected learner how to connect rather than showing a closed chat', () => {
    mockConnected(false);
    renderStudy();
    expect(screen.getByText(/Nothing is connected yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect a model/i })).toBeInTheDocument();
  });

  it('finishing a session keeps it in memory and closes the loop', async () => {
    const session = useStudyStore
      .getState()
      .startSession({ topic: 'sharding', domain: 'Backend', level: 'Mid' });

    renderStudy();
    await userEvent.click(screen.getByRole('button', { name: /Finish/i }));

    const stored = useStudyStore.getState().sessions.find((s) => s.id === session.id);
    expect(stored?.done).toBe(true);
    expect(useStudyStore.getState().activeSessionId).toBeNull();
    expect(screen.getByText('No session open')).toBeInTheDocument();
  });
});
