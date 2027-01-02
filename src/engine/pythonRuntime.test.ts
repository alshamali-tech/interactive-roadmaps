// @vitest-environment node
/**
 * Real Python execution tests — these run actual CPython (Pyodide wasm) in Node,
 * not a mock. Expected stdout / repr values were computed against CPython first,
 * so the assertions pin real engine behaviour (print capture, last-expression
 * repr, error surfacing, per-run isolation). The Node environment annotation
 * forces Pyodide's Node asset-loading path (fs reads from node_modules), avoiding
 * jsdom interference. Each test gets a generous timeout because the FIRST call
 * also pays Pyodide init (~13.5 MB of local assets + wasm compile).
 */
import { describe, it, expect } from 'vitest';
import { runPythonDirect, formatPythonOutput } from './pythonRuntime';

const T = 30000;

describe('pythonRuntime (real CPython via Pyodide)', () => {
  it('captures stdout from print', async () => {
    const { out, err } = await runPythonDirect("print('hello')");
    expect(err).toBeNull();
    expect(out).toContain('hello');
  }, T);

  it('shows the last expression value (REPL-style)', async () => {
    const { out, err } = await runPythonDirect('1 + 1');
    expect(err).toBeNull();
    expect(out).toContain('2');
  }, T);

  it('computes a float aggregate', async () => {
    const { out, err } = await runPythonDirect('sum([36, 54, 45, 41]) / 4');
    expect(err).toBeNull();
    expect(out).toContain('44.0'); // (36+54+45+41)/4 = 44.0
  }, T);

  it('renders a list repr', async () => {
    const { out, err } = await runPythonDirect('[1, 2, 3]');
    expect(err).toBeNull();
    expect(out).toContain('[1, 2, 3]');
  }, T);

  it('surfaces a Python error instead of throwing', async () => {
    const { err } = await runPythonDirect('1 / 0');
    expect(err).toBeTruthy();
    expect(err).toContain('ZeroDivisionError');
  }, T);

  it('isolates each run (fresh globals per call)', async () => {
    await runPythonDirect('secret = 42');
    // The next run gets a fresh dict, so `secret` is gone — no leaked state.
    const { err } = await runPythonDirect('print(secret)');
    expect(err).toBeTruthy();
    expect(err).toContain('NameError');
  }, T);

  it('treats empty input as a no-op', async () => {
    const { out, err } = await runPythonDirect('   ');
    expect(err).toBeNull();
    expect(out).toBe('');
  }, T);

  it('formatPythonOutput joins stdout and the result repr', () => {
    expect(formatPythonOutput('a\n', '2')).toBe('a\n2');
    expect(formatPythonOutput('', '2')).toBe('2');
    expect(formatPythonOutput('a\n', '')).toBe('a');
    expect(formatPythonOutput('', '')).toBe('');
  });
});
