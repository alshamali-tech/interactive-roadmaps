/**
 * Conversation Persistence Layer
 *
 * Stores chat history per-lesson in localStorage so the user's
 * conversation with the AI Tutor survives page refresh and
 * navigation between lessons.
 *
 * Key scheme: `sea-chat-{lessonId}`
 * Cap: 50 messages per lesson to prevent unbounded growth.
 */

const STORAGE_KEY_PREFIX = 'sea-chat-';
const MAX_STORED_MESSAGES = 50;

export interface MessageMetadata {
  // Interview mode metadata
  score?: number; // 1-5 scale
  feedback?: {
    strengths?: string;
    improvements?: string;
    correct?: boolean;
    followUp?: string;
  };
  // Challenge mode metadata
  correct?: boolean;
  explanation?: string;
  // Final evaluation (interview mode)
  overallScore?: number;
  strongestAreas?: string[];
  areasForImprovement?: string[];
  recommendedTopics?: string[];
  hiringRecommendation?: string;
  justification?: string;
  isFinalEvaluation?: boolean;
  /**
   * Marks a system-role message that is a *notice for the learner* (an error, a warning)
   * rather than the persona prompt. The transcript hides system prompts but must keep
   * showing these — otherwise a failed request renders nothing at all.
   */
  notice?: boolean;
}

export interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  metadata?: MessageMetadata;
}

/**
 * Load conversation history for a lesson.
 * Returns empty array on any failure (corrupt data, unavailable storage).
 */
export function loadConversation(lessonId: string): StoredMessage[] {
  if (!lessonId) return [];
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${lessonId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    // Defensive shape-check — reject malformed entries
    return parsed.filter(isValidStoredMessage);
  } catch {
    return [];
  }
}

/**
 * Save conversation history. Caps at MAX_STORED_MESSAGES (keeps newest).
 * Silently fails on quota exceeded or unavailable storage.
 */
export function saveConversation(
  lessonId: string,
  messages: StoredMessage[]
): void {
  if (!lessonId) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const capped = messages.slice(-MAX_STORED_MESSAGES);
    localStorage.setItem(
      `${STORAGE_KEY_PREFIX}${lessonId}`,
      JSON.stringify(capped)
    );
  } catch {
    // quota exceeded or storage unavailable — silently fail
  }
}

/**
 * Clear conversation history for a lesson.
 */
export function clearConversation(lessonId: string): void {
  if (!lessonId) return;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${STORAGE_KEY_PREFIX}${lessonId}`);
  } catch {
    // ignore
  }
}

/**
 * Delete every conversation whose id starts with `prefix`, returning how many went.
 *
 * Needed because the ids are namespaced (`custom:<courseId>:<lessonId>`,
 * `study:<sessionId>:<mode>`): deleting a course or a study session otherwise left
 * its transcripts in localStorage forever, which is both a quota leak and a promise
 * the delete button does not keep.
 */
export function clearConversationsMatching(prefix: string): number {
  if (!prefix) return 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(`${STORAGE_KEY_PREFIX}${prefix}`)) doomed.push(key);
    }
    doomed.forEach((key) => localStorage.removeItem(key));
    return doomed.length;
  } catch {
    return 0;
  }
}

function isValidStoredMessage(m: unknown): m is StoredMessage {
  if (typeof m !== 'object' || m === null) return false;
  const obj = m as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    (obj.role === 'user' || obj.role === 'assistant') &&
    typeof obj.content === 'string' &&
    typeof obj.timestamp === 'number' &&
    (obj.metadata === undefined || typeof obj.metadata === 'object')
  );
}
