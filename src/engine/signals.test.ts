/**
 * Widget-activity signals: pure helpers + the persisted store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  mergeSignal,
  pruneOldest,
  scopedToLesson,
  signalKey,
  useSignalsStore,
  recordSignal,
} from './signals';

describe('pure signal helpers', () => {
  it('mergeSignal keeps the strongest outcome and counts runs', () => {
    let s = mergeSignal(undefined, 'run', 1);
    expect(s).toEqual({ outcome: 'run', at: 1, runs: 1 });
    s = mergeSignal(s, 'pass', 2);
    expect(s.outcome).toBe('pass');
    expect(s.runs).toBe(2);
    // a later weaker record never downgrades a pass
    s = mergeSignal(s, 'run', 3);
    expect(s.outcome).toBe('pass');
    expect(s.runs).toBe(3);
    expect(s.at).toBe(3);
  });

  it('pruneOldest keeps the newest entries by at', () => {
    const m = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`k${i}`, { at: i, runs: 1, outcome: 'run' as const }])
    );
    const p = pruneOldest(m, 4);
    expect(Object.keys(p).sort()).toEqual(['k6', 'k7', 'k8', 'k9']);
    expect(pruneOldest(m, 20)).toBe(m); // no-op under cap
  });

  it('scopedToLesson strips the lesson prefix', () => {
    const m = {
      'be-proj-crud/w1': { outcome: 'pass' },
      'be-proj-crud/w2': { outcome: 'run' },
      'be-proj-auth/w1': { outcome: 'run' },
    };
    expect(scopedToLesson(m, 'be-proj-crud')).toEqual({
      w1: { outcome: 'pass' },
      w2: { outcome: 'run' },
    });
    expect(signalKey('L', 'w')).toBe('L/w');
  });
});

describe('signals store', () => {
  beforeEach(() => useSignalsStore.getState().reset());

  it('records and merges widget outcomes', () => {
    recordSignal('L', 'w', 'run');
    recordSignal('L', 'w', 'pass');
    recordSignal('L', 'w', 'run');
    const sig = useSignalsStore.getState().widgets['L/w'];
    expect(sig.outcome).toBe('pass');
    expect(sig.runs).toBe(3);
  });

  it('setGates clamps to [0, total] and floors fractions', () => {
    const { setGates } = useSignalsStore.getState();
    setGates('L', 'correctness', 99, 12);
    expect(useSignalsStore.getState().gates['L/correctness']).toBe(12);
    setGates('L', 'correctness', -3, 12);
    expect(useSignalsStore.getState().gates['L/correctness']).toBe(0);
    setGates('L', 'correctness', 7.9, 12);
    expect(useSignalsStore.getState().gates['L/correctness']).toBe(7);
  });

  it('setAttest toggles presence', () => {
    const { setAttest } = useSignalsStore.getState();
    setAttest('L', 'tests', true);
    expect(useSignalsStore.getState().attest['L/tests']).toBeTypeOf('number');
    setAttest('L', 'tests', false);
    expect(useSignalsStore.getState().attest['L/tests']).toBeUndefined();
  });

  it('resetLesson clears only that lesson across all three maps', () => {
    const s = useSignalsStore.getState();
    s.record('A', 'w', 'pass');
    s.record('B', 'w', 'run');
    s.setGates('A', 'correctness', 5, 12);
    s.setGates('B', 'correctness', 6, 12);
    s.setAttest('A', 'tests', true);
    s.setAttest('B', 'tests', true);
    useSignalsStore.getState().resetLesson('A');
    const after = useSignalsStore.getState();
    expect(after.widgets['A/w']).toBeUndefined();
    expect(after.gates['A/correctness']).toBeUndefined();
    expect(after.attest['A/tests']).toBeUndefined();
    expect(after.widgets['B/w']).toBeDefined();
    expect(after.gates['B/correctness']).toBe(6);
    expect(after.attest['B/tests']).toBeTypeOf('number');
  });
});
