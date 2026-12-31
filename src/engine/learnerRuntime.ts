/**
 * Isolated learner-code execution (security: same-origin key theft).
 *
 * THREAT: the sandbox and mutator run learner-typed JavaScript. Doing that with
 * `new Function` in the page origin lets the code read `localStorage` — where the
 * AI provider API keys live. A malicious "lesson input" (or a prompt-injected
 * generated lesson) could exfiltrate them.
 *
 * FIX: run the code in a dedicated Web Worker. A classic Worker has NO `window`,
 * NO `document` and NO `localStorage` — it cannot read the keys at all. It is a
 * separate global scope; the only channel back is the structured postMessage
 * result we ask for. As a bonus, an infinite loop can now be killed with
 * `worker.terminate()` on a timeout instead of freezing the page (the old
 * main-thread `new Function` had no escape).
 *
 * SINGLE SOURCE OF TRUTH: `runLearner` is a fully self-contained function (every
 * helper is nested, no module-scope references). The worker source is built from
 * `runLearner.toString()`, and the no-Worker fallback calls the SAME function —
 * so the two paths can never drift. `learnerRuntime.test.ts` pins the semantics.
 *
 * SCOPE NOTE: a Worker is same-origin, so it can still reach IndexedDB/caches.
 * Keys are in localStorage (settings.ts), which a Worker cannot touch — that is
 * the stated threat. Full cross-origin isolation (a sandboxed iframe on a separate
 * origin) plus a global CSP is the stronger follow-up; this removes the key-theft
 * vector now without a multi-page build or service-worker changes.
 */

export interface TestCaseResult {
  testCase: string;
  call: string;
  expected: string;
  actual: string;
  passed: boolean;
  error: string | null;
}

export type LearnerKind = 'sandbox' | 'mutator';

export interface LearnerPayload {
  processFunction?: string;
  input?: string;
  code?: string;
  testCases?: string[];
}

/**
 * Pure, self-contained executor. MUST NOT reference anything outside its own body
 * (it is serialized into a Worker via toString). Types are erased at build time.
 */
export function runLearner(
  kind: LearnerKind,
  payload: LearnerPayload
): { out: string; err: string | null } | TestCaseResult[] {
  if (kind === 'sandbox') {
    const processFunction = payload.processFunction;
    const inputVal = payload.input ?? '';
    if (!processFunction) return { out: inputVal, err: null };
    try {
      // eslint-disable-next-line no-new-func
      const executor = new Function(
        'input',
        '"use strict";\n' +
          processFunction +
          '\nif (typeof process !== "function") { throw new Error("Your code must define a function called process(input)"); }\nreturn process(input);'
      );
      const result = executor(inputVal);
      return { out: result == null ? '' : String(result), err: null };
    } catch (e) {
      return { out: '', err: e instanceof Error ? e.message : String(e) };
    }
  }

  // ── mutator ──
  const currentCode = payload.code ?? '';
  const testCases = payload.testCases ?? [];

  function parseTestCase(raw: string): { call: string; expected: string } | null {
    const arrowIndex = raw.lastIndexOf('=>');
    if (arrowIndex === -1) return null;
    const call = raw.slice(0, arrowIndex).trim();
    const expected = raw.slice(arrowIndex + 2).trim();
    if (!call || !expected) return null;
    return { call, expected };
  }

  function parseExpected(raw: string): unknown {
    const trimmed = raw.trim();
    if (trimmed === 'null') return null;
    if (trimmed === 'undefined') return undefined;
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      return trimmed.slice(1, -1);
    }
    try {
      // eslint-disable-next-line no-new-func
      return new Function('return (' + trimmed + ')')();
    } catch {
      return trimmed;
    }
  }

  function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (typeof a !== typeof b) return false;
    if (typeof a !== 'object') return false;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      return a.every((val, i) => deepEqual(val, (b as unknown[])[i]));
    }
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keysA = Object.keys(a as Record<string, unknown>);
    const keysB = Object.keys(b as Record<string, unknown>);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((key) =>
      deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    );
  }

  function formatValue(val: unknown): string {
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'string') return '"' + val + '"';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }

  const results: TestCaseResult[] = [];
  for (const rawTC of testCases) {
    const parsed = parseTestCase(rawTC);
    if (!parsed) {
      results.push({
        testCase: rawTC,
        call: rawTC,
        expected: '(unparseable)',
        actual: '',
        passed: false,
        error: 'Invalid test case format',
      });
      continue;
    }
    const call = parsed.call;
    const expected = parsed.expected;
    let actual: unknown = undefined;
    let error: string | null = null;
    try {
      const wrappedCode = '"use strict";\n' + currentCode + '\nreturn (' + call + ');';
      // eslint-disable-next-line no-new-func
      const fn = new Function(wrappedCode);
      actual = fn();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const expectedVal = parseExpected(expected);
    const passed = error === null && deepEqual(actual, expectedVal);
    results.push({
      testCase: rawTC,
      call,
      expected,
      actual: error ?? formatValue(actual),
      passed,
      error,
    });
  }
  return results;
}

// ─── Worker client ───────────────────────────────────────────────────────────

interface Pending {
  resolve: (value: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let workerUrl: string | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function buildWorkerSource(): string {
  // runLearner is self-contained, so its compiled text is valid standalone JS.
  return (
    'const run = ' +
    runLearner.toString() +
    ';\n' +
    'self.onmessage = function (e) {\n' +
    '  const d = e.data;\n' +
    '  try {\n' +
    '    self.postMessage({ id: d.id, ok: true, result: run(d.kind, d.payload) });\n' +
    '  } catch (err) {\n' +
    '    self.postMessage({ id: d.id, ok: false, error: String((err && err.message) || err) });\n' +
    '  }\n' +
    '};\n'
  );
}

function ensureWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null; // jsdom / SSR → caller falls back
  if (worker) return worker;
  try {
    const blob = new Blob([buildWorkerSource()], { type: 'text/javascript' });
    workerUrl = URL.createObjectURL(blob);
    worker = new Worker(workerUrl);
    worker.onmessage = (e: MessageEvent) => {
      const { id, ok, result, error } = e.data as {
        id: number;
        ok: boolean;
        result: unknown;
        error?: string;
      };
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      clearTimeout(p.timer);
      if (ok) p.resolve({ ok: true, result });
      else p.resolve({ ok: false, error: error ?? 'Worker error' });
    };
    worker.onerror = () => {
      // A broken worker must not strand pending calls; fail them and reset so the
      // next call rebuilds (or falls back).
      for (const [, p] of pending) {
        clearTimeout(p.timer);
        p.resolve({ ok: false, error: 'Worker crashed' });
      }
      pending.clear();
      terminateWorker();
    };
    return worker;
  } catch {
    terminateWorker();
    return null;
  }
}

function terminateWorker(): void {
  if (worker) {
    try {
      worker.terminate();
    } catch {
      /* ignore */
    }
    worker = null;
  }
  if (workerUrl) {
    try {
      URL.revokeObjectURL(workerUrl);
    } catch {
      /* ignore */
    }
    workerUrl = null;
  }
}

/**
 * Run learner code off the main thread. Resolves with { ok, result } or
 * { ok:false, error }. On timeout the worker is terminated (kills infinite loops)
 * and rebuilt on the next call. When no Worker exists (jsdom), the SAME runLearner
 * runs directly so tests exercise identical semantics.
 */
export function runIsolated(
  kind: LearnerKind,
  payload: LearnerPayload,
  timeoutMs: number
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const w = ensureWorker();
  if (!w) {
    try {
      return Promise.resolve({ ok: true, result: runLearner(kind, payload) });
    } catch (e) {
      return Promise.resolve({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      terminateWorker(); // kill a possible infinite loop; next call rebuilds
      resolve({ ok: false, error: 'Execution timed out — possible infinite loop. It was stopped safely.' });
    }, timeoutMs);
    pending.set(id, { resolve: resolve as (v: unknown) => void, timer });
    w.postMessage({ id, kind, payload });
  });
}

/** Sandbox convenience: maps a timeout/crash to the widget's { out, err } shape. */
export async function runSandboxIsolated(
  processFunction: string | undefined,
  input: string
): Promise<{ out: string; err: string | null }> {
  const r = await runIsolated('sandbox', { processFunction, input }, 4000);
  if (r.ok) return r.result as { out: string; err: string | null };
  return { out: '', err: r.error };
}

/** Mutator convenience: a timeout/crash fails every test with the same message. */
export async function runMutatorIsolated(
  code: string,
  testCases: string[]
): Promise<TestCaseResult[]> {
  const r = await runIsolated('mutator', { code, testCases }, 8000);
  if (r.ok) return r.result as TestCaseResult[];
  return testCases.map((raw) => {
    const arrow = raw.lastIndexOf('=>');
    return {
      testCase: raw,
      call: arrow === -1 ? raw : raw.slice(0, arrow).trim(),
      expected: arrow === -1 ? '(unparseable)' : raw.slice(arrow + 2).trim(),
      actual: '',
      passed: false,
      error: r.error,
    };
  });
}
