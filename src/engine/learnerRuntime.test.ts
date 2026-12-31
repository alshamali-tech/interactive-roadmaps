/**
 * Learner-runtime semantics + isolation mechanism.
 *
 * These pin the EXACT behaviour the sandbox/mutator had before execution moved
 * into a Worker, and prove the serialized worker source actually runs in a fresh
 * scope (the core risk of the toString approach). In jsdom there is no Worker, so
 * runIsolated exercises the direct fallback; the fake-self test below exercises
 * the same source the real Worker would run.
 */
import { describe, it, expect } from 'vitest';
import {
  runLearner,
  runIsolated,
  runSandboxIsolated,
  runMutatorIsolated,
  type TestCaseResult,
} from './learnerRuntime';

describe('runLearner — sandbox', () => {
  it('passes input through when there is no processFunction', () => {
    expect(runLearner('sandbox', { input: 'hello' })).toEqual({ out: 'hello', err: null });
  });

  it('runs a process(input) function', () => {
    const pf = 'function process(input){ return input.toUpperCase(); }';
    expect(runLearner('sandbox', { processFunction: pf, input: 'abc' })).toEqual({
      out: 'ABC',
      err: null,
    });
  });

  it('stringifies a non-string result and maps null to empty', () => {
    expect(runLearner('sandbox', { processFunction: 'function process(){return 42;}', input: '' }))
      .toEqual({ out: '42', err: null });
    expect(runLearner('sandbox', { processFunction: 'function process(){return null;}', input: '' }))
      .toEqual({ out: '', err: null });
  });

  it('reports a thrown error and a missing process function', () => {
    const thrown = runLearner('sandbox', { processFunction: 'function process(){throw new Error("boom");}', input: '' });
    expect(thrown).toEqual({ out: '', err: 'boom' });
    const missing = runLearner('sandbox', { processFunction: 'const x = 1;', input: '' }) as { err: string };
    expect(missing.err).toMatch(/must define a function called process/);
  });
});

describe('runLearner — mutator', () => {
  const cases = ['add(2, 3) => 5', 'add(1, 1) => 2'];

  it('fails the broken subtraction and passes the fixed addition', () => {
    const broken = runLearner('mutator', { code: 'function add(a,b){return a-b;}', testCases: cases }) as TestCaseResult[];
    expect(broken.map((r) => r.passed)).toEqual([false, false]);
    expect(broken[0].actual).toBe('-1');
    const fixed = runLearner('mutator', { code: 'function add(a,b){return a+b;}', testCases: cases }) as TestCaseResult[];
    expect(fixed.map((r) => r.passed)).toEqual([true, true]);
  });

  it('deep-compares object/array literals and flags unparseable cases', () => {
    const r = runLearner('mutator', {
      code: 'function pair(){return {a:1,b:[2,3]};}',
      testCases: ['pair() => {a:1,b:[2,3]}', 'not a test case'],
    }) as TestCaseResult[];
    expect(r[0].passed).toBe(true);
    expect(r[1].passed).toBe(false);
    expect(r[1].error).toBe('Invalid test case format');
  });

  it('captures a thrown error per test', () => {
    const r = runLearner('mutator', { code: 'function f(){throw new Error("nope");}', testCases: ['f() => 1'] }) as TestCaseResult[];
    expect(r[0].passed).toBe(false);
    expect(r[0].error).toBe('nope');
  });
});

describe('isolation mechanism', () => {
  it('runIsolated falls back to the same runLearner when no Worker exists (jsdom)', async () => {
    const r = await runIsolated('sandbox', { processFunction: 'function process(i){return i+"!";}', input: 'hi' }, 1000);
    expect(r).toEqual({ ok: true, result: { out: 'hi!', err: null } });
  });

  it('the serialized worker source runs in a fresh scope and answers messages', () => {
    // Rebuild exactly what the real Worker is given, then drive it with a fake
    // `self`. This proves runLearner.toString() is valid standalone JS and the
    // onmessage wiring returns the right shape — the heart of the isolation fix.
    const src =
      'const run = ' + runLearner.toString() + ';\n' +
      'self.onmessage = function (e) {\n' +
      '  const d = e.data;\n' +
      '  try { self.postMessage({ id: d.id, ok: true, result: run(d.kind, d.payload) }); }\n' +
      '  catch (err) { self.postMessage({ id: d.id, ok: false, error: String((err && err.message) || err) }); }\n' +
      '};\n';
    const out: unknown[] = [];
    const fakeSelf: { onmessage?: (e: { data: unknown }) => void; postMessage: (m: unknown) => void } = {
      postMessage: (m) => out.push(m),
    };
    // eslint-disable-next-line no-new-func
    new Function('self', src)(fakeSelf);
    fakeSelf.onmessage!({ data: { id: 7, kind: 'mutator', payload: { code: 'function add(a,b){return a+b;}', testCases: ['add(2,3)=>5'] } } });
    expect(out).toHaveLength(1);
    const msg = out[0] as { id: number; ok: boolean; result: TestCaseResult[] };
    expect(msg.id).toBe(7);
    expect(msg.ok).toBe(true);
    expect(msg.result[0].passed).toBe(true);
  });

  it('wrappers map results to the widget shapes', async () => {
    expect(await runSandboxIsolated('function process(i){return i;}', 'x')).toEqual({ out: 'x', err: null });
    const m = await runMutatorIsolated('function add(a,b){return a+b;}', ['add(2,3)=>5']);
    expect(m[0].passed).toBe(true);
  });
});
