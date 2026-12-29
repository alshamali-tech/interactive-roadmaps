import { describe, it, expect } from 'vitest';
import { formatDuration } from './duration';

describe('formatDuration', () => {
  it('keeps short spans in minutes', () => {
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(30)).toBe('30 min');
    expect(formatDuration(59)).toBe('59 min');
  });

  it('shows one decimal of hours under 10 h', () => {
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(90)).toBe('1.5 h');
    expect(formatDuration(570)).toBe('9.5 h');
  });

  it('rounds to whole hours between 10 h and 100 h', () => {
    // The Backend track total: 4422 min = 73.7 h -> "74 h", not "4422 min".
    expect(formatDuration(4422)).toBe('74 h');
    expect(formatDuration(600)).toBe('10 h');
  });

  it('switches to days past ~100 hours', () => {
    expect(formatDuration(6000)).toBe('4.2 d');
  });

  it('is defensive about bad input', () => {
    expect(formatDuration(-5)).toBe('0 min');
    expect(formatDuration(NaN)).toBe('0 min');
  });
});
