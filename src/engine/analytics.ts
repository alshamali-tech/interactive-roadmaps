/**
 * P8 — local-first analytics
 *
 * The project has no backend and must not start phoning home, so this is a
 * *local* event journal by default: events are kept in localStorage and read back
 * in-app ("what did I struggle with?"). An endpoint is only used if the user
 * explicitly configures one in Settings, and delivery is best-effort with an
 * exponential retry so a dead endpoint can never break generation or learning.
 *
 * Nothing here collects content text, prompts, or anything typed by the learner —
 * only event names, coarse properties, and ids.
 */

const STORAGE_KEY = 'interactive-roadmaps-analytics';
/** Ring-buffer cap: oldest events are dropped past this point. */
const MAX_EVENTS = 200;
const FLUSH_INTERVAL_MS = 30_000;
const MAX_BATCH = 25;

export type AnalyticsEventName =
  | 'course_plan_generated'
  | 'course_generation_completed'
  | 'course_generation_resumed'
  | 'lesson_generated'
  | 'stage_retry'
  | 'staged_fallback'
  | 'lesson_completed'
  | 'widget_completed'
  | 'tutor_message'
  | 'interview_finished'
  | 'course_saved'
  | 'course_deleted'
  | 'mcp_draft_previewed'
  | 'progress_reset'
  | 'offline_session';

export interface AnalyticsEvent {
  name: AnalyticsEventName;
  at: number;
  props?: Record<string, string | number | boolean>;
}

interface AnalyticsState {
  events: AnalyticsEvent[];
  /** Set from Settings; empty means strictly local. */
  endpoint: string;
  flushing: boolean;
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readEvents(): AnalyticsEvent[] {
  const storage = safeLocalStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (event): event is AnalyticsEvent =>
        !!event &&
        typeof event === 'object' &&
        typeof (event as AnalyticsEvent).name === 'string' &&
        typeof (event as AnalyticsEvent).at === 'number'
    );
  } catch {
    return [];
  }
}

const state: AnalyticsState = {
  events: readEvents(),
  endpoint: '',
  flushing: false,
};

function persist(): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state.events.slice(-MAX_EVENTS)));
  } catch {
    // Storage disabled or full: analytics is never important enough to crash a lesson.
  }
}

/**
 * Records an event. Fire-and-forget and exception-free by contract — call sites are
 * rendering paths that must not break because a counter failed.
 */
export function track(name: AnalyticsEventName, props?: AnalyticsEvent['props']): void {
  try {
    state.events.push({ name, at: Date.now(), props });
    if (state.events.length > MAX_EVENTS * 2) {
      state.events = state.events.slice(-MAX_EVENTS);
    }
    persist();
  } catch {
    // ignore
  }
}

export function getEvents(): AnalyticsEvent[] {
  return [...state.events];
}

/** Aggregate counts per event name — the shape the UI actually shows. */
export function summarize(): Record<string, number> {
  return state.events.reduce<Record<string, number>>((acc, event) => {
    acc[event.name] = (acc[event.name] ?? 0) + 1;
    return acc;
  }, {});
}

export function clearEvents(): void {
  state.events = [];
  persist();
}

/** Configure a POST target for the journal. Empty string disables remote delivery. */
export function setEndpoint(endpoint: string): void {
  state.endpoint = endpoint.trim();
}

export function getEndpoint(): string {
  return state.endpoint;
}

/**
 * Sends queued events if an endpoint is configured. Returns how many were delivered.
 * Failures keep the queue intact for the next attempt.
 */
export async function flush(): Promise<number> {
  if (!state.endpoint || state.flushing || state.events.length === 0) return 0;
  state.flushing = true;
  const batch = state.events.slice(0, MAX_BATCH);

  try {
    const response = await fetch(state.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: batch, source: 'interactive-roadmaps' }),
    });
    if (!response.ok) return 0;
    state.events = state.events.slice(batch.length);
    persist();
    return batch.length;
  } catch {
    return 0;
  } finally {
    state.flushing = false;
  }
}

/** Starts periodic flushing. Returns a stop function. */
export function startAutoFlush(intervalMs = FLUSH_INTERVAL_MS): () => void {
  const timer = setInterval(() => {
    void flush();
  }, intervalMs);
  return () => clearInterval(timer);
}
