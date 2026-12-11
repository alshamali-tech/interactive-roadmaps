import { useMemo, useState } from 'react';
import { GraduationCap, MessagesSquare, Plus, X, Trash2 } from 'lucide-react';
import { useStudyStore } from '@/engine/studyStore';
import {
  STUDY_DOMAINS,
  STUDY_LEVELS,
  type StudyDomain,
  type StudyLevel,
} from '@/engine/studySession';
import { cn } from '@/lib/utils';

interface StudySessionBarProps {
  /** Suggested starting point, e.g. the lesson the learner is reading. */
  defaultTopic?: string;
  onModeChange?: (studying: boolean) => void;
}

/**
 * Study-session launcher shown above the tutor chat.
 *
 * Deliberately only 3 fields — topic, domain, level — because the whole method is
 * the loop, not the setup. Opening a session with the same topic continues it, which
 * is what makes the recall questions from previous sittings possible at all.
 */
export function StudySessionBar({ defaultTopic = '', onModeChange }: StudySessionBarProps) {
  const sessions = useStudyStore((state) => state.sessions);
  const activeId = useStudyStore((state) => state.activeSessionId);
  const startSession = useStudyStore((state) => state.startSession);
  const resumeSession = useStudyStore((state) => state.resumeSession);
  const closeSession = useStudyStore((state) => state.closeSession);
  const deleteSession = useStudyStore((state) => state.deleteSession);

  const active = useMemo(
    () => sessions.find((session) => session.id === activeId) ?? null,
    [sessions, activeId]
  );

  const [showForm, setShowForm] = useState(false);
  const [topic, setTopic] = useState(defaultTopic);
  const [domain, setDomain] = useState<StudyDomain>('Backend');
  const [level, setLevel] = useState<StudyLevel>('Mid');

  const handleStart = () => {
    if (!topic.trim()) return;
    startSession({ topic, domain, level });
    onModeChange?.(true);
    setShowForm(false);
  };

  if (active) {
    return (
      <div className="flex items-center justify-between gap-2 border-b border-border bg-emerald-500/5 px-4 py-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-medium text-foreground truncate">
            <GraduationCap className="size-3.5 text-emerald-600 shrink-0" />
            {active.config.topic}
          </p>
          <p className="text-[0.7rem] text-muted-foreground">
            {active.config.domain} · {active.config.level} · chunk {active.chunkCount + 1}
            {active.weakSpots.length > 0 ? ` · ${active.weakSpots.length} weak spot(s)` : ''}
          </p>
          {active.lastViolations && active.lastViolations.length > 0 && (
            <p className="text-[0.7rem] text-amber-600 dark:text-amber-400">
              Last chunk broke the method: {active.lastViolations.join('; ')}. Reply with
              “continue” to get back into the loop.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            closeSession();
            onModeChange?.(false);
          }}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          title="End this study session and return to the lesson tutor"
        >
          <X className="size-3.5" />
          End
        </button>
      </div>
    );
  }

  return (
    <div className="border-b border-border bg-muted/20 px-4 py-2 space-y-2">
      {!showForm ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
          >
            <Plus className="size-3.5" />
            Start study session
          </button>
          {sessions.filter((session) => !session.done).length > 0 && (
            <span className="text-[0.7rem] text-muted-foreground">
              {sessions.filter((session) => !session.done).length} saved
            </span>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-[0.7rem] font-medium text-muted-foreground">
            Narrow topic
            <input
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="e.g. Postgres connection pooling"
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
            />
          </label>

          <div className="flex gap-2">
            <label className="flex-1 text-[0.7rem] font-medium text-muted-foreground">
              Domain
              <select
                value={domain}
                onChange={(event) => setDomain(event.target.value as StudyDomain)}
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
              >
                {STUDY_DOMAINS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex-1 text-[0.7rem] font-medium text-muted-foreground">
              Level
              <select
                value={level}
                onChange={(event) => setLevel(event.target.value as StudyLevel)}
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
              >
                {STUDY_LEVELS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleStart}
              disabled={!topic.trim()}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              Begin
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {sessions.filter((session) => session.id !== activeId).length > 0 && (
        <ul className="space-y-1 pt-1">
          {sessions
            .filter((session) => session.id !== activeId)
            .slice(0, 4)
            .map((session) => (
              <li
                key={session.id}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    resumeSession(session.id);
                    onModeChange?.(true);
                  }}
                  className={cn(
                    'min-w-0 flex-1 truncate rounded px-1.5 py-1 text-left hover:bg-muted',
                    session.done ? 'text-muted-foreground line-through' : 'text-foreground'
                  )}
                >
                  <MessagesSquare className="mr-1.5 inline size-3" />
                  {session.config.topic}
                  <span className="ml-1.5 text-muted-foreground">
                    ({session.chunkCount} chunks)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteSession(session.id)}
                  aria-label={`Delete study session on ${session.config.topic}`}
                  className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
