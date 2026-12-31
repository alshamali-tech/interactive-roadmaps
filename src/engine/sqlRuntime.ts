/**
 * Real SQL execution for sandbox labs (language: 'sql').
 *
 * Engine: sql.js — SQLite compiled to WebAssembly. It runs entirely in the
 * browser, provider-free and offline. Because it is a wasm sandbox it has NO
 * access to the DOM, `window`, or `localStorage`, so a learner's query cannot
 * read the AI API keys (the threat the JS learnerRuntime worker addresses).
 *
 * Two execution paths, one definition of the work (`runSqlDirect`):
 *  - Browser: a dedicated module Worker (sqlWorker.ts) so a pathological query
 *    (e.g. an unbounded recursive CTE) can be killed with terminate() on a
 *    timeout instead of freezing the page.
 *  - No-Worker fallback (jsdom tests, SSR): runSqlDirect on the main thread.
 *
 * The wasm binary is bundled as a local asset (`?url`) — never fetched from a
 * CDN at runtime — so the code that executes is the code audited at install.
 */
import type { Database, QueryExecResult, SqlJsStatic } from 'sql.js';

export interface SqlRunOutput {
  out: string;
  err: string | null;
}

/** True in Node (vitest): sql.js resolves its wasm from node_modules via fs. */
function isNodeEnv(): boolean {
  return (
    typeof process !== 'undefined' &&
    process.versions != null &&
    process.versions.node != null
  );
}

let sqlPromise: Promise<SqlJsStatic> | null = null;

/** Lazy, memoized sql.js init. The package (and wasm) load only on first SQL run. */
async function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const initSqlJs = (await import('sql.js')).default;
      if (isNodeEnv()) {
        // Node: sql.js reads dist/sql-wasm.wasm from its own package directory.
        return initSqlJs();
      }
      // Browser: point locateFile at the Vite-emitted local asset (no CDN).
      const wasmUrl = (await import('sql.js/dist/sql-wasm.wasm?url')).default;
      return initSqlJs({ locateFile: () => wasmUrl });
    })();
  }
  return sqlPromise;
}

/** Format one result set as a fixed-width text table (deterministic, monospace). */
function formatTable(result: QueryExecResult): string {
  const { columns, values } = result;
  const cells = values.map((row) => row.map((v) => (v == null ? 'NULL' : String(v))));
  const widths = columns.map((c, i) =>
    Math.max(c.length, ...cells.map((row) => (row[i] ?? '').length), 1)
  );
  const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.length));
  const header = columns.map((c, i) => pad(c, widths[i])).join(' | ');
  const sep = widths.map((w) => '-'.repeat(w)).join('-+-');
  const body = cells.map((row) => row.map((v, i) => pad(v, widths[i])).join(' | '));
  return [header, sep, ...body].join('\n');
}

/**
 * Pure formatter over sql.js exec output. Exported for unit tests.
 * SELECT result sets render as tables; statements that change rows but return
 * no result set report the affected-row count.
 */
export function formatSqlResults(results: QueryExecResult[], rowsModified: number): string {
  if (results.length === 0) {
    return rowsModified > 0
      ? `${rowsModified} row(s) affected.`
      : 'Statement executed. No rows returned.';
  }
  const blocks = results.map((r) => `${formatTable(r)}\n(${r.values.length} rows)`);
  return blocks.join('\n\n');
}

/**
 * Run seed SQL (schema + data) then the learner's SQL against a fresh in-memory
 * database. Returns the formatted output, or a friendly error. Never throws.
 */
export async function runSqlDirect(sql: string, seedSql?: string): Promise<SqlRunOutput> {
  let db: Database | null = null;
  try {
    const SQL = await getSql();
    db = new SQL.Database();
    if (seedSql && seedSql.trim()) db.run(seedSql);
    const trimmed = sql.trim();
    if (!trimmed) return { out: '', err: null };
    const results = db.exec(trimmed);
    const rowsModified = db.getRowsModified();
    return { out: formatSqlResults(results, rowsModified), err: null };
  } catch (e) {
    return { out: '', err: e instanceof Error ? e.message : String(e) };
  } finally {
    db?.close();
  }
}

// ── Worker isolation (browser) ───────────────────────────────────────────────

const SQL_TIMEOUT_MS = 5000;
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<
  number,
  { resolve: (v: SqlRunOutput) => void; timer: ReturnType<typeof setTimeout> }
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
    worker = new Worker(new URL('./sqlWorker.ts', import.meta.url), { type: 'module' });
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
      failAllPending('The SQL worker failed to start.');
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

/**
 * Isolated SQL execution. Mirrors learnerRuntime: a Worker in the browser (so a
 * runaway query is terminated on timeout), the same runSqlDirect elsewhere.
 */
export function runSqlIsolated(sql: string, seedSql?: string): Promise<SqlRunOutput> {
  if (typeof Worker === 'undefined') {
    return runSqlDirect(sql, seedSql);
  }
  return new Promise<SqlRunOutput>((resolve) => {
    let w: Worker;
    try {
      w = getWorker();
    } catch {
      // Worker construction can throw (blocked by CSP, etc.) — fall back.
      void runSqlDirect(sql, seedSql).then(resolve);
      return;
    }
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      // Kill the whole worker: a wasm query cannot be interrupted mid-statement.
      w.terminate();
      worker = null;
      failAllPending('Query timed out (5s). Add a LIMIT or simplify the query.');
      resolve({ out: '', err: 'Query timed out (5s). Add a LIMIT or simplify the query.' });
    }, SQL_TIMEOUT_MS);
    pending.set(id, { resolve, timer });
    w.postMessage({ id, sql, seedSql });
  });
}
