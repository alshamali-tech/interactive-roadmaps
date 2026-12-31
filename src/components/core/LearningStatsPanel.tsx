import { useMemo, useState } from 'react';
import { BarChart3, Eraser } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { clearEvents, getEvents, summarize } from '@/engine/analytics';
import { useProgressStore } from '@/engine/progress';
import { useStudyStore } from '@/engine/studyStore';
import { tracks } from '@/curriculum/graph';

const LABELS: Record<string, string> = {
  course_plan_generated: 'Course plans generated',
  course_generation_completed: 'Courses generated',
  course_generation_resumed: 'Generations resumed',
  lesson_generated: 'Lessons generated',
  lesson_completed: 'Lessons completed',
  stage_retry: 'Stage retries',
  staged_fallback: 'Staged→single fallbacks',
  widget_completed: 'Widgets finished',
  tutor_message: 'Tutor messages',
  interview_finished: 'Interviews finished',
  study_session_started: 'Study sessions started',
  study_session_completed: 'Study sessions finished',
  course_saved: 'Courses saved',
  course_deleted: 'Courses deleted',
  progress_reset: 'Progress resets',
};

const EVENT_ORDER = Object.keys(LABELS);

/**
 * Learning stats — turns the local analytics journal into something the learner can
 * actually see.
 *
 * Until now `analytics.ts` was write-only: 16 event kinds recorded into a ring
 * buffer with no reader, which is plumbing presented as a feature. This panel is
 * that reader. Everything is derived from this browser; nothing is fetched.
 */
export function LearningStatsPanel() {
  const [tick, setTick] = useState(0);
  const completedLessons = useProgressStore((state) => state.completedLessons);
  const studySessions = useStudyStore((state) => state.sessions);

  const { counts, totals } = useMemo(() => {
    // `tick` is the invalidation signal: clearing the journal bumps it so this
    // memo re-reads getEvents(). Referencing it here keeps it a real dependency.
    void tick;
    const events = getEvents();
    const totalLessons = tracks
      .flatMap((track) => track.modules)
      .flatMap((module) => module.lessons)
      .length;

    return {
      counts: summarize(),
      totals: {
        events: events.length,
        last: events.at(-1)?.at,
        completed: completedLessons.length,
        totalLessons,
        chunks: studySessions.reduce((sum, session) => sum + session.chunkCount, 0),
      },
    };
  }, [completedLessons, studySessions, tick]);

  const rows = EVENT_ORDER.filter((key) => counts[key]).map((key) => ({
    key,
    label: LABELS[key],
    value: counts[key],
  }));

  const max = Math.max(1, ...rows.map((row) => row.value));

  return (
    <section
      aria-labelledby="learning-stats-heading"
      className="rounded-lg border border-border bg-card p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="learning-stats-heading" className="flex items-center gap-2 text-sm font-semibold">
          <BarChart3 className="size-4 text-primary" />
          Your learning stats
        </h2>
        {rows.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              clearEvents();
              setTick((value) => value + 1);
            }}
          >
            <Eraser className="size-3.5" />
            Clear history
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Computed from this browser only — no account, no upload. The journal keeps event names and
        counts, never lesson text, prompts or anything you typed.
      </p>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-md bg-muted/40 p-2">
          <dt className="text-[0.7rem] text-muted-foreground">Lessons done</dt>
          <dd className="text-lg font-semibold">
            {totals.completed}
            {totals.totalLessons > 0 ? (
              <span className="text-xs font-normal text-muted-foreground"> / {totals.totalLessons}</span>
            ) : null}
          </dd>
        </div>
        <div className="rounded-md bg-muted/40 p-2">
          <dt className="text-[0.7rem] text-muted-foreground">Study chunks</dt>
          <dd className="text-lg font-semibold">{totals.chunks}</dd>
        </div>
        <div className="rounded-md bg-muted/40 p-2">
          <dt className="text-[0.7rem] text-muted-foreground">Events kept</dt>
          <dd className="text-lg font-semibold">{totals.events}</dd>
        </div>
        <div className="rounded-md bg-muted/40 p-2">
          <dt className="text-[0.7rem] text-muted-foreground">Last activity</dt>
          <dd className="text-sm font-medium leading-relaxed">
            {totals.last
              ? new Date(totals.last).toLocaleDateString(undefined, { dateStyle: 'medium' })
              : '—'}
          </dd>
        </div>
      </dl>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing recorded yet. Generate a course or finish a lesson and it will show up here.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-3 text-xs">
              <span className="w-44 shrink-0 truncate text-muted-foreground" title={row.label}>
                {row.label}
              </span>
              <span
                aria-hidden="true"
                className="h-2 rounded-full bg-primary/60"
                style={{ width: `${Math.max(4, (row.value / max) * 100)}%` }}
              />
              <span className="ml-auto tabular-nums font-medium">{row.value}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
