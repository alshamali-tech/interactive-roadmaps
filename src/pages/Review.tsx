/**
 * Review — the spaced-repetition queue (/review).
 *
 * Lessons you complete are enrolled automatically (Lesson.tsx). This page shows
 * what is due today, lets you open each lesson to re-read it, and self-grade the
 * recall (Again / Good / Easy) to schedule the next review. Provider-free; the
 * schedule lives in this browser (engine/srs.ts).
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Repeat, CheckCircle2, BookOpen, CalendarClock } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { useSrsStore, dueCards, todayNumber, BOX_DAYS, MAX_BOX, type Grade } from '@/engine/srs';
import { tracks } from '@/curriculum/graph';
import { usePageMeta } from '@/hooks/usePageMeta';
import { cn } from '@/lib/utils';

const GRADES: { grade: Grade; label: string; hint: string; className: string }[] = [
  { grade: 'again', label: 'Again', hint: 'forgot — review tomorrow', className: 'border-red-500/40 text-red-700 dark:text-red-400 hover:bg-red-500/10' },
  { grade: 'good', label: 'Good', hint: 'recalled with effort', className: 'border-border text-foreground hover:bg-muted' },
  { grade: 'easy', label: 'Easy', hint: 'instant recall — skip ahead', className: 'border-green-500/40 text-green-700 dark:text-green-400 hover:bg-green-500/10' },
];

export function Review() {
  const cards = useSrsStore((s) => s.cards);
  const grade = useSrsStore((s) => s.grade);
  const remove = useSrsStore((s) => s.remove);

  usePageMeta({
    title: 'Review · Interactive Roadmaps',
    description:
      'Spaced-repetition review of the lessons you have completed: recall them on an expanding schedule so they stick. Works offline, stays in your browser.',
  });

  const meta = useMemo(() => {
    const map = new Map<string, { title: string; trackTitle: string; moduleTitle: string }>();
    for (const t of tracks) for (const m of t.modules) for (const l of m.lessons) {
      map.set(l.id, { title: l.title, trackTitle: t.title, moduleTitle: m.title });
    }
    return map;
  }, []);

  const today = todayNumber();
  const due = dueCards(cards);
  const all = Object.values(cards);
  const graduated = all.filter((c) => c.box === MAX_BOX).length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="p-2.5 rounded-xl bg-primary/10 border border-primary/20 shrink-0">
          <Repeat className="size-6 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Review</h1>
          <p className="text-muted-foreground mt-1 max-w-2xl">
            Completed lessons come back on an expanding schedule (1 → 3 → 7 → 16 → 35 days).
            Re-read, then grade your recall — the app schedules the next review.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Due today" value={due.length} accent={due.length > 0} />
        <Stat label="In the queue" value={all.length} />
        <Stat label="Graduated" value={graduated} />
      </div>

      {all.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <CalendarClock className="size-9 mx-auto text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Nothing in the queue yet. Mark a lesson <strong>Complete</strong> and it is enrolled
              here for its first review tomorrow.
            </p>
            <Link to="/" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
              Browse lessons
            </Link>
          </CardContent>
        </Card>
      ) : due.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <CheckCircle2 className="size-9 mx-auto text-green-600 dark:text-green-400" />
            <p className="text-sm font-medium text-foreground">All caught up.</p>
            <p className="text-xs text-muted-foreground">
              {all.length} lesson{all.length > 1 ? 's' : ''} scheduled — the next review is{' '}
              {Math.min(...all.map((c) => c.dueDay)) - today} day(s) away.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {due.map((card) => {
            const info = meta.get(card.lessonId);
            const overdue = today - card.dueDay;
            return (
              <Card key={card.lessonId}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <CardTitle className="text-base truncate">{info?.title ?? card.lessonId}</CardTitle>
                      <CardDescription className="text-xs">
                        {info ? `${info.trackTitle} · ${info.moduleTitle}` : 'custom lesson'} · box {card.box + 1}/{MAX_BOX + 1}
                        {overdue > 0 ? ` · ${overdue} day(s) overdue` : ' · due today'}
                      </CardDescription>
                    </div>
                    <Link to={`/lesson/${card.lessonId}`} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
                      <BookOpen className="size-3.5" /> Open lesson
                    </Link>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-muted-foreground mb-2">
                    Recall it first, then grade honestly — the next interval depends on it.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {GRADES.map((g) => (
                      <button
                        key={g.grade}
                        type="button"
                        onClick={() => grade(card.lessonId, g.grade)}
                        title={g.hint}
                        className={cn(
                          'inline-flex flex-col items-start rounded-lg border px-3 py-2 text-sm font-medium transition-colors min-h-11',
                          g.className
                        )}
                      >
                        {g.label}
                        <span className="text-[0.65rem] font-normal text-muted-foreground">
                          +{BOX_DAYS[g.grade === 'again' ? 0 : g.grade === 'good' ? Math.min(card.box + 1, MAX_BOX) : Math.min(card.box + 2, MAX_BOX)]}d
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => remove(card.lessonId)}
                      className="ml-auto self-center text-xs text-muted-foreground hover:text-destructive transition-colors"
                    >
                      Remove
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className={cn('rounded-lg border px-4 py-3 text-center', accent ? 'border-primary/40 bg-primary/5' : 'border-border bg-card')}>
      <div className={cn('text-2xl font-bold tabular-nums', accent ? 'text-primary' : 'text-foreground')}>{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}
