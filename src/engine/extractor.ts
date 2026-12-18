/**
 * URL/Text Extraction Service
 * 
 * Fetches clean, readable text from user-provided URLs or raw text inputs,
 * bypassing CORS restrictions using Jina AI's reader API.
 */

/**
 * Source cap shared by both entry points. Exported so the UI can say when a document
 * was cut down instead of silently generating a course from its first quarter.
 */
export const MAX_SOURCE_CHARS = 15000;

/** Reader requests are given this long before they are treated as a failure. */
const EXTRACT_TIMEOUT_MS = 30000;

/**
 * Extracts clean markdown content from a URL using Jina AI's reader API.
 *
 * Note the privacy shape: the URL goes to r.jina.ai, a third party, so the page can
 * be read past CORS. Nothing is sent to this app's own servers — there are none.
 *
 * @param url - The URL to extract content from
 * @param signal - Caller cancellation; honoured during the fetch, not just after it
 * @returns Promise<string> - Clean markdown text, truncated to MAX_SOURCE_CHARS
 * @throws Error - If URL is invalid, request fails, times out, or content is too short
 */
export async function extractContentFromUrl(url: string, signal?: AbortSignal): Promise<string> {
  // An already-cancelled call must not start a request: addEventListener on an
  // aborted signal never fires, so the fetch would run to completion regardless.
  if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');

  // Basic URL validation
  try {
    new URL(url);
  } catch {
    throw new Error('Invalid URL format.');
  }

  const jinaUrl = `https://r.jina.ai/${url}`;

  // Without a timeout a hanging reader request left the page on "Reading content…"
  // forever, and the caller's signal was only checked after the fetch resolved.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, EXTRACT_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });

  let text: string;
  try {
    const response = await fetch(jinaUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Return-Format': 'markdown',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Failed to extract content. The site might be blocking scrapers. (Status: ${response.status})`);
    }

    text = await response.text();
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');
    if (timedOut) {
      throw new Error(
        `The reader service did not respond within ${EXTRACT_TIMEOUT_MS / 1000}s. Try again, or paste the text instead.`,
        { cause: error }
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }

  // Jina sometimes includes metadata at the top. We'll do a basic cleanup.
  // Look for the first actual heading or paragraph.
  const cleanText = text.replace(/^(Title:.*\n|URL:.*\n|Content:.*\n)+/i, '');

  if (cleanText.length < 100) {
    throw new Error('Extracted text is too short. The page might be empty or protected.');
  }

  return cleanText.slice(0, MAX_SOURCE_CHARS);
}

/**
 * Validates and truncates raw text input.
 * 
 * @param text - The raw text to process
 * @returns Promise<string> - Text truncated to MAX_SOURCE_CHARS
 * @throws Error - If text is too short
 */
export async function extractContentFromText(text: string): Promise<string> {
  const trimmedText = text.trim();
  if (trimmedText.length < 100) {
    throw new Error('Text is too short to generate a meaningful course.');
  }
  return trimmedText.slice(0, MAX_SOURCE_CHARS);
}
