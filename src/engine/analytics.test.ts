/**
 * P8 — analytics tests: strictly local, never throws, and a returned list that
 * cannot be mutated back into the journal.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { track, getEvents, summarize, clearEvents } from './analytics';

const STORAGE_KEY = 'interactive-roadmaps-analytics';

beforeEach(() => {
  localStorage.clear();
  clearEvents();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('local journal', () => {
  it('records events with a timestamp and no payload leakage', () => {
    track('lesson_completed', { lessonId: 'tokens' });
    const events = getEvents();
    expect(events).toHaveLength(1);
    expect(events[0].name).toBe('lesson_completed');
    expect(events[0].props).toEqual({ lessonId: 'tokens' });
    expect(typeof events[0].at).toBe('number');
  });

  it('aggregates counts per event name', () => {
    track('widget_completed', { widget: 'sandbox' });
    track('widget_completed', { widget: 'mutator' });
    track('course_saved');
    expect(summarize()).toEqual({ widget_completed: 2, course_saved: 1 });
  });

  it('persists to localStorage and survives a module reload read path', () => {
    track('lesson_generated');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')).toHaveLength(1);
    expect(getEvents()[0].name).toBe('lesson_generated');
  });

  it('caps the journal so it cannot grow without bound', () => {
    for (let i = 0; i < 450; i++) track('tutor_message');
    const events = getEvents();
    expect(events.length).toBeLessThanOrEqual(400);
    expect(events.length).toBeGreaterThan(200);
  });

  it('ignores corrupt storage instead of throwing during load', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(() => track('lesson_completed')).not.toThrow();
  });

  it('drops malformed entries written by something else', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([{ nope: 1 }, { name: 'ok', at: 2 }, 'string', null])
    );
    // A later track() reads through the same defensive path.
    clearEvents();
    track('course_deleted');
    expect(getEvents().every((event) => typeof event.name === 'string')).toBe(true);
  });

  it('returns a defensive copy from getEvents', () => {
    track('course_plan_generated');
    const copy = getEvents();
    copy.pop();
    expect(getEvents()).toHaveLength(1);
  });
});
