import { describe, it, expect, beforeEach } from 'vitest';
import {
  BOX_DAYS,
  MAX_BOX,
  dayNumber,
  nextSchedule,
  isDue,
  dueCards,
  useSrsStore,
} from './srs';

beforeEach(() => {
  useSrsStore.setState({ cards: {} });
  localStorage.clear();
});

describe('srs scheduling math', () => {
  it('a good grade walks the expanding ladder 1,3,7,16,35', () => {
    let box = 0;
    let day = 1; // enrolled due day (box 0)
    const dues = [day];
    for (let i = 0; i < 5; i++) {
      const r = nextSchedule(box, 'good', day);
      box = r.box;
      day = r.dueDay;
      dues.push(day);
    }
    expect(dues).toEqual([1, 4, 11, 27, 62, 97]);
  });

  it('again resets to box 0 (due tomorrow)', () => {
    expect(nextSchedule(3, 'again', 10)).toEqual({ box: 0, dueDay: 11 });
  });

  it('easy skips a box; good at the top box stays capped', () => {
    expect(nextSchedule(0, 'easy', 0)).toEqual({ box: 2, dueDay: 7 });
    expect(nextSchedule(MAX_BOX, 'good', 100)).toEqual({ box: MAX_BOX, dueDay: 100 + BOX_DAYS[MAX_BOX] });
    expect(nextSchedule(MAX_BOX, 'easy', 100).box).toBe(MAX_BOX);
  });

  it('isDue / dueCards select and order overdue cards', () => {
    const today = 100;
    const cards = {
      a: { lessonId: 'a', box: 0, dueDay: 98, addedDay: 90, reviews: 1 },
      b: { lessonId: 'b', box: 0, dueDay: 100, addedDay: 90, reviews: 1 },
      c: { lessonId: 'c', box: 0, dueDay: 101, addedDay: 90, reviews: 1 },
    };
    expect(isDue(cards.a, today)).toBe(true);
    expect(isDue(cards.c, today)).toBe(false);
    expect(dueCards(cards, today * 86_400_000).map((c) => c.lessonId)).toEqual(['a', 'b']);
  });
});

describe('srs store', () => {
  it('enroll is idempotent and schedules the first review tomorrow', () => {
    const now = 100 * 86_400_000;
    useSrsStore.getState().enroll('be-internet', now);
    useSrsStore.getState().enroll('be-internet', now + 5 * 86_400_000);
    const card = useSrsStore.getState().cards['be-internet'];
    expect(card.box).toBe(0);
    expect(card.dueDay).toBe(101); // not reset by the second enroll
  });

  it('grade advances the box and pushes the due day out', () => {
    const now = 100 * 86_400_000;
    useSrsStore.getState().enroll('x', now);
    useSrsStore.getState().grade('x', 'good', now);
    const card = useSrsStore.getState().cards['x'];
    expect(card.box).toBe(1);
    expect(card.dueDay).toBe(100 + BOX_DAYS[1]);
    expect(card.reviews).toBe(1);
  });

  it('dayNumber floors to the UTC day', () => {
    expect(dayNumber(0)).toBe(0);
    expect(dayNumber(86_400_000 - 1)).toBe(0);
    expect(dayNumber(86_400_000)).toBe(1);
  });
});
