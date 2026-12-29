import { describe, it, expect, beforeEach } from 'vitest';
import { useProgressStore } from './progress';

// These tests exercise the REAL shipped graph. The legacy demo lessons
// (lesson-1/2/3) were removed with the placeholder tracks, so they now use
// backend lessons whose prerequisites are known: be-internet has none, and
// be-hosting recommends be-internet + be-dns-domains.
describe('Progress Store', () => {
  beforeEach(() => {
    useProgressStore.setState({ completedLessons: [] });
  });

  it('initial state has no completed lessons', () => {
    const { completedLessons } = useProgressStore.getState();
    expect(completedLessons).toEqual([]);
  });

  it('markComplete adds a lesson ID', () => {
    const { markComplete } = useProgressStore.getState();
    markComplete('be-internet');
    const { completedLessons } = useProgressStore.getState();
    expect(completedLessons).toContain('be-internet');
  });

  it('markComplete does not duplicate lesson IDs', () => {
    const { markComplete } = useProgressStore.getState();
    markComplete('be-internet');
    markComplete('be-internet');
    expect(useProgressStore.getState().completedLessons).toHaveLength(1);
  });

  it('getLessonStatus returns available for lessons with no prerequisites', () => {
    const { getLessonStatus } = useProgressStore.getState();
    expect(getLessonStatus('be-internet')).toBe('available');
  });

  it('getLessonStatus never locks: unmet prerequisites stay available (open curriculum)', () => {
    const { getLessonStatus } = useProgressStore.getState();
    // be-hosting recommends be-internet + be-dns-domains, but prerequisites are
    // recommendations, not gates — a senior engineer can open any lesson directly.
    expect(getLessonStatus('be-hosting')).toBe('available');
  });

  it('getPrereqGap lists unmet prerequisites as advice, not locks', () => {
    const { getPrereqGap, markComplete } = useProgressStore.getState();
    expect(getPrereqGap('be-hosting')).toContain('be-internet');
    expect(getPrereqGap('be-hosting')).toContain('be-dns-domains');
    markComplete('be-internet');
    markComplete('be-dns-domains');
    expect(useProgressStore.getState().getPrereqGap('be-hosting')).toEqual([]);
  });

  it('getLessonStatus returns available when all prerequisites are met', () => {
    const { markComplete, getLessonStatus } = useProgressStore.getState();
    markComplete('be-internet');
    markComplete('be-dns-domains');
    expect(getLessonStatus('be-hosting')).toBe('available');
  });

  it('getLessonStatus returns completed for completed lessons', () => {
    const { markComplete, getLessonStatus } = useProgressStore.getState();
    markComplete('be-internet');
    expect(getLessonStatus('be-internet')).toBe('completed');
  });
});
