/**
 * Shared word-count semantics — the definition both the staged pipeline budget and
 * the study-session chunk cap now depend on.
 */
import { describe, it, expect } from 'vitest';
import { countWords, stripMarkdown } from './wordStats';

describe('stripMarkdown', () => {
  it('keeps link text but drops markup, fences and headings', () => {
    const text = '## Title\nSee [the docs](https://example.com) for `tokens` and more.\n';
    expect(stripMarkdown(text)).toBe('Title See the docs for and more.');
  });

  it('removes fenced code entirely rather than leaving its words behind', () => {
    expect(stripMarkdown('Prose.\n\n```python\nx = compute(y)\n```\n')).toBe('Prose.');
  });

  it('drops html comments and tags but keeps the text between them', () => {
    expect(stripMarkdown('<!-- internal -->before <span>shown</span> after')).toBe(
      'before shown after'
    );
  });

  it('collapses list markers, blockquotes and table pipes to plain prose', () => {
    expect(stripMarkdown('- one\n> two\n| three |')).toBe('one two three');
  });

  it('returns an empty string when there is nothing but syntax', () => {
    expect(stripMarkdown('---\n\n```\nnope\n```\n')).toBe('');
  });
});

describe('countWords', () => {
  it('excludes code from the word count', () => {
    const withCode = 'Prose words here.\n\n```python\n' + 'x = 1\n'.repeat(50) + '```\n';
    expect(countWords(withCode)).toBe(3);
  });

  it('counts runs of whitespace as one separator', () => {
    expect(countWords('one two  three')).toBe(3);
  });

  it('ignores empty and punctuation-only input', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   ')).toBe(0);
    expect(countWords('--- ... !!!')).toBe(0);
  });

  it('counts a hyphenated or numeric token as one word', () => {
    expect(countWords('zero-copy 42')).toBe(2);
  });
});
