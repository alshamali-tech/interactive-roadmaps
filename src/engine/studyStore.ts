/**
 * Study session store — the memory that makes Prof. Stack a *course* rather than
 * a clever one-off prompt.
 *
 * The prompt asks for three behaviours that are impossible without stored state:
 * recall questions from previous sessions, interleaving old topics into new
 * questions, and re-testing a weak spot "2 sessions later without warning". So the
 * store keeps turns, chunk position, and an explicit weak-spot list per session.
 *
 * Kept in localStorage via zustand/persist, matching settings/progress. Writes are
 * bounded: a long chat is the fastest way to hit the ~5 MB quota, so history is
 * truncated per session and old sessions are pruned wholesale.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { StudyConfig, StudyMemory } from './studySession';
import { buildStudySystemPrompt, chunkViolations, extractWeakSpots } from './studySession';
import { clearConversationsMatching } from './chatHistory';

export interface StudyTurn {
  role: 'user' | 'assistant';
  content: string;
  at: number;
}

export interface StudySessionRecord {
  id: string;
  config: StudyConfig;
  startedAt: number;
  lastActiveAt: number;
  /** Number of assistant chunks so far; drives the "every 4th chunk" rule. */
  chunkCount: number;
  turns: StudyTurn[];
  weakSpots: string[];
  done: boolean;
  /**
   * Format breaches from the most recent chunk (word cap, missing stop token).
   * Kept so the UI can tell the learner the model stopped following the method.
   */
  lastViolations?: string[];
}

/** Per-session turn cap. Oldest turns are dropped, the newest are what matter. */
const MAX_TURNS_PER_SESSION = 60;
/** Sessions retained in storage; beyond this the oldest are dropped. */
const MAX_SESSIONS = 20;

interface StudyState {
  sessions: StudySessionRecord[];
  activeSessionId: string | null;

  startSession: (config: StudyConfig) => StudySessionRecord;
  resumeSession: (id: string) => void;
  closeSession: () => void;
  appendTurn: (turn: Omit<StudyTurn, 'at'>) => void;
  markComplete: (id: string) => void;
  deleteSession: (id: string) => void;
  getActive: () => StudySessionRecord | null;
}

function byRecent(a: StudySessionRecord, b: StudySessionRecord): number {
  return b.lastActiveAt - a.lastActiveAt;
}

export const useStudyStore = create<StudyState>()(
  persist(
    (set, get) => ({
      sessions: [],
      activeSessionId: null,

      startSession: (config) => {
        // Re-opening a topic continues it instead of forgetting everything: the
        // recall/interleaving rules depend on a session surviving across sittings.
        const existing = get()
          .sessions.filter((s) => s.config.topic.toLowerCase() === config.topic.trim().toLowerCase())
          .sort(byRecent)[0];

        if (existing && !existing.done) {
          set({ activeSessionId: existing.id });
          return existing;
        }

        const session: StudySessionRecord = {
          // A millisecond timestamp alone collides whenever two sessions are
          // started in the same tick, and every later lookup keys on this id:
          // resume, delete and the backup round-trip would then act on two rows.
          id: `study-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          config: { ...config, topic: config.topic.trim() },
          startedAt: Date.now(),
          lastActiveAt: Date.now(),
          chunkCount: 0,
          turns: [],
          weakSpots: [],
          done: false,
        };

        set((state) => ({
          sessions: [session, ...state.sessions].slice(0, MAX_SESSIONS),
          activeSessionId: session.id,
        }));
        return session;
      },

      resumeSession: (id) => set({ activeSessionId: id }),
      closeSession: () => set({ activeSessionId: null }),

      appendTurn: (turn) =>
        set((state) => ({
          sessions: state.sessions.map((session) => {
            if (session.id !== state.activeSessionId) return session;
            const turns = [...session.turns, { ...turn, at: Date.now() }];
            // The model's `WEAK:` line is the only writer. It is what makes the
            // prompt's "re-test 2 sessions later" rule have anything to read.
            const spots = turn.role === 'assistant' ? extractWeakSpots(turn.content) : [];
            const weakSpots = spots.length
              ? [
                  ...session.weakSpots,
                  ...spots.filter((spot) => !session.weakSpots.includes(spot)),
                ].slice(-10)
              : session.weakSpots;
            return {
              ...session,
              // Chunk counting tracks assistant turns, which is what the loop rules key on.
              chunkCount: turn.role === 'assistant' ? session.chunkCount + 1 : session.chunkCount,
              lastViolations:
                turn.role === 'assistant' ? chunkViolations(turn.content) : session.lastViolations,
              weakSpots,
              turns: turns.slice(-MAX_TURNS_PER_SESSION),
              lastActiveAt: Date.now(),
            };
          }),
        })),

      markComplete: (id) =>
        set((state) => ({
          sessions: state.sessions.map((session) =>
            session.id === id ? { ...session, done: true, lastActiveAt: Date.now() } : session
          ),
          activeSessionId: state.activeSessionId === id ? null : state.activeSessionId,
        })),

      deleteSession: (id) => {
        // The transcript lives in chatHistory under `study:<id>:<mode>`, not in this
        // store, so deleting the record alone left the conversation behind forever.
        clearConversationsMatching(`study:${id}:`);
        set((state) => ({
          sessions: state.sessions.filter((session) => session.id !== id),
          activeSessionId: state.activeSessionId === id ? null : state.activeSessionId,
        }));
      },

      getActive: () => {
        const { sessions, activeSessionId } = get();
        return sessions.find((session) => session.id === activeSessionId) ?? null;
      },
    }),
    {
      name: 'interactive-roadmaps-study-sessions',
      partialize: (state) => ({ sessions: state.sessions, activeSessionId: state.activeSessionId }),
    }
  )
);

/**
 * Recall context for the prompt: recent sessions, their weak spots, and the
 * position inside the active one. Sessions other than the current topic supply the
 * interleaving material, which is why the active topic is excluded from it.
 */
export function buildStudyMemory(state: StudyState, activeId: string | null): StudyMemory {
  const active = state.sessions.find((session) => session.id === activeId) ?? null;
  const previous = [...state.sessions]
    .filter((session) => session.id !== activeId)
    .sort(byRecent)
    .slice(0, 5)
    .map((session) => ({
      topic: session.config.topic,
      domain: session.config.domain,
      level: session.config.level,
      weakSpots: session.weakSpots,
    }));

  return {
    chunkIndex: (active?.chunkCount ?? 0) + 1,
    previousSessions: previous,
    weakSpots: active?.weakSpots ?? [],
  };
}

/**
 * Convenience for the chat layer: the system prompt for the active (or freshly
 * created) session. Returns null when there is no usable topic, so callers can fall
 * back to the normal tutor instead of sending a broken prompt.
 */
export function composeStudyPrompt(config: StudyConfig): string | null {
  if (!config.topic.trim()) return null;

  const store = useStudyStore.getState();
  const session =
    store.getActive() ??
    store.sessions.find(
      (s) => s.config.topic.toLowerCase() === config.topic.trim().toLowerCase() && !s.done
    ) ??
    null;

  const activeId = session?.id ?? store.activeSessionId;
  return buildStudySystemPrompt(config, buildStudyMemory(store, activeId));
}
