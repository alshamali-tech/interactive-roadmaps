/**
 * Conversation persistence across lesson changes.
 *
 * The tutor panel stays mounted while the route param changes, so the load and
 * persist effects both fire on the same lessonId update. Before this was fixed the
 * persist effect wrote the *previous* lesson's transcript under the new key and then
 * overwrote it with the cleared array — navigating between lessons destroyed the
 * destination's saved conversation, and an empty store left the old one on screen.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SocraticChat } from './SocraticChat';
import { loadConversation, saveConversation } from '@/engine/chatHistory';
import { useSettingsStore } from '@/engine/settings';

vi.stubGlobal('crypto', {
  randomUUID: () => 'test-uuid-' + Math.random().toString(36).slice(2),
});

const mockAIStream = vi.hoisted(() => ({
  streamingText: '',
  isLoading: false,
  error: null,
  startStream: vi.fn(async () => ({ text: '', error: null as string | null })),
  abortStream: vi.fn(),
}));

vi.mock('@/hooks/useAIStream', () => ({
  useAIStream: () => mockAIStream,
}));

vi.mock('@/engine/settings', () => ({
  useSettingsStore: vi.fn(),
}));

/** Every saveConversation call, so a transient wrong write is observable. */
const writes: Array<[string, Array<{ content: string }>]> = [];

vi.mock('@/engine/chatHistory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/chatHistory')>();
  return {
    ...actual,
    saveConversation: (id: string, messages: Array<{ content: string }>) => {
      writes.push([id, messages]);
      actual.saveConversation(id, messages as never);
    },
  };
});

function seed(lessonId: string, text: string): void {
  saveConversation(lessonId, [
    { id: `${lessonId}-1`, role: 'user', content: text, timestamp: Date.now() },
  ]);
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(useSettingsStore).mockImplementation(
    ((selector: (state: { isAIConnected: boolean }) => unknown) =>
      selector({ isAIConnected: true })) as never
  );
});

describe('SocraticChat conversation switching', () => {
  it('shows the new lesson history and keeps it stored', () => {
    seed('lesson-a', 'question about indexes');
    seed('lesson-b', 'question about vacuums');

    const { rerender } = render(<SocraticChat lessonId="lesson-a" />);
    expect(screen.getByText('question about indexes')).toBeInTheDocument();

    rerender(<SocraticChat lessonId="lesson-b" />);
    expect(screen.getByText('question about vacuums')).toBeInTheDocument();
    expect(screen.queryByText('question about indexes')).not.toBeInTheDocument();

    // The destination's stored transcript must survive the switch.
    expect(loadConversation('lesson-b').map((m) => m.content)).toEqual(['question about vacuums']);
    expect(loadConversation('lesson-a').map((m) => m.content)).toEqual(['question about indexes']);
  });

  it('clears the transcript when the next lesson has none', () => {
    seed('lesson-a', 'question about indexes');

    const { rerender } = render(<SocraticChat lessonId="lesson-a" />);
    expect(screen.getByText('question about indexes')).toBeInTheDocument();

    rerender(<SocraticChat lessonId="lesson-empty" />);
    expect(screen.queryByText('question about indexes')).not.toBeInTheDocument();
    expect(screen.getByText(/Ask me anything about this lesson/i)).toBeInTheDocument();
  });

  it('never writes the outgoing lesson transcript under the incoming lesson id', () => {
    seed('lesson-a', 'question about indexes');
    const { rerender } = render(<SocraticChat lessonId="lesson-a" />);
    writes.length = 0;

    rerender(<SocraticChat lessonId="lesson-b" />);

    // The persist effect runs on the lessonId change before the load effect's state
    // update lands. The final stored value is usually corrected by the next pass, so
    // asserting on localStorage alone would miss it — the write itself is the defect.
    const misplaced = writes.filter(
      ([id, messages]) => id === 'lesson-b' && messages.some((m) => m.content.includes('indexes'))
    );
    expect(misplaced).toEqual([]);
  });
});
