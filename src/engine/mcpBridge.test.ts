/**
 * MCP bridge client tests. fetch is stubbed throughout; nothing contacts a port.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  probeBridge,
  listDrafts,
  fetchDraftLessons,
  previewCourseId,
  isDraftPreview,
  BridgeError,
  DEFAULT_BRIDGE_URL,
} from './mcpBridge';

const validLesson = {
  id: 'lesson-1',
  title: 'Index Selectivity',
  metadata: { difficulty: 'intermediate', estimatedMinutes: 8, tags: ['sql'], version: '1.0.0' },
  prerequisites: [],
  content: { markdown: '## Why indexes\n\nBody copy.', widgets: [] },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('probeBridge', () => {
  it('reports reachability and the draft count', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, drafts: 3 }));
    expect(await probeBridge()).toEqual({ reachable: true, drafts: 3 });
    expect(fetchMock.mock.calls[0][0]).toBe(`${DEFAULT_BRIDGE_URL}/health`);
  });

  it('reports unreachable instead of throwing when the port is closed', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await probeBridge()).toEqual({ reachable: false, drafts: 0 });
  });

  it('abandons a hanging bridge after the timeout', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
        })
    );

    const probe = probeBridge();
    await vi.advanceTimersByTimeAsync(1600);
    await expect(probe).resolves.toEqual({ reachable: false, drafts: 0 });
    vi.useRealTimers();
  });
});

describe('listDrafts', () => {
  it('returns the draft summaries', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ drafts: [{ id: 'alpha', bytes: 100, mtime: 1 }] })
    );
    expect(await listDrafts()).toEqual([{ id: 'alpha', bytes: 100, mtime: 1 }]);
  });

  it('treats a malformed payload as empty rather than crashing the panel', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ drafts: null }));
    expect(await listDrafts()).toEqual([]);
  });

  it('surfaces a non-2xx response as BridgeError', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 500));
    await expect(listDrafts()).rejects.toThrow(BridgeError);
  });
});

describe('fetchDraftLessons', () => {
  it('accepts schema-valid lessons and returns parsed data', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ draftId: 'alpha', lessons: [validLesson] }));
    const lessons = await fetchDraftLessons('alpha');
    expect(lessons).toHaveLength(1);
    expect(lessons[0].metadata.estimatedMinutes).toBe(8);
  });

  it('rejects a lesson that would break the reader', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        draftId: 'alpha',
        lessons: [{ id: 'x', title: 'No content field' }],
      })
    );
    await expect(fetchDraftLessons('alpha')).rejects.toThrow(/not valid/);
  });

  it('reports every invalid lesson, not just the first', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        draftId: 'alpha',
        lessons: [{ id: 'a' }, { id: 'b' }],
      })
    );
    const message = await fetchDraftLessons('alpha').catch((error: Error) => error.message);
    expect(message).toContain('lesson 1');
    expect(message).toContain('lesson 2');
  });

  it('refuses an empty draft instead of saving a course with no lessons', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ draftId: 'alpha', lessons: [] }));
    await expect(fetchDraftLessons('alpha')).rejects.toThrow(/no lessons to preview/);
  });

  it('passes the bridge error field through', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ draftId: 'alpha', error: 'unterminated array', lessons: [] }));
    await expect(fetchDraftLessons('alpha')).rejects.toThrow('unterminated array');
  });

  it('encodes the draft id so a separator cannot break the route', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ draftId: 'x', lessons: [validLesson] }));
    await fetchDraftLessons('a/b');
    expect(fetchMock.mock.calls[0][0]).toBe(`${DEFAULT_BRIDGE_URL}/drafts/a%2Fb`);
  });
});

describe('preview identity', () => {
  it('derives a stable id so re-previewing upserts instead of duplicating', () => {
    const id = previewCourseId('alpha');
    expect(id).toBe('draft-preview:alpha');
    expect(previewCourseId('alpha')).toBe(id);
    expect(isDraftPreview(id)).toBe(true);
    expect(isDraftPreview('custom-1700000000000')).toBe(false);
  });
});
