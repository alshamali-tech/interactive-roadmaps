/**
 * LearningStatsPanel tests — the analytics journal finally has a reader.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LearningStatsPanel } from './LearningStatsPanel';
import { clearEvents, track } from '@/engine/analytics';
import { useProgressStore } from '@/engine/progress';
import { useStudyStore } from '@/engine/studyStore';

beforeEach(() => {
  localStorage.clear();
  clearEvents();
  useProgressStore.setState({ completedLessons: [] });
  useStudyStore.setState({ sessions: [], activeSessionId: null });
});

describe('LearningStatsPanel', () => {
  it('explains itself when nothing has been recorded yet', () => {
    render(<LearningStatsPanel />);

    expect(screen.getByText('Your learning stats')).toBeInTheDocument();
    expect(screen.getByText(/Nothing recorded yet/)).toBeInTheDocument();
    // The empty state must not offer a destructive action.
    expect(screen.queryByRole('button', { name: /Clear history/ })).not.toBeInTheDocument();
  });

  it('lists only events that actually happened, with counts', () => {
    track('lesson_completed', { lessonId: 'lesson-1' });
    track('lesson_completed', { lessonId: 'lesson-2' });
    track('course_saved', { lessons: 3 });

    render(<LearningStatsPanel />);

    expect(screen.getByText('Lessons completed')).toBeInTheDocument();
    expect(screen.getByText('Courses saved')).toBeInTheDocument();
    // Never recorded, so it must not appear as a zero row.
    expect(screen.queryByText('Interviews finished')).not.toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('summarises study chunks and lesson completion from their own stores', () => {
    useProgressStore.setState({ completedLessons: ['lesson-1', 'lesson-2'] });
    useStudyStore.setState({
      sessions: [
        {
          id: 'study-1',
          config: { topic: 'T', domain: 'Backend', level: 'Mid' },
          startedAt: Date.now(),
          lastActiveAt: Date.now(),
          chunkCount: 7,
          turns: [],
          weakSpots: [],
          done: false,
        },
      ],
      activeSessionId: null,
    });

    const { container } = render(<LearningStatsPanel />);

    expect(within(container).getByText('Lessons done')).toBeInTheDocument();
    // The "/ total" suffix is a nested span, so match on the dd's text content.
    const dd = Array.from(container.querySelectorAll('dd'));
    expect(dd[0]?.textContent).toMatch(/^2\s*\/\s*\d+$/);
    expect(screen.getByText('7')).toBeInTheDocument();
  });

  it('clearing the journal empties the table', async () => {
    track('tutor_message');
    render(<LearningStatsPanel />);

    await userEvent.click(screen.getByRole('button', { name: /Clear history/ }));

    expect(screen.getByText(/Nothing recorded yet/)).toBeInTheDocument();
    expect(screen.queryByText('Tutor messages')).not.toBeInTheDocument();
  });

  it('is labelled for assistive tech and hides bars from it', () => {
    track('widget_completed', { widget: 'sandbox' });
    const { container } = render(<LearningStatsPanel />);

    expect(screen.getByRole('region', { name: 'Your learning stats' })).toBeInTheDocument();
    // The decorative bars must not be announced as content.
    const bar = container.querySelector('[aria-hidden="true"]');
    expect(bar).toBeTruthy();
  });
});
