import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  extractContentFromText,
  extractContentFromUrl,
  MAX_SOURCE_CHARS,
} from '@/engine/extractor';

describe('extractor', () => {
  describe('extractContentFromText', () => {
    it('throws an error if text is under 100 characters', async () => {
      const shortText = 'This is too short';

      await expect(extractContentFromText(shortText)).rejects.toThrow(
        'Text is too short to generate a meaningful course.'
      );
    });

    it('returns the text when it is at least 100 characters', async () => {
      const validText = 'A'.repeat(100);

      const result = await extractContentFromText(validText);

      expect(result).toBe(validText);
    });

    it('truncates text to 15000 characters', async () => {
      const longText = 'A'.repeat(20000);

      const result = await extractContentFromText(longText);

      expect(result.length).toBe(15000);
    });

    it('trims whitespace before checking length', async () => {
      const textWithWhitespace = '   ' + 'A'.repeat(97) + '   ';

      await expect(extractContentFromText(textWithWhitespace)).rejects.toThrow(
        'Text is too short to generate a meaningful course.'
      );
    });

    it('accepts text that is exactly 100 characters after trimming', async () => {
      const textWithWhitespace = '   ' + 'A'.repeat(100) + '   ';

      const result = await extractContentFromText(textWithWhitespace);

      expect(result.length).toBe(100);
    });
  });

  describe('extractContentFromUrl', () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
      vi.stubGlobal('fetch', fetchMock);
      fetchMock.mockReset();
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    /** A fetch that stays pending until its signal aborts, like a slow reader. */
    function pendingFetch(): void {
      fetchMock.mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError'))
            );
          })
      );
    }

    it('rejects an invalid URL without making a request', async () => {
      await expect(extractContentFromUrl('not a url')).rejects.toThrow('Invalid URL format.');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does not start a request when the caller has already cancelled', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        extractContentFromUrl('https://example.com', controller.signal)
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('aborts the in-flight request when the caller cancels', async () => {
      pendingFetch();
      const controller = new AbortController();
      const promise = extractContentFromUrl('https://example.com', controller.signal);
      const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });

      controller.abort();
      await assertion;
      // The request itself was cancelled, not merely ignored afterwards.
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    });

    it('gives up on a hanging reader instead of spinning forever', async () => {
      vi.useFakeTimers();
      pendingFetch();

      const promise = extractContentFromUrl('https://example.com');
      const assertion = expect(promise).rejects.toThrow(/did not respond within 30s/);

      await vi.advanceTimersByTimeAsync(30000);
      await assertion;
    });

    it('reports a non-ok response as a scraper problem', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 403 });
      await expect(extractContentFromUrl('https://example.com')).rejects.toThrow(
        /blocking scrapers.*403/
      );
    });

    it('strips reader metadata and caps the source at MAX_SOURCE_CHARS', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        text: async () => `Title: Something\nURL: https://example.com\n\n${'A'.repeat(20000)}`,
      });

      const result = await extractContentFromUrl('https://example.com');
      expect(result.length).toBe(MAX_SOURCE_CHARS);
      expect(result.startsWith('Title:')).toBe(false);
    });

    it('rejects a page that yields almost no text', async () => {
      fetchMock.mockResolvedValue({ ok: true, text: async () => 'Too short' });
      await expect(extractContentFromUrl('https://example.com')).rejects.toThrow(
        'Extracted text is too short. The page might be empty or protected.'
      );
    });
  });
});
