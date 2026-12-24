/**
 * retry.ts tests — the guarantees each caller now depends on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { withRetry, delay, isAbortError, throwIfAborted } from './retry';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('withRetry', () => {
  it('returns on the first success without extra calls', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    await expect(withRetry(fn, { retries: 2, label: 'x' })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries transient failures and reports the attempt index', async () => {
    const attempts: number[] = [];
    const fn = vi.fn(async (attempt: number) => {
      attempts.push(attempt);
      if (attempt < 2) throw new Error(`boom ${attempt}`);
      return 'recovered';
    });

    // Capture before advancing: awaiting first would deadlock the fake timers.
    const run = withRetry(fn, { retries: 3, label: 'lesson', baseDelayMs: 10 });
    await vi.runAllTimersAsync();

    await expect(run).resolves.toBe('recovered');
    expect(attempts).toEqual([0, 1, 2]);
  });

  it('throws the last error once retries are exhausted', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('always'));
    const promise = withRetry(fn, { retries: 1, label: 'plan', baseDelayMs: 10 });
    // Attach the rejection handler BEFORE flushing timers. The promise rejects
    // during the flush; with no handler attached yet, that window is an
    // unhandled rejection — Vitest reports it even though the test later passes.
    const assertion = expect(promise).rejects.toThrow('always');
    await vi.runAllTimersAsync();
    await assertion;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('does NOT retry an abort — the old implementation did', async () => {
    const abort = new DOMException('stopped', 'AbortError');
    const fn = vi.fn().mockRejectedValue(abort);

    await expect(withRetry(fn, { retries: 3, label: 'plan' })).rejects.toBe(abort);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('stops before the first attempt when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const fn = vi.fn();

    await expect(
      withRetry(fn, { retries: 2, signal: controller.signal, label: 'plan' })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('stops waiting mid-backoff when the signal fires', async () => {
    const controller = new AbortController();
    const fn = vi.fn().mockRejectedValue(new Error('transient'));
    const promise = withRetry(fn, {
      retries: 2,
      signal: controller.signal,
      label: 'lesson',
      baseDelayMs: 5000,
    });

    await vi.advanceTimersByTimeAsync(10);
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('honours isFatal to skip pointless retries', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('No AI provider configured.'));
    await expect(
      withRetry(fn, {
        retries: 5,
        label: 'plan',
        isFatal: (error) => String(error).includes('No AI provider'),
      })
    ).rejects.toThrow(/No AI provider/);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('caps exponential growth at maxDelayMs', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('slow failure'));
    const promise = withRetry(fn, {
      retries: 4,
      label: 'plan',
      baseDelayMs: 1000,
      maxDelayMs: 1500,
    });

    // If the cap were ignored this would need 1000+2000+4000+8000 ms.
    // Handler attached before advancing — same unhandled-rejection window as
    // the exhaustion test above.
    const assertion = expect(promise).rejects.toThrow('slow failure');
    await vi.advanceTimersByTimeAsync(7000);
    await assertion;
    expect(fn).toHaveBeenCalledTimes(5);
  });
});

describe('helpers', () => {
  it('throwIfAborted uses the AbortError name', () => {
    const controller = new AbortController();
    expect(() => throwIfAborted(controller.signal)).not.toThrow();
    controller.abort();
    expect(() => throwIfAborted(controller.signal, 'nope')).toThrow(/nope/);
  });

  it('resolves a non-positive delay immediately', async () => {
    await expect(delay(0)).resolves.toBeUndefined();
  });

  it('identifies abort errors from DOMException shapes', () => {
    expect(isAbortError(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isAbortError(new Error('x'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});
