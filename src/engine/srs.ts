/**
 * Spaced-repetition queue (Leitner boxes) for authored lessons.
 *
 * Completing a lesson enrolls it for review; the app then resurfaces it on an
 * expanding schedule (1, 3, 7, 16, 35 days) so retrieval happens just before
 * forgetting. Self-graded: Again resets to box 0, Good advances one box, Easy
 * skips one. Pure scheduling math + a persisted store; the Review page renders it.
 *
 * Distinct from Prof. Stack's weak-spot re-tests (those are concept phrases inside
 * a tutoring session, scheduled by session count); this is whole-lesson review by
 * calendar day. Both are provider-free and stay in this browser.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Days until the next review at each box (index = box). */
export const BOX_DAYS = [1, 3, 7, 16, 35] as const;
export const MAX_BOX = BOX_DAYS.length - 1;

export type Grade = 'again' | 'good' | 'easy';

export interface SrsCard {
  lessonId: string;
  box: number;
  /** Epoch-day number when this card is next due. */
  dueDay: number;
  addedDay: number;
  lastReviewedDay?: number;
  reviews: number;
}

export function dayNumber(ts: number): number {
  return Math.floor(ts / 86_400_000);
}

/**
 * Current epoch-day. Quantized to whole days, so it is stable across re-renders
 * within a day — the same reason `dueCards` reads the clock internally rather than
 * taking it from the caller. Lives here (the time domain) so pages do not call the
 * impure `Date.now()` directly in render.
 */
export function todayNumber(now = Date.now()): number {
  return dayNumber(now);
}

/** Pure: the next box + due day for a grade at a given box/day. */
export function nextSchedule(
  box: number,
  grade: Grade,
  today: number
): { box: number; dueDay: number } {
  let nb: number;
  if (grade === 'again') nb = 0;
  else if (grade === 'good') nb = Math.min(box + 1, MAX_BOX);
  else nb = Math.min(box + 2, MAX_BOX);
  return { box: nb, dueDay: today + BOX_DAYS[nb] };
}

export function isDue(card: SrsCard, today: number): boolean {
  return card.dueDay <= today;
}

interface SrsState {
  cards: Record<string, SrsCard>;
  /** Enroll a lesson (idempotent — re-completing does not reset an existing card). */
  enroll: (lessonId: string, now?: number) => void;
  grade: (lessonId: string, grade: Grade, now?: number) => void;
  remove: (lessonId: string) => void;
  reset: () => void;
}

export const useSrsStore = create<SrsState>()(
  persist(
    (set) => ({
      cards: {},
      enroll: (lessonId, now = Date.now()) =>
        set((state) => {
          if (state.cards[lessonId]) return state;
          const today = dayNumber(now);
          return {
            cards: {
              ...state.cards,
              [lessonId]: { lessonId, box: 0, dueDay: today + BOX_DAYS[0], addedDay: today, reviews: 0 },
            },
          };
        }),
      grade: (lessonId, g, now = Date.now()) =>
        set((state) => {
          const card = state.cards[lessonId];
          if (!card) return state;
          const today = dayNumber(now);
          const { box, dueDay } = nextSchedule(card.box, g, today);
          return {
            cards: {
              ...state.cards,
              [lessonId]: { ...card, box, dueDay, lastReviewedDay: today, reviews: card.reviews + 1 },
            },
          };
        }),
      remove: (lessonId) =>
        set((state) => {
          const next = { ...state.cards };
          delete next[lessonId];
          return { cards: next };
        }),
      reset: () => set({ cards: {} }),
    }),
    { name: 'interactive-roadmaps-srs' }
  )
);

/** Due cards sorted most-overdue first (stable for the Review page). */
export function dueCards(cards: Record<string, SrsCard>, now = Date.now()): SrsCard[] {
  const today = dayNumber(now);
  return Object.values(cards)
    .filter((c) => isDue(c, today))
    .sort((a, b) => a.dueDay - b.dueDay || (a.lessonId < b.lessonId ? -1 : 1));
}
