/**
 * Client for the MCP drafts bridge (mcp-server/bridge.mjs).
 *
 * Lets the running app preview content an agent has drafted but not yet promoted.
 * Everything here degrades to "bridge unavailable": the panel that uses it must be
 * hidden, never shown as an error, because the bridge is an optional dev tool.
 */
import { GeneratedLessonSchema, type GeneratedLesson } from './generatorSchema';

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:8787';

export interface DraftSummary {
  id: string;
  bytes: number;
  mtime: number;
}

export interface BridgeProbe {
  reachable: boolean;
  drafts: number;
}

export class BridgeError extends Error {}

/**
 * Requests the bridge with a hard timeout. Without it a half-open socket or a stopped
 * server can leave the course library spinner running indefinitely.
 */
async function request<T>(base: string, path: string, timeoutMs = 1500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${base}${path}`, { signal: controller.signal });
    if (!response.ok) {
      throw new BridgeError(`bridge responded ${response.status} for ${path}`);
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof BridgeError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new BridgeError(`bridge timed out after ${timeoutMs}ms`);
    }
    throw new BridgeError(
      error instanceof Error ? error.message : 'bridge is not reachable'
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Cheap reachability check used to decide whether to render the panel at all. */
export async function probeBridge(base = DEFAULT_BRIDGE_URL): Promise<BridgeProbe> {
  try {
    const health = await request<{ ok: boolean; drafts: number }>(base, '/health');
    return { reachable: health.ok === true, drafts: Number(health.drafts) || 0 };
  } catch {
    return { reachable: false, drafts: 0 };
  }
}

export async function listDrafts(base = DEFAULT_BRIDGE_URL): Promise<DraftSummary[]> {
  const payload = await request<{ drafts: DraftSummary[] }>(base, '/drafts');
  return Array.isArray(payload.drafts) ? payload.drafts : [];
}

/**
 * Fetches one draft and validates every lesson with the real schema.
 *
 * Validation is not cosmetic here: the payload comes from a file an agent wrote, and it is
 * about to be stored as a course the learner can open. A lesson that fails
 * GeneratedLessonSchema would render as a broken page instead of being rejected now.
 */
export async function fetchDraftLessons(
  draftId: string,
  base = DEFAULT_BRIDGE_URL
): Promise<GeneratedLesson[]> {
  const payload = await request<{ draftId: string; lessons?: unknown; error?: string }>(
    base,
    `/drafts/${encodeURIComponent(draftId)}`
  );

  if (payload.error) {
    throw new BridgeError(payload.error);
  }
  if (!Array.isArray(payload.lessons)) {
    throw new BridgeError(`draft "${draftId}" returned no lessons array`);
  }
  if (payload.lessons.length === 0) {
    throw new BridgeError(`draft "${draftId}" has no lessons to preview`);
  }

  const lessons: GeneratedLesson[] = [];
  const failures: string[] = [];

  payload.lessons.forEach((candidate, index) => {
    const result = GeneratedLessonSchema.safeParse(candidate);
    if (result.success) {
      lessons.push(result.data);
    } else {
      failures.push(
        `lesson ${index + 1}: ${result.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'} — ${issue.message}`)
          .join('; ')}`
      );
    }
  });

  if (failures.length > 0) {
    throw new BridgeError(`draft "${draftId}" is not valid: ${failures.join(' | ')}`);
  }

  return lessons;
}

/**
 * Marks a preview course so re-previewing the same draft reopens it instead of
 * piling up duplicates in My Courses.
 */
export const DRAFT_PREVIEW_PREFIX = 'draft-preview:';

export function previewCourseId(draftId: string): string {
  return `${DRAFT_PREVIEW_PREFIX}${draftId}`;
}

export function isDraftPreview(courseId: string): boolean {
  return courseId.startsWith(DRAFT_PREVIEW_PREFIX);
}
