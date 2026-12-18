/**
 * Shared text measurement for prose budgets.
 *
 * Two engine modules need the same number — stageContext tracks a generated
 * course against a word target, studySession checks a tutor chunk against its
 * cap — and they used to carry separate `countWords` implementations that
 * disagreed about whether a code block costs words. One definition here so
 * "words" means the same thing across the product.
 */

/**
 * Reduces markdown to plain words: fenced and inline code removed entirely (a
 * code sample should not eat the prose budget), markup characters dropped, link
 * text kept over URLs.
 */
export function stripMarkdown(text: string): string {
  return (
    text
      // fenced code blocks
      .replace(/```[\s\S]*?```/g, ' ')
      // inline code
      .replace(/`[^`\n]*`/g, ' ')
      // images then links -> keep the label
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      // html comments and tags
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      // headings, emphasis, blockquotes, list markers, tables, rules
      .replace(/^#{1,6}\s+/gm, ' ')
      .replace(/^\s*>\s?/gm, ' ')
      .replace(/^\s*[-*+]\s+/gm, ' ')
      .replace(/^\s*\d+\.\s+/gm, ' ')
      .replace(/\|/g, ' ')
      .replace(/^\s*[-:]{3,}\s*$/gm, ' ')
      .replace(/[*_~]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Counts words in prose, ignoring markdown syntax and code. */
export function countWords(text: string): number {
  return stripMarkdown(text)
    .split(/\s+/)
    .filter((word) => word.replace(/[^A-Za-z0-9]/g, '').length > 0).length;
}
