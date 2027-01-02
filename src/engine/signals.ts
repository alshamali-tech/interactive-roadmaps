/**
 * Widget-activity signals + rubric evidence — the local, provider-free record of
 * what a learner actually DID in a lesson, used by the capstone/project rubric.
 *
 * Three maps, all keyed `${lessonId}/${id}` and persisted in this browser only:
 *  - widgets: the strongest outcome ever seen for a widget (a fixed drill stays
 *    fixed even if the learner re-breaks the code afterwards), plus a run counter.
 *  - gates:   how many of a project's runnable acceptance gates the learner records
 *    as passing (self-reported — the site cannot run their repo).
 *  - attest:  timestamped self-attestations for deliverables the site cannot observe.
 *
 * Recorded by the widgets themselves (Sandbox run, Mutator all-tests-pass, TradeOff
 * justification submitted) when MarkdownRenderer hands them a lessonId. Nothing here
 * leaves the device on its own. Since backup bundle v2 the gates/attestations (and
 * widget outcomes) ARE included in an explicit Settings → Your Data export, because
 * they are recorded capstone work that should survive a device change; a shared
 * single-course file never carries them. A new device with no import starts empty.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type WidgetOutcome = 'run' | 'pass' | 'justified';

/** Stronger outcomes are sticky: a later weaker record never downgrades them. */
export const OUTCOME_RANK: Record<WidgetOutcome, number> = { run: 1, justified: 2, pass: 3 };

export interface WidgetSignal {
  outcome: WidgetOutcome;
  /** Epoch ms of the most recent record. */
  at: number;
  /** How many times this widget reported activity (monotonic). */
  runs: number;
}

export function signalKey(lessonId: string, id: string): string {
  return `${lessonId}/${id}`;
}

/** Pure: merge a new outcome into the previous signal (sticky best, runs++). */
export function mergeSignal(
  prev: WidgetSignal | undefined,
  outcome: WidgetOutcome,
  now: number
): WidgetSignal {
  const runs = (prev?.runs ?? 0) + 1;
  const best =
    prev && OUTCOME_RANK[prev.outcome] > OUTCOME_RANK[outcome] ? prev.outcome : outcome;
  return { outcome: best, at: now, runs };
}

/** Pure: keep the newest `cap` entries by `at` (bounds storage for generated courses). */
export function pruneOldest<T extends { at: number }>(
  map: Record<string, T>,
  cap: number
): Record<string, T> {
  const entries = Object.entries(map);
  if (entries.length <= cap) return map;
  entries.sort((a, b) => b[1].at - a[1].at);
  return Object.fromEntries(entries.slice(0, cap));
}

/** Pure: strip the `${lessonId}/` prefix, yielding a widgetId/criterionId-keyed view. */
export function scopedToLesson<T>(map: Record<string, T>, lessonId: string): Record<string, T> {
  const prefix = `${lessonId}/`;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(map)) {
    if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
  }
  return out;
}

const WIDGET_CAP = 4000;

interface SignalsState {
  widgets: Record<string, WidgetSignal>;
  gates: Record<string, number>;
  attest: Record<string, number>;
  record: (lessonId: string, widgetId: string, outcome: WidgetOutcome, now?: number) => void;
  setGates: (lessonId: string, criterionId: string, count: number, total: number) => void;
  setAttest: (lessonId: string, criterionId: string, on: boolean, now?: number) => void;
  resetLesson: (lessonId: string) => void;
  reset: () => void;
}

export const useSignalsStore = create<SignalsState>()(
  persist(
    (set) => ({
      widgets: {},
      gates: {},
      attest: {},
      record: (lessonId, widgetId, outcome, now = Date.now()) =>
        set((state) => {
          const key = signalKey(lessonId, widgetId);
          const merged = mergeSignal(state.widgets[key], outcome, now);
          return { widgets: pruneOldest({ ...state.widgets, [key]: merged }, WIDGET_CAP) };
        }),
      setGates: (lessonId, criterionId, count, total) =>
        set((state) => {
          const n = Number.isFinite(count) ? Math.max(0, Math.min(total, Math.floor(count))) : 0;
          return { gates: { ...state.gates, [signalKey(lessonId, criterionId)]: n } };
        }),
      setAttest: (lessonId, criterionId, on, now = Date.now()) =>
        set((state) => {
          const key = signalKey(lessonId, criterionId);
          const next = { ...state.attest };
          if (on) next[key] = now;
          else delete next[key];
          return { attest: next };
        }),
      resetLesson: (lessonId) =>
        set((state) => {
          const prefix = `${lessonId}/`;
          const drop = <T,>(m: Record<string, T>): Record<string, T> =>
            Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(prefix)));
          return {
            widgets: drop(state.widgets),
            gates: drop(state.gates),
            attest: drop(state.attest),
          };
        }),
      reset: () => set({ widgets: {}, gates: {}, attest: {} }),
    }),
    { name: 'interactive-roadmaps-signals' }
  )
);

/** Convenience for widgets: record an outcome without touching the store hook. */
export function recordSignal(
  lessonId: string,
  widgetId: string,
  outcome: WidgetOutcome
): void {
  useSignalsStore.getState().record(lessonId, widgetId, outcome);
}
