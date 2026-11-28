/**
 * P8 — analytics tests: strictly local by default, never throws, never loses
 * events on a failed delivery.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  track,
  getEvents,
  summarize,
  clearEvents,
  setEndpoint,
  getEndpoint,
  flush,
  startAutoFlush,
} from './analytics';

const STORAGE_KEY = 'interactive-roadmaps-analytics';

beforeEach(() => {
  localStorage.clear();
  clearEvents();
  setEndpoint('');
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

describe('remote delivery (opt-in only)', () => {
  it('does nothing and issues no request when no endpoint is configured', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    track('lesson_completed');
    expect(await flush()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getEvents()).toHaveLength(1);
  });

  it('posts the queue and clears only what it delivered', async () => {
    setEndpoint('https://example.invalid/collect');
    track('lesson_completed', { lessonId: 'a' });
    track('course_saved');

    const calls: RequestInit[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      calls.push(init ?? {});
      return new Response('{}', { status: 200 });
    });

    expect(await flush()).toBe(2);
    expect(getEvents()).toHaveLength(0);
    const body = JSON.parse(String(calls[0].body)) as {
      events: unknown[];
      source: string;
    };
    expect(body.events).toHaveLength(2);
    expect(body.source).toBe('interactive-roadmaps');
  });

  it('keeps events when delivery fails so nothing is silently lost', async () => {
    setEndpoint('https://example.invalid/collect');
    track('staged_fallback');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 503 }));

    expect(await flush()).toBe(0);
    expect(getEvents()).toHaveLength(1);
  });

  it('keeps events when the network throws', async () => {
    setEndpoint('https://example.invalid/collect');
    track('offline_session');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(flush()).resolves.toBe(0);
    expect(getEvents()).toHaveLength(1);
  });

  it('never rejects even when storage is unavailable', async () => {
    setEndpoint('https://example.invalid/collect');
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('quota');
    };
    track('lesson_completed');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(flush()).resolves.toBeLessThanOrEqual(1);
    Storage.prototype.setItem = original;
  });
});

describe('auto flush', () => {
  it('flushes on an interval and stops when cancelled', async () => {
    vi.useFakeTimers();
    setEndpoint('https://example.invalid/collect');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    track('widget_completed');
    const stop = startAutoFlush(1000);

    await vi.advanceTimersByTimeAsync(1000);
    expect(getEvents()).toHaveLength(0);

    track('widget_completed');
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(getEvents()).toHaveLength(1);
  });
});

describe('endpoint accessors', () => {
  it('round-trips the configured value and defaults to empty', () => {
    expect(getEndpoint()).toBe('');
    setEndpoint('  https://example.invalid/x  ');
    expect(getEndpoint()).toBe('https://example.invalid/x');
  });
});
