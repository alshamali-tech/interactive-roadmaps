import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  GraduationCap,
  Plus,
  Trash2,
  X,
  CheckCircle2,
  MessagesSquare,
  Award,
  Lightbulb,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { SocraticChat } from '@/components/universal/SocraticChat';
import { useStudyStore } from '@/engine/studyStore';
import { openSettings } from '@/components/core/settingsGate';
import { useSettingsStore } from '@/engine/settings';
import {
  STUDY_DOMAINS,
  STUDY_LEVELS,
  isWeakSpotDue,
  type StudyDomain,
  type StudyLevel,
} from '@/engine/studySession';
import { track } from '@/engine/analytics';
import { usePageMeta } from '@/hooks/usePageMeta';
import { cn } from '@/lib/utils';

/** Study levels map onto the interview/challenge difficulty vocabulary. */
const DIFFICULTY_BY_LEVEL = {
  Beginner: 'junior',
  Mid: 'mid',
  Senior: 'senior',
} as const;

/** Starter topics: the method only works on something narrow. */
const EXAMPLE_TOPICS = [
  'Postgres connection pooling',
  'HTTP/2 multiplexing',
  'Kubernetes rolling updates',
  'Vector index trade-offs',
];

/**
 * Prof. Stack as a place, not a sub-panel.
 *
 * The loop lives in `studySession.ts` and its memory in `studyStore.ts`, but until
 * now the only way to reach it was to open a lesson, then the chat bubble, then a
 * small bar inside that panel. This page is the front door: pick a narrow topic,
 * work the chunks, and see what the session remembers about you.
 */
export function Study() {
  const sessions = useStudyStore((state) => state.sessions);
  const activeId = useStudyStore((state) => state.activeSessionId);
  const startSession = useStudyStore((state) => state.startSession);
  const resumeSession = useStudyStore((state) => state.resumeSession);
  const closeSession = useStudyStore((state) => state.closeSession);
  const deleteSession = useStudyStore((state) => state.deleteSession);
  const markComplete = useStudyStore((state) => state.markComplete);
  const aiConnected = useSettingsStore((state) => state.isAIConnected);
  // Weak spots the app has scheduled as due for re-test now (code-enforced clock).
  // Computed with useMemo from the already-selected sessions + seq, NOT inside a
  // selector that returns a fresh array (which would break useSyncExternalStore).
  const seq = useStudyStore((state) => state.seq ?? 0);

  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') === 'interview' ? 'interview' : 'study';
  const active = useMemo(
    () => sessions.find((session) => session.id === activeId) ?? null,
    [sessions, activeId]
  );

  const [topic, setTopic] = useState(active?.config.topic ?? '');
  const [domain, setDomain] = useState<StudyDomain>(active?.config.domain ?? 'Backend');
  const [level, setLevel] = useState<StudyLevel>(active?.config.level ?? 'Mid');
  const [showForm, setShowForm] = useState(sessions.length === 0);

  const dueSpots = useMemo(
    () => [
      ...new Set(
        sessions.flatMap((s) =>
          (s.weakSpotRecords ?? []).filter((r) => isWeakSpotDue(r, seq)).map((r) => r.phrase)
        )
      ),
    ],
    [sessions, seq]
  );

  usePageMeta({
    title: 'Study Sessions · Interactive Roadmaps',
    description:
      'Chunked tutoring with Prof. Stack: predict before the explanation, get corrected, and have your weak spots re-tested two sessions later. Runs on your own model and stays in this browser.',
  });

  const begin = () => {
    if (!topic.trim()) return;
    startSession({ topic, domain, level });
    setShowForm(false);
    track('study_session_started', { domain, level });
  };

  const openTopic = (sessionTopic: string) => {
    setTopic(sessionTopic);
    setShowForm(true);
  };

  const savedSessions = sessions.filter((session) => session.id !== activeId);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 shrink-0">
          <GraduationCap className="size-6 text-emerald-600 dark:text-emerald-400" />
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Study with Prof. Stack</h1>
          <p className="text-muted-foreground mt-1 max-w-2xl">
            Not a chat that answers questions. You commit to a prediction first, then get the
            explanation — and the session keeps score of what you got wrong so it can ask again
            later, without warning.
          </p>
        </div>
      </div>

      {!aiConnected && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <p className="text-sm text-foreground">
              A study session runs on <strong>your</strong> model. Nothing is connected yet, so the
              chat will stay closed.
            </p>
            <Button size="sm" onClick={openSettings}>
              Connect a model
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid lg:grid-cols-[300px_minmax(0,1fr)] gap-6 items-start">
        {/* ── Left: sessions ─────────────────────────────────────────────── */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">Your sessions</CardTitle>
                {!showForm && (
                  <Button size="xs" variant="outline" onClick={() => setShowForm(true)}>
                    <Plus className="size-3.5" />
                    New
                  </Button>
                )}
              </div>
              <CardDescription className="text-xs">
                Reopening a topic continues it — that is how recall and re-testing work.
              </CardDescription>
            </CardHeader>
            {showForm && (
              <CardContent className="space-y-3 pt-0">
                <label className="block text-xs font-medium text-muted-foreground">
                  Narrow topic
                  <input
                    value={topic}
                    onChange={(event) => setTopic(event.target.value)}
                    placeholder="e.g. Postgres connection pooling"
                    className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Domain
                    <select
                      value={domain}
                      onChange={(event) => setDomain(event.target.value as StudyDomain)}
                      className="mt-1 w-full rounded-md border border-border bg-background px-2 py-2 text-sm text-foreground"
                    >
                      {STUDY_DOMAINS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-muted-foreground">
                    Level
                    <select
                      value={level}
                      onChange={(event) => setLevel(event.target.value as StudyLevel)}
                      className="mt-1 w-full rounded-md border border-border bg-background px-2 py-2 text-sm text-foreground"
                    >
                      {STUDY_LEVELS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {EXAMPLE_TOPICS.filter((example) => example !== topic).map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => setTopic(example)}
                      className="rounded-full border border-border px-2 py-0.5 text-[0.7rem] text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {example}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={begin} disabled={!topic.trim()}>
                    Begin session
                  </Button>
                  {sessions.length > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
                      Cancel
                    </Button>
                  )}
                </div>
              </CardContent>
            )}
            {savedSessions.length > 0 && (
              <CardContent
                className={cn('space-y-1 pt-0', showForm && 'border-t border-border')}
              >
                {savedSessions.map((session) => (
                  <div
                    key={session.id}
                    className="flex items-center gap-1 rounded-md hover:bg-muted/60"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        resumeSession(session.id);
                        setTopic(session.config.topic);
                        setDomain(session.config.domain);
                        setLevel(session.config.level);
                        setShowForm(false);
                      }}
                      className="min-w-0 flex-1 px-2 py-2 text-left"
                    >
                      <span className="block truncate text-sm text-foreground">
                        {session.config.topic}
                      </span>
                      <span className="block text-[0.7rem] text-muted-foreground">
                        {session.config.domain} · {session.chunkCount} chunks
                        {session.weakSpots.length > 0
                          ? ` · ${session.weakSpots.length} weak`
                          : ''}
                        {session.done ? ' · done' : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSession(session.id)}
                      aria-label={`Delete study session on ${session.config.topic}`}
                      className="shrink-0 rounded p-1.5 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </CardContent>
            )}
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Lightbulb className="size-4 text-amber-500" />
                How a chunk runs
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-1.5 text-xs text-muted-foreground">
                <li>1 · You bet on what happens next</li>
                <li>2 · The reveal says why you were wrong</li>
                <li>3 · One worked example on the same case</li>
                <li>4 · You change one line or explain it back</li>
                <li>5 · A joke that encodes the rule</li>
                <li>6 · A cliffhanger, then it waits for you</li>
              </ol>
            </CardContent>
          </Card>
        </div>

        {/* ── Right: the conversation ────────────────────────────────────── */}
        <Card className="overflow-hidden">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <CardTitle className="text-base truncate">
                  {active ? active.config.topic : 'No session open'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {active
                    ? `${active.config.domain} · ${active.config.level} · ${
                        active.done
                          ? `finished after ${active.chunkCount} chunks — its weak spots still feed new sessions`
                          : `chunk ${active.chunkCount + 1}`
                      }`
                    : 'Pick a topic on the left to start'}
                </CardDescription>
              </div>
              {active && (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant={mode === 'study' ? 'default' : 'outline'}
                    onClick={() => setParams({ mode: 'study' })}
                  >
                    Study loop
                  </Button>
                  <Button
                    size="xs"
                    variant={mode === 'interview' ? 'default' : 'outline'}
                    onClick={() => setParams({ mode: 'interview' })}
                  >
                    <Award className="size-3.5" />
                    Interview
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      markComplete(active.id);
                      track('study_session_completed', { topic: active.config.topic });
                    }}
                    title="Keep this session in memory and stop the loop"
                  >
                    <CheckCircle2 className="size-3.5" />
                    Finish
                  </Button>
                  <Button size="xs" variant="ghost" onClick={closeSession} title="Pause and close">
                    <X className="size-3.5" />
                    Close
                  </Button>
                </div>
              )}
            </div>
            {active && active.weakSpots.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[0.7rem] text-muted-foreground">
                  Gets re-tested later:
                </span>
                {active.weakSpots.map((spot) => (
                  <button
                    key={spot}
                    type="button"
                    onClick={() => openTopic(spot)}
                    title={`Start a new session on “${spot}”`}
                    className="inline-flex h-5 items-center rounded-4xl border border-border bg-secondary px-2 text-xs font-medium text-secondary-foreground hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400"
                  >
                    {spot}
                  </button>
                ))}
              </div>
            )}
            {active && dueSpots.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[0.7rem] font-medium text-emerald-600 dark:text-emerald-400">
                  Due for re-test now:
                </span>
                {dueSpots.map((spot) => (
                  <span
                    key={spot}
                    className="inline-flex h-5 items-center rounded-4xl border border-emerald-500/40 bg-emerald-500/10 px-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    {spot}
                  </span>
                ))}
              </div>
            )}
            {active?.lastViolations && active.lastViolations.length > 0 && (
              <p className="text-[0.7rem] text-amber-600 dark:text-amber-400 pt-1">
                Last chunk broke the method ({active.lastViolations.join('; ')}). Reply with
                “continue” to get back into the loop.
              </p>
            )}
          </CardHeader>

          <CardContent className="p-0">
            {active ? (
              <div className="h-[62vh] min-h-[420px] border-t border-border">
                <SocraticChat
                  key={`${active.id}-${mode}`}
                  variant="panel"
                  context="global"
                  mode={mode}
                  topic={active.config.topic}
                  difficulty={DIFFICULTY_BY_LEVEL[active.config.level]}
                  lessonId={`study:${active.id}:${mode}`}
                  lessonTitle={mode === 'interview' ? undefined : active.config.topic}
                  maxQuestions={5}
                  placeholder={
                    mode === 'interview'
                      ? 'Answer the interview question…'
                      : 'Commit to a prediction…'
                  }
                />
              </div>
            ) : (
              <div className="px-6 py-14 text-center border-t border-border">
                <MessagesSquare className="size-10 mx-auto text-muted-foreground/50 mb-3" />
                <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                  Choose a saved session on the left, or start one with a topic narrow enough to
                  argue about — “distributed systems” is too wide, “why a retry can double-charge”
                  is not.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
