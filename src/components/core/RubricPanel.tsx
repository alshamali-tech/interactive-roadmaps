/**
 * RubricPanel — the interactive grading panel on capstone / guided-project lessons.
 *
 * Renders the lesson's authored rubric (engine/rubric.ts grades it), lets the
 * learner record how many acceptance gates pass and self-attest the deliverables
 * this static site cannot observe, and shows the widget activity the app collected
 * automatically as supporting evidence. Everything persists locally (engine/signals).
 *
 * Honest by construction: the score is "partially auto-graded" — correctness computes
 * from the gate count the learner records, bands compute, widget activity is collected
 * for real; the repo/deploy/DRILLLOG categories are self-attested and labelled so.
 */
import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Minus,
  Plus,
  RotateCcw,
  FlaskConical,
  Bug,
  ArrowRightLeft,
} from 'lucide-react';
import type { Rubric } from '@/engine/generatorSchema';
import type { WidgetConfig } from '@/curriculum/schema';
import { gradeRubric, BAND_LABEL } from '@/engine/rubric';
import { useSignalsStore, scopedToLesson } from '@/engine/signals';

const BAND_STYLE: Record<string, string> = {
  distinction: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  solid: 'bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-400',
  pass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  redo: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
};

/** Human label for a recordable widget, from its authored props. */
function widgetLabel(w: WidgetConfig): string {
  switch (w.type) {
    case 'mutator':
      return w.props.title ?? 'Code drill';
    case 'sandbox':
      return w.props.label ?? 'Sandbox lab';
    case 'trade-off':
      return 'Trade-off decision';
    default:
      return w.type;
  }
}

const RECORDABLE = new Set(['sandbox', 'mutator', 'trade-off']);

export function RubricPanel({
  lessonId,
  rubric,
  widgets,
}: {
  lessonId: string;
  rubric: Rubric;
  widgets: WidgetConfig[];
}) {
  const widgetsMap = useSignalsStore((s) => s.widgets);
  const gatesMap = useSignalsStore((s) => s.gates);
  const attestMap = useSignalsStore((s) => s.attest);
  const setGates = useSignalsStore((s) => s.setGates);
  const setAttest = useSignalsStore((s) => s.setAttest);
  const resetLesson = useSignalsStore((s) => s.resetLesson);

  const grade = useMemo(
    () =>
      gradeRubric(rubric, {
        gates: scopedToLesson(gatesMap, lessonId),
        attest: scopedToLesson(attestMap, lessonId),
      }),
    [rubric, gatesMap, attestMap, lessonId]
  );
  const activity = useMemo(() => scopedToLesson(widgetsMap, lessonId), [widgetsMap, lessonId]);
  const evidenceWidgets = widgets.filter((w) => RECORDABLE.has(w.type));

  return (
    <section
      aria-label="Project rubric"
      className="rounded-lg border border-border bg-card p-5 space-y-4"
    >
      {/* Header: score + band */}
      <div className="flex flex-wrap items-center gap-3">
        <ClipboardCheck className="size-5 text-primary shrink-0" />
        <h3 className="text-base font-semibold text-foreground">Project rubric</h3>
        <span
          className={cn(
            'ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold',
            BAND_STYLE[grade.band]
          )}
        >
          {BAND_LABEL[grade.band]}
        </span>
        <span className="text-sm font-mono font-semibold text-foreground tabular-nums">
          {grade.earned}/{grade.total}
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuenow={grade.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Rubric score"
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            'h-full rounded-full transition-all duration-500 motion-reduce:transition-none',
            grade.passed ? 'bg-green-500' : 'bg-primary'
          )}
          style={{ width: `${grade.percent}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {grade.passed
          ? `Passed — ${grade.percent}% (needs ${rubric.passScore}%). `
          : `${grade.percent}% so far — ${rubric.passScore}% to pass. `}
        Correctness computes from the gate count you record; the other categories are
        self-attested. This site cannot see your repository, so grade against evidence you keep.
      </p>

      {/* Criteria */}
      <ul className="space-y-3">
        {grade.results.map(({ criterion, earned, met, gatesPassed }) => {
          // Capture the gate total outside the onClick closures: TS does not keep
          // a discriminated-union narrowing across a nested function boundary.
          const gateTotal = criterion.evidence.kind === 'gates' ? criterion.evidence.total : 0;
          return (
          <li
            key={criterion.id}
            className="rounded-lg border border-border bg-muted/20 p-3 space-y-2"
          >
            <div className="flex items-start gap-2">
              {met ? (
                <CheckCircle2 className="size-4 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
              ) : (
                <Circle className="size-4 text-muted-foreground/50 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{criterion.title}</span>
                  <span className="ml-auto text-xs font-mono font-semibold text-foreground tabular-nums">
                    {earned}/{criterion.weight}
                  </span>
                </div>
                {criterion.detail && (
                  <p className="text-xs text-muted-foreground mt-0.5">{criterion.detail}</p>
                )}
              </div>
            </div>

            {criterion.evidence.kind === 'gates' ? (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <span className="text-xs text-muted-foreground">Gates passed</span>
                <div className="inline-flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-9 p-0 min-h-9"
                    aria-label={`Fewer gates passed for ${criterion.title}`}
                    disabled={(gatesPassed ?? 0) <= 0}
                    onClick={() =>
                      setGates(lessonId, criterion.id, (gatesPassed ?? 0) - 1, gateTotal)
                    }
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span className="min-w-12 text-center text-sm font-mono font-semibold text-foreground tabular-nums">
                    {gatesPassed ?? 0}/{gateTotal}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="size-9 p-0 min-h-9"
                    aria-label={`More gates passed for ${criterion.title}`}
                    disabled={(gatesPassed ?? 0) >= gateTotal}
                    onClick={() =>
                      setGates(lessonId, criterion.id, (gatesPassed ?? 0) + 1, gateTotal)
                    }
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="pl-6">
                <Button
                  type="button"
                  variant={met ? 'outline' : 'default'}
                  size="sm"
                  className="min-h-9"
                  aria-pressed={met}
                  onClick={() => setAttest(lessonId, criterion.id, !met)}
                >
                  {met ? (
                    <>
                      <CheckCircle2 className="size-3.5 mr-1 text-green-600 dark:text-green-400" />
                      Done — undo
                    </>
                  ) : (
                    'Mark done (self-attested)'
                  )}
                </Button>
              </div>
            )}
          </li>
          );
        })}
      </ul>

      {/* Auto-collected in-app evidence */}
      {evidenceWidgets.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            In-app evidence (collected automatically)
          </h4>
          <ul className="flex flex-wrap gap-2">
            {evidenceWidgets.map((w) => {
              const sig = activity[w.id];
              const Icon = w.type === 'mutator' ? Bug : w.type === 'trade-off' ? ArrowRightLeft : FlaskConical;
              const status =
                sig?.outcome === 'pass'
                  ? 'Fixed'
                  : sig?.outcome === 'justified'
                    ? 'Justified'
                    : sig?.outcome === 'run'
                      ? `Run ×${sig.runs}`
                      : 'Not yet';
              return (
                <li
                  key={w.id}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
                    sig
                      ? 'border-green-300 dark:border-green-800 bg-green-50/60 dark:bg-green-950/20 text-foreground'
                      : 'border-border text-muted-foreground'
                  )}
                >
                  <Icon className="size-3 shrink-0" />
                  <span className="max-w-40 truncate">{widgetLabel(w)}</span>
                  <span className="font-medium">· {status}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-9 text-muted-foreground"
          onClick={() => resetLesson(lessonId)}
          title="Clear your recorded gates, attestations and widget activity for this lesson"
        >
          <RotateCcw className="size-3.5 mr-1" />
          Reset my evidence
        </Button>
      </div>
    </section>
  );
}
