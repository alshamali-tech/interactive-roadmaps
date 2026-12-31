/**
 * Real SQL execution tests — these run actual SQLite (sql.js wasm) in Node, not
 * a mock. Expected result sets were computed against SQLite first, so the
 * assertions pin real engine behaviour (filtering, ordering, aggregation,
 * affected-row counts, error surfacing).
 */
import { describe, it, expect } from 'vitest';
import { runSqlDirect, formatSqlResults } from './sqlRuntime';

const SEED = `
CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT, age INTEGER);
INSERT INTO users VALUES (1,'Ada',36),(2,'Linus',54),(3,'Grace',45),(4,'Alan',41);
`;

describe('sqlRuntime (real SQLite via sql.js)', () => {
  it('runs a filtered, ordered SELECT against seeded data', async () => {
    const { out, err } = await runSqlDirect(
      'SELECT name, age FROM users WHERE age > 40 ORDER BY age DESC',
      SEED
    );
    expect(err).toBeNull();
    expect(out).toContain('Linus');
    expect(out).toContain('54');
    expect(out).toContain('Grace');
    expect(out).toContain('Alan');
    expect(out).not.toContain('Ada'); // age 36 is filtered out
    expect(out).toContain('(3 rows)');
    // ORDER BY age DESC: Linus (54) appears before Grace (45).
    expect(out.indexOf('Linus')).toBeLessThan(out.indexOf('Grace'));
  });

  it('computes aggregates', async () => {
    const { out, err } = await runSqlDirect(
      'SELECT count(*) AS n, avg(age) AS avg_age FROM users',
      SEED
    );
    expect(err).toBeNull();
    expect(out).toContain('avg_age');
    expect(out).toContain('44'); // (36+54+45+41)/4 = 44.0
    expect(out).toContain('(1 rows)');
  });

  it('surfaces a syntax error instead of throwing', async () => {
    const { out, err } = await runSqlDirect('SELECT FROM WHERE', SEED);
    expect(err).toBeTruthy();
    expect(out).toBe('');
  });

  it('reports affected rows for a write statement', async () => {
    const { out, err } = await runSqlDirect(
      'UPDATE users SET age = age + 1 WHERE age > 40',
      SEED
    );
    expect(err).toBeNull();
    expect(out).toContain('3 row(s) affected'); // 54, 45, 41 are > 40
  });

  it('treats empty input as a no-op', async () => {
    const { out, err } = await runSqlDirect('   ', SEED);
    expect(err).toBeNull();
    expect(out).toBe('');
  });

  it('isolates each run (a fresh database per call)', async () => {
    await runSqlDirect('DROP TABLE users', SEED);
    // The next run re-seeds, so the table exists again — no leaked state.
    const { out, err } = await runSqlDirect('SELECT count(*) AS n FROM users', SEED);
    expect(err).toBeNull();
    expect(out).toContain('4');
  });

  it('formatSqlResults renders a result set as a table', () => {
    const s = formatSqlResults([{ columns: ['a', 'b'], values: [[1, 2], [3, 4]] }], 0);
    expect(s).toContain('a');
    expect(s).toContain('(2 rows)');
  });
});
