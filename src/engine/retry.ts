/**
 * One retry/abort implementation for the whole engine.
 *
 * There were three: `courseGenerator.withRetry` (fixed 500 ms, and it **retried an
 * AbortError like any other failure**, so cancelling burned every attempt), and
 * separate `throwIfAborted`/`delay` copies in `diagramGenerator` and `stagePipeline`
 * that differed only in their error message. Aborts, backoff and jitter should not be
 * something each caller re-derives — and getting it wrong is invisible in tests,
 * because a mocked AI call never aborts mid-flight.
 */

export interface RetryOptions {
  /** Additional attempts after the first. `2` means up to three calls total. */
  retries: number;
  /** Cancelled calls propagate immediately instead of being retried. */
  signal?: AbortSignal;
  /** First backoff step; doubles per attempt, capped by maxDelayMs. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Prefix for the warn line, e.g. "plan" or "lesson-3". */
  label?: string;
  /** Message used for the synthetic AbortError when the signal is already raised. */
  abortMessage?: string;
  /**
   * Return true to stop retrying and rethrow immediately — e.g. a configuration
   * error that will fail identically on every attempt.
   */
  isFatal?: (error: unknown) => boolean;
}

const DEFAULT_BASE_DELAY = 500;
const DEFAULT_MAX_DELAY = 4000;

export function throwIfAborted(signal?: AbortSignal, message = 'Operation aborted.'): void {
  if (signal?.aborted) throw new DOMException(message, 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'AbortError'
  );
}

/** Abort-aware sleep: rejects the moment the signal fires instead of waiting it out. */
export function delay(ms: number, signal?: AbortSignal, message = 'Operation aborted.'): Promise<void> {
  throwIfAborted(signal, message);
  if (ms <= 0) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException(message, 'AbortError'));
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Runs `fn` with exponential backoff. Aborts and fatal errors propagate without
 * further attempts; anything else is retried up to `retries` times.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions
): Promise<T> {
  const {
    retries,
    signal,
    baseDelayMs = DEFAULT_BASE_DELAY,
    maxDelayMs = DEFAULT_MAX_DELAY,
    label = 'operation',
    abortMessage = `${label} aborted.`,
    isFatal,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    throwIfAborted(signal, abortMessage);

    try {
      return await fn(attempt);
    } catch (error) {
      // A cancelled user action is not a transient failure worth retrying.
      if (isAbortError(error)) throw error;
      if (isFatal?.(error)) throw error;

      lastError = error;
      console.warn(
        `[retry] ${label} failed (attempt ${attempt + 1}/${retries + 1}):`,
        error instanceof Error ? error.message : error
      );

      if (attempt < retries) {
        const backoff = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
        await delay(backoff, signal, abortMessage);
      }
    }
  }

  throw lastError;
}
