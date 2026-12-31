/**
 * SQL worker entry — runs learner SQL off the main thread so a pathological
 * query can be terminated on timeout (see sqlRuntime.runSqlIsolated). It calls
 * the SAME runSqlDirect the no-Worker fallback uses, so the paths cannot drift.
 */
import { runSqlDirect } from './sqlRuntime';

self.onmessage = async (e: MessageEvent<{ id: number; sql: string; seedSql?: string }>) => {
  const { id, sql, seedSql } = e.data;
  const result = await runSqlDirect(sql, seedSql);
  (self as unknown as Worker).postMessage({ id, out: result.out, err: result.err });
};
