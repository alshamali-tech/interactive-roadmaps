/**
 * Real Python execution for sandbox labs (language: 'python').
 *
 * Engine: Pyodide — CPython compiled to WebAssembly. It runs entirely in the
 * browser, provider-free and offline. Like the JS learnerRuntime and the SQL
 * runner, the browser path executes in a dedicated module Worker with NO
 * `window`, `document` or `localStorage`, so learner code cannot read the AI
 * API keys held in this origin. A runaway loop is killed with terminate() on a
 * timeout instead of freezing the page.
 *
 * Supply chain (the lesson from the WebLLM fix): the Pyodide *loader* is a
 * pinned npm dependency bundled by Vite, and the runtime assets it needs
 * (pyodide.asm.mjs / .wasm, python_stdlib.zip, pyodide-lock.json) are vendored
 * into public/pyodide/ by scripts/gen-pyodide.mjs from the SAME installed
 * package — never fetched from a CDN at runtime. `packageBaseUrl` is pointed at
 * that local directory too, so even an accidental loadPackage() resolves
 * locally (and fails cleanly) rather than silently reaching a CDN. Only the
 * Python standard library is available; third-party wheels are intentionally
 * not vendored.
 *
 * Two execution paths, one definition of the work (`runPythonDirect`):
 *  - Browser: pythonWorker.ts (module Worker) so a pathological program can be
 *    terminated on timeout.
 *  - No-Worker fallback (Node/vitest, SSR): runPythonDirect on the main thread.
 */
import type { loadPyodide as LoadPyodideFn } from 'pyodide';

/** The loaded Pyodide instance type, derived from the loader (no name guessing). */
type Pyodide = Awaited<ReturnType<typeof LoadPyodideFn>>;
/** The globals-dict type runPython expects, derived from its own signature. */
type PyGlobals = NonNullable<NonNullable<Parameters<Pyodide['runPython']>[1]>['globals']>;

export interface PythonRunOutput {
  out: string;
  err: string | null;
}

/** True in Node (vitest): Pyodide resolves its assets from node_modules via fs. */
function isNodeEnv(): boolean {
  return (
    typeof process !== 'undefined' &&
    process.versions != null &&
    process.versions.node != null
  );
}

/** A PyProxy (opaque Python object handle) — detected structurally, not by name. */
interface PyProxyLike {
  destroy(): void;
}

let pyPromise: Promise<Pyodide> | null = null;

/**
 * Lazy, memoized Pyodide init. The ~13.5 MB of local assets load only on the
 * first Python run, so opening a lesson that has no Python lab costs nothing.
 */
async function getPyodide(): Promise<Pyodide> {
  if (!pyPromise) {
    pyPromise = (async () => {
      const { loadPyodide } = await import('pyodide');
      if (isNodeEnv()) {
        // Node: point indexURL at the installed package directory (fs reads).
        const { createRequire } = await import('node:module');
        const { dirname, sep } = await import('node:path');
        const req = createRequire(import.meta.url);
        const indexURL = dirname(req.resolve('pyodide/package.json')) + sep;
        return loadPyodide({ indexURL, packageBaseUrl: indexURL });
      }
      // Browser: the vendored local assets (scripts/gen-pyodide.mjs). No CDN.
      const base =
        (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      const indexURL = `${base}pyodide/`;
      return loadPyodide({ indexURL, packageBaseUrl: indexURL });
    })();
  }
  return pyPromise;
}

/**
 * The REPL step, written in Python and executed INSIDE CPython.
 *
 * Why not repr() the value returned by runPython? Pyodide converts a Python
 * float with an integral value to a JS number, and js2python turns an integral
 * JS number back into a Python *int* — so `sum([...])/4` came back as `44`
 * instead of CPython's `44.0`. Formatting must happen on the Python side, where
 * the type is still known. This mirrors what the REPL does: exec every statement
 * but the last, and if the last is an expression, eval it and repr it.
 *
 * Verified against real CPython: 1+1 -> '2', sum([36,54,45,41])/4 -> '44.0',
 * [1,2,3] -> '[1, 2, 3]', print('hello') -> 'hello' (no extra value line),
 * `x = 2` -> '' , 1/0 -> ZeroDivisionError, fresh dict -> NameError on reuse.
 */
const RUNNER_SRC = `
import ast as _ast
def __academy_run(code, g):
    tree = _ast.parse(code, mode="exec")
    last = None
    if tree.body and isinstance(tree.body[-1], _ast.Expr):
        last = tree.body.pop()
    if tree.body:
        exec(compile(tree, "<lab>", "exec"), g)
    if last is None:
        return ""
    value = eval(compile(_ast.Expression(last.value), "<lab>", "eval"), g)
    return "" if value is None else repr(value)
__academy_run
`;

type RunnerFn = ((code: string, globals: PyGlobals) => string) & PyProxyLike;
let runnerPromise: Promise<RunnerFn> | null = null;

/** The bootstrap runs once per Pyodide instance (it only defines a function). */
async function getRunner(): Promise<RunnerFn> {
  if (!runnerPromise) {
    runnerPromise = (async () => {
      const py = await getPyodide();
      return py.runPython(RUNNER_SRC) as RunnerFn;
    })();
  }
  return runnerPromise;
}

/**
 * Pure formatter: join captured stdout with the optional last-expression repr.
 * Exported for unit tests. A trailing newline on stdout is trimmed so the join
 * is clean; the result repr (when present) goes on its own line, REPL-style.
 */
export function formatPythonOutput(stdout: string, resultText: string): string {
  const parts: string[] = [];
  if (stdout) parts.push(stdout.replace(/\n$/, ''));
  if (resultText) parts.push(resultText);
  return parts.join('\n');
}

/** Append a batched stdout chunk, ensuring exactly one trailing newline. */
function appendChunk(acc: string, s: string): string {
  acc += s;
  if (s.length > 0 && !s.endsWith('\n')) acc += '\n';
  return acc;
}

/**
 * Run learner Python against a FRESH globals dict (per-run isolation, like the
 * SQL runner's fresh database). Returns captured stdout plus the last
 * expression's repr, or a friendly error. Never throws.
 */
export async function runPythonDirect(code: string): Promise<PythonRunOutput> {
  const trimmed = code.trim();
  if (!trimmed) return { out: '', err: null };

  let py: Pyodide;
  let run: RunnerFn;
  try {
    py = await getPyodide();
    run = await getRunner();
  } catch (e) {
    return { out: '', err: e instanceof Error ? e.message : String(e) };
  }

  let stdout = '';
  let stderr = '';
  py.setStdout({ batched: (s: string) => { stdout = appendChunk(stdout, s); } });
  py.setStderr({ batched: (s: string) => { stderr = appendChunk(stderr, s); } });

  // Fresh globals per run: no state leaks between executions. CPython auto-adds
  // __builtins__ to a bare dict, so print/len/repr work without extra setup.
  const globals = py.toPy({}) as PyGlobals;
  try {
    // repr happens in Python (see RUNNER_SRC), so floats keep their '.0' and
    // containers keep their Python repr. The returned value is a plain string.
    const resultText = run(trimmed, globals);
    const out = formatPythonOutput(stdout + stderr, resultText);
    return { out, err: null };
  } catch (e) {
    // Pyodide raises a PythonError whose message carries the traceback.
    return { out: stdout, err: e instanceof Error ? e.message : String(e) };
  } finally {
    globals.destroy();
  }
}

// ── Worker isolation (browser) ───────────────────────────────────────────────

// Generous: the FIRST run also pays Pyodide init (local asset load + wasm
// compile). Later runs are fast. A runaway loop is terminated after this window.
const PYTHON_TIMEOUT_MS = 20000;
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<
  number,
  { resolve: (v: PythonRunOutput) => void; timer: ReturnType<typeof setTimeout> }
>();

function failAllPending(message: string): void {
  for (const [, p] of pending) {
    clearTimeout(p.timer);
    p.resolve({ out: '', err: message });
  }
  pending.clear();
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; out: string; err: string | null }>) => {
      const { id, out, err } = e.data;
      const p = pending.get(id);
      if (p) {
        clearTimeout(p.timer);
        pending.delete(id);
        p.resolve({ out, err });
      }
    };
    worker.onerror = () => {
      failAllPending('The Python worker failed to start.');
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

/**
 * Isolated Python execution. Mirrors learnerRuntime / sqlRuntime: a Worker in
 * the browser (so a runaway program is terminated on timeout), the same
 * runPythonDirect elsewhere.
 */
export function runPythonIsolated(code: string): Promise<PythonRunOutput> {
  if (typeof Worker === 'undefined') {
    return runPythonDirect(code);
  }
  return new Promise<PythonRunOutput>((resolve) => {
    let w: Worker;
    try {
      w = getWorker();
    } catch {
      // Worker construction can throw (blocked by CSP, etc.) — fall back.
      void runPythonDirect(code).then(resolve);
      return;
    }
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      // Kill the whole worker: a wasm program cannot be interrupted mid-run.
      w.terminate();
      worker = null;
      const msg = 'Python run timed out (20s). Simplify the program or check for an infinite loop.';
      failAllPending(msg);
      resolve({ out: '', err: msg });
    }, PYTHON_TIMEOUT_MS);
    pending.set(id, { resolve, timer });
    w.postMessage({ id, code });
  });
}
