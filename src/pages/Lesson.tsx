import { useParams, Link, useNavigate } from 'react-router-dom';
import { useProgressStore } from '@/engine/progress';
import { useSrsStore } from '@/engine/srs';
import { classifyLesson, useContentUpdatesStore } from '@/engine/contentUpdates';
import { tracks } from '@/curriculum/graph';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import {
  ArrowLeft,
  Lock,
  CheckCircle2,
  CirclePlay,
  Clock,
  ChevronRight,
  ChevronLeft,
  AlertTriangle,
  Tag,
  Sparkles,
  MessageCircle,
  Printer,
  RefreshCw,
  BookOpen,
  BookMarked,
} from 'lucide-react';
import { useState, useCallback, useEffect, useRef } from 'react';
import type { LessonStatus } from '@/engine/progress';
import { track } from '@/engine/analytics';
import type { Diagram } from '@/engine/generatorSchema';
import { FloatingAITutor } from '@/components/core/FloatingAITutor';
import { MarkdownRenderer } from '@/components/core/MarkdownRenderer';
import { RubricPanel } from '@/components/core/RubricPanel';
import { usePageMeta } from '@/hooks/usePageMeta';
import { extractSectionTitles } from '@/engine/prompts';
import { useLessonContent } from '@/curriculum/useLessonContent';
import { termsInLesson } from '@/curriculum/glossary';

export function Lesson() {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();
  // Metadata is synchronous; the lesson body lazy-loads per bundle. Gate the
  // markdown/widgets on hydration so the page never renders an empty body.
  const { state: contentState, retry } = useLessonContent(lessonId);
  const { getLessonStatus, getPrereqGap, markComplete, markIncomplete, completedLessons } =
    useProgressStore();

  // ── AI Tutor panel state (owned here so MarkdownRenderer can open it) ──
  const [aiOpen, setAiOpen] = useState(false);
  const [prefilledMessage, setPrefilledMessage] = useState<string | undefined>();
  const [currentSection, setCurrentSection] = useState<string | undefined>();

  let lesson = null;
  let moduleName = '';
  for (const track of tracks) {
    for (const mod of track.modules) {
      for (const l of mod.lessons) {
        if (l.id === lessonId) {
          lesson = l;
          moduleName = mod.title;
          break;
        }
      }
      if (lesson) break;
    }
    if (lesson) break;
  }

  // P3: pages own their document head. Structured data is included because it is the
  // one SEO measure that works on a client-rendered site without a build step.
  usePageMeta({
    title: lesson ? `${lesson.title} · Interactive Roadmaps` : 'Lesson · Interactive Roadmaps',
    description:
      lesson?.description ??
      `Practice ${moduleName || 'engineering'} with an AI tutor, live sandboxes and instant feedback.`,
    type: 'article',
    jsonLd: lesson
      ? {
          '@context': 'https://schema.org',
          '@type': 'LearningResource',
          name: lesson.title,
          description: lesson.description ?? '',
          provider: { '@type': 'Organization', name: 'Interactive Roadmaps' },
          educationalLevel: lesson.metadata.difficulty,
          timeRequired: `PT${lesson.metadata.estimatedMinutes}M`,
          isPartOf: { '@type': 'Course', name: moduleName },
          url: `${window.location.origin}/lesson/${lesson.id}`,
        }
      : undefined,
  });

  // ── Derive section titles from the lesson markdown (for roadmap prompt) ─
  // Depend on the markdown VALUE, not the lesson object: hydration fills content
  // in place (stable object identity), so a [lesson] dep would never recompute.
  const lessonMarkdown = lesson?.content.markdown ?? '';
  // Plain derivation, not a manual useMemo: hydration fills lesson.content in place,
  // so the React Compiler sees a [lessonMarkdown] memo dep as "may be modified later"
  // and bails (preserve-manual-memoization). Letting the compiler own the memoization
  // avoids that; the extraction is cheap regardless.
  const sectionTitles = lessonMarkdown ? extractSectionTitles(lessonMarkdown) : [];

  // ── Key terms (glossary cross-links) ─────────────────────────────────────
  // Matched against prose + title + tags with code stripped; depends on the
  // markdown VALUE for the same hydration reason as sectionTitles above.
  const lessonTitle = lesson?.title ?? '';
  const lessonTags = lesson?.metadata.tags.join(' ') ?? '';
  const keyTerms = termsInLesson(lessonMarkdown, `${lessonTitle} ${lessonTags}`);

  // These callbacks are declared before the not-found return below: hooks must
  // run on every render, and the early return used to skip them.
  // Called when user clicks a contextual "Ask AI" prompt inside the lesson
  const handleAskAI = useCallback((sectionTitle: string) => {
    setPrefilledMessage(
      `I'm reading the "${sectionTitle}" section. Can you explain the key ideas using a concrete example?`
    );
    setAiOpen(true);
  }, []);

  // Called when a learner clicks "Explain This Diagram" on a context diagram.
  // Without this prop the button is never rendered by ContextDiagram at all.
  const handleExplainDiagram = useCallback((diagram: Diagram) => {
    const nodeNames = diagram.nodes.map((node) => node.label).join(' → ');
    setPrefilledMessage(
      `Explain the diagram "${diagram.title}" (${diagram.type}). It shows: ${nodeNames}. ` +
        `Walk through what happens from start to finish and call out the most important connection.`
    );
    setAiOpen(true);
  }, []);

  const handleAiOpenChange = useCallback((open: boolean) => {
    setAiOpen(open);
    if (!open) {
      // Clear prefilled message once the panel is closed
      setPrefilledMessage(undefined);
    }
  }, []);

  // ── Content-update notice ──
  // Capture the status BEFORE marking the lesson seen, so the banner survives
  // this visit while the sidebar badge clears for next time. Only openable
  // lessons are marked seen — a locked lesson the learner cannot read yet must
  // keep its badge. `lesson` is a stable object from the curriculum data, so
  // this effect re-runs exactly when the learner navigates to another lesson.
  const [updateNotice, setUpdateNotice] = useState<'updated' | null>(null);
  const processedLessonRef = useRef<string | null>(null);
  useEffect(() => {
    if (!lesson) {
      // No lesson -> the not-found branch below renders; updateNotice is not shown
      // there, so there is nothing to reset. (Resetting it here was a synchronous
      // setState in an effect body — the cascading-render lint rule.)
      return;
    }
    // StrictMode (dev) runs effects twice on the same mount; without this guard
    // the second run would classify the just-marked lesson as 'seen' and wipe
    // the banner before the learner ever sees it.
    if (processedLessonRef.current === lesson.id) return;
    processedLessonRef.current = lesson.id;
    const updates = useContentUpdatesStore.getState();
    updates.ensureBaseline(tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons)));
    // Open curriculum: every lesson is readable, so every visit marks it seen.
    const { seen, baselineDone, markSeen } = useContentUpdatesStore.getState();
    setUpdateNotice(classifyLesson(lesson, seen, baselineDone) === 'updated' ? 'updated' : null);
    markSeen(lesson);
  }, [lesson]);

  if (!lesson) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-4" /> Back to tracks
        </Link>
        <Card>
          <CardContent className="py-12 text-center">
            <AlertTriangle className="size-8 text-destructive mx-auto mb-3" />
            <p className="text-muted-foreground">
              Lesson &quot;
              <code className="text-xs bg-muted px-1.5 py-0.5 rounded">
                {lessonId}
              </code>
              &quot; was not found in the curriculum.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const status: LessonStatus = getLessonStatus(lesson.id);
  const isCompleted = completedLessons.includes(lesson.id);

  const parentModule = tracks
    .flatMap((t) => t.modules)
    .find((m) => m.lessons.some((l) => l.id === lessonId));
  const lessonIndex =
    parentModule?.lessons.findIndex((l) => l.id === lessonId) ?? -1;
  const prevLesson = lessonIndex > 0 ? parentModule?.lessons[lessonIndex - 1] : undefined;
  const nextLesson = parentModule?.lessons[lessonIndex + 1];

  // Cross-track prerequisite awareness. A System Design lesson builds on Backend
  // concepts; a learner who came only for this track must be told where those
  // foundations live, not shown unlabelled chips that silently jump tracks.
  // Derived entirely from the DAG (which track owns each prereq id) so there are
  // no hand-authored pointers to drift. Advisory only — nothing is locked.
  const trackOf = (id: string) =>
    tracks.find((t) => t.modules.some((m) => m.lessons.some((l) => l.id === id)));
  const currentTrackId = trackOf(lesson.id)?.id;
  const prereqInfo = lesson.prerequisites.map((prereqId) => {
    const owner = trackOf(prereqId);
    const prereqLesson = owner?.modules
      .flatMap((m) => m.lessons)
      .find((l) => l.id === prereqId);
    return {
      id: prereqId,
      title: prereqLesson?.title ?? prereqId,
      trackId: owner?.id,
      trackTitle: owner?.title ?? 'another track',
      completed: completedLessons.includes(prereqId),
    };
  });
  const crossTrackPrereqs = prereqInfo.filter(
    (p) => p.trackId && p.trackId !== currentTrackId
  );
  const sameTrackPrereqs = prereqInfo.filter(
    (p) => !p.trackId || p.trackId === currentTrackId
  );
  const crossTrackGap = crossTrackPrereqs.filter((p) => !p.completed);
  const crossTrackTitles = Array.from(new Set(crossTrackPrereqs.map((p) => p.trackTitle)));

  // Shared by the in-card footer button and the phone quick-action bar, so the
  // two controls can never drift into different completion behaviour. Captured as
  // a const: `lesson` is a mutable let, and TS narrowing does not reach into closures.
  const currentLesson = lesson;
  const toggleComplete = () => {
    if (isCompleted) {
      markIncomplete(currentLesson.id);
    } else {
      markComplete(currentLesson.id);
      // Enroll the finished lesson in the spaced-repetition queue (idempotent).
      useSrsStore.getState().enroll(currentLesson.id);
      track('lesson_completed', { lessonId: currentLesson.id });
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground transition-colors">
          Home
        </Link>
        <ChevronRight className="size-3" />
        <span>{moduleName}</span>
        <ChevronRight className="size-3" />
        <span className="text-foreground font-medium">{lesson.title}</span>
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex items-center gap-3 flex-wrap">
            <StatusBadge status={status} />
            <DifficultyBadge difficulty={lesson.metadata.difficulty} />
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="size-3" />
              {lesson.metadata.estimatedMinutes} min
            </span>
            <span className="text-[0.65rem] text-muted-foreground ml-auto">
              v{lesson.metadata.version}
            </span>
          </div>
          <div
            className="flex items-center gap-2 text-xs text-muted-foreground
                       bg-primary/5 border border-primary/20 rounded-lg px-3 py-2 mt-2"
          >
            <Sparkles className="size-3.5 text-primary shrink-0" />
            <span>
              <span className="font-medium text-foreground">
                AI Tutor optional
              </span>{' '}
              — every widget on this page works without a model. Connect one to
              also chat: the bubble in the bottom-right corner or{' '}
              <kbd className="px-1.5 py-0.5 bg-muted rounded text-[0.65rem] font-mono">
                Ctrl+J
              </kbd>
            </span>
          </div>
          {updateNotice === 'updated' && (
            <div
              role="status"
              className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200
                         bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 mt-2"
            >
              <RefreshCw className="size-3.5 shrink-0" />
              <span>
                <span className="font-medium">This lesson was updated</span> since you last
                opened it — the content below has changed, so it is worth a re-read.
              </span>
            </div>
          )}
          <CardTitle className="text-2xl">{lesson.title}</CardTitle>
          {lesson.description && (
            <CardDescription className="text-base">
              {lesson.description}
            </CardDescription>
          )}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {lesson.metadata.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 text-[0.65rem]
                           bg-muted/60 text-muted-foreground rounded-full px-2 py-0.5"
              >
                <Tag className="size-2.5" />
                {tag}
              </span>
            ))}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {crossTrackGap.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-3 py-2">
              <BookOpen className="size-3.5 shrink-0 mt-0.5 text-primary" />
              <span>
                This lesson builds on {crossTrackGap.length} foundation
                {crossTrackGap.length > 1 ? 's' : ''} from the {crossTrackTitles.join(' & ')}{' '}
                track{crossTrackTitles.length > 1 ? 's' : ''}. New to {crossTrackTitles[0]}?{' '}
                <Link
                  to={`/lesson/${crossTrackGap[0].id}`}
                  className="text-primary font-medium hover:underline"
                >
                  Start with {crossTrackGap[0].title}
                </Link>{' '}
                — or keep reading; each idea is summarized inline and nothing is locked.
              </span>
            </div>
          )}
          <div className="rounded-lg border border-border bg-muted/10 p-6">
            {contentState === 'ready' ? (
              <>
                <MarkdownRenderer
                  markdown={lesson.content.markdown}
                  widgets={lesson.content.widgets}
                  showAITutor
                  onAskAI={handleAskAI}
                  onExplainThisDiagram={handleExplainDiagram}
                  lessonId={lesson.id}
                />
                {/* IntersectionObserver lives inside this component; it watches
                    rendered [data-section-title] elements and reports the
                    currently visible section title up to Lesson state. */}
                <SectionObserver
                  onVisibleSection={setCurrentSection}
                />
              </>
            ) : contentState === 'error' ? (
              <div className="py-10 text-center space-y-3" role="alert">
                <AlertTriangle className="size-7 text-destructive mx-auto" />
                <p className="text-sm text-muted-foreground">
                  This lesson&apos;s content could not be loaded — usually a flaky
                  connection while fetching its module.
                </p>
                <Button variant="outline" size="sm" onClick={retry} className="gap-1.5">
                  <RefreshCw className="size-3.5" /> Retry
                </Button>
              </div>
            ) : (
              <div className="space-y-3" aria-busy="true" aria-label="Loading lesson content">
                <div className="h-4 w-2/3 rounded bg-muted animate-pulse" />
                <div className="h-4 w-full rounded bg-muted animate-pulse" />
                <div className="h-4 w-5/6 rounded bg-muted animate-pulse" />
                <div className="h-32 w-full rounded-lg bg-muted animate-pulse" />
                <div className="h-4 w-1/2 rounded bg-muted animate-pulse" />
              </div>
            )}
          </div>

          {contentState === 'ready' && lesson.rubric && (
            <RubricPanel
              lessonId={lesson.id}
              rubric={lesson.rubric}
              widgets={lesson.content.widgets}
            />
          )}

          {contentState === 'ready' && keyTerms.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-foreground flex items-center gap-1.5">
                <BookMarked className="size-4 text-primary" />
                Key terms in this lesson
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {keyTerms.map((t) => (
                  <Link
                    key={t.slug}
                    to={`/glossary#${t.slug}`}
                    title={t.definition}
                    className="text-xs bg-muted/60 text-muted-foreground rounded-full px-2.5 py-1 hover:bg-muted hover:text-foreground transition-colors"
                  >
                    {t.term}
                  </Link>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Plain-language definitions, each linked to the lessons that teach it.{' '}
                <Link to="/glossary" className="text-primary hover:underline">
                  Open the full glossary
                </Link>
                .
              </p>
            </div>
          )}

          {lesson.prerequisites.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-foreground">
                Recommended first
              </h3>
              <p className="text-xs text-muted-foreground">
                {getPrereqGap(lesson.id).length > 0
                  ? 'These lessons build the vocabulary used here — recommendations, not locks. You can start right here if you already know the material.'
                  : 'You have completed every recommended lesson — you are fully prepared for this one.'}
              </p>

              {/* Cross-track foundations: a System Design lesson that leans on
                  Backend says so explicitly, so a learner who came only for this
                  track knows where each prerequisite lives. Derived from the DAG. */}
              {crossTrackTitles.map((title) => {
                const group = crossTrackPrereqs.filter((p) => p.trackTitle === title);
                return (
                  <div key={title} className="space-y-1.5">
                    <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                      <BookOpen className="size-3.5 text-primary" />
                      Foundations from the {title} track
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {group.map((p) => (
                        <Link
                          key={p.id}
                          to={`/lesson/${p.id}`}
                          className="inline-flex items-center gap-1.5 text-xs bg-muted rounded-full px-3 py-1 transition-colors hover:bg-muted/80"
                        >
                          {p.completed ? (
                            <CheckCircle2 className="size-3 text-green-600 dark:text-green-400" />
                          ) : (
                            <CirclePlay className="size-3 text-primary" />
                          )}
                          {p.title}
                          <span className="text-[0.6rem] text-muted-foreground border-l border-border pl-1.5">
                            {title}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}

              {/* Same-track prerequisites keep the original flat list. */}
              {sameTrackPrereqs.length > 0 && (
                <div className="space-y-1.5">
                  {crossTrackTitles.length > 0 && (
                    <p className="text-xs font-medium text-foreground">In this track</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {sameTrackPrereqs.map((p) => (
                      <Link
                        key={p.id}
                        to={`/lesson/${p.id}`}
                        className="inline-flex items-center gap-1.5 text-xs bg-muted rounded-full px-3 py-1 transition-colors hover:bg-muted/80"
                      >
                        {p.completed ? (
                          <CheckCircle2 className="size-3 text-green-600 dark:text-green-400" />
                        ) : (
                          <CirclePlay className="size-3 text-primary" />
                        )}
                        {p.title}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* End-of-lesson CTA — helps users who scrolled to the bottom
              discover the AI tutor */}
          {!aiOpen && (
            <button
              onClick={() => {
                setPrefilledMessage(
                  `I just finished reading "${lesson.title}". Can you quiz me on the key concepts to make sure I understood everything?`
                );
                setAiOpen(true);
              }}
              className="w-full flex items-center gap-3 p-4 rounded-lg border
                         border-dashed border-primary/40 bg-primary/5
                         hover:bg-primary/10 transition-colors text-left group"
            >
              <div
                className="w-10 h-10 rounded-full bg-primary/20 flex items-center
                           justify-center group-hover:bg-primary/30 transition-colors"
              >
                <MessageCircle className="size-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-foreground">
                  Review what you learned
                </div>
                <div className="text-xs text-muted-foreground">
                  Ask the AI Tutor to quiz you on "{lesson.title}"
                </div>
              </div>
              <ChevronRight className="size-4 text-muted-foreground group-hover:text-primary transition-colors" />
            </button>
          )}
        </CardContent>

        <CardFooter className="flex-col gap-3 items-stretch">
          <>
              <div className="flex gap-2 w-full">
                <Button
                  onClick={toggleComplete}
                  variant={isCompleted ? 'outline' : 'default'}
                  size="lg"
                  className="flex-1"
                >
                  {isCompleted ? (
                    <>
                      <CheckCircle2 className="size-4 mr-1" /> Mark Incomplete
                    </>
                  ) : (
                    'Mark Complete'
                  )}
                </Button>
                {/* P6: uses the browser print pipeline, so the PDF is real text. */}
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => window.print()}
                  className="shrink-0"
                  title="Print or save this lesson as PDF"
                >
                  <Printer className="size-4" />
                  <span className="ml-1.5 hidden sm:inline">PDF</span>
                </Button>
              </div>

              {/* Prev / Next navigation */}
              <div className="flex gap-2 w-full">
                {prevLesson && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 justify-start"
                    onClick={() => navigate(`/lesson/${prevLesson.id}`)}
                  >
                    <ChevronLeft className="size-4 mr-1" />
                    <span className="truncate">{prevLesson.title}</span>
                  </Button>
                )}
                {nextLesson && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 justify-end"
                    onClick={() => navigate(`/lesson/${nextLesson.id}`)}
                  >
                    <span className="truncate">{nextLesson.title}</span>
                    <ChevronRight className="size-4 ml-1" />
                  </Button>
                )}
              </div>
            </>
        </CardFooter>
      </Card>

      {/* Phone quick-action bar: completion + prev/next stay reachable without
          scrolling past a 2,000-word lesson. sm+ keeps the in-card footer only.
          Accessible names differ from the footer buttons so the two controls are
          distinguishable in the accessibility tree; the bar is display:none at
          sm+ and leaves the tree entirely. The tutor FAB is lifted above this
          bar in index.css (body:has(...) .tutor-fab). */}
      <div
        data-testid="lesson-mobile-bar"
        className="fixed inset-x-0 bottom-0 z-40 sm:hidden border-t border-border
                   bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85
                   pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-center gap-2 px-3 py-2">
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0"
            disabled={!prevLesson}
            aria-label="Previous lesson"
            title={prevLesson?.title}
            onClick={() => prevLesson && navigate(`/lesson/${prevLesson.id}`)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            variant={isCompleted ? 'outline' : 'default'}
            className="min-h-11 flex-1"
            aria-pressed={isCompleted}
            aria-label={isCompleted ? 'Mark lesson incomplete' : 'Mark lesson complete'}
            onClick={toggleComplete}
          >
            {isCompleted ? (
              <>
                <CheckCircle2 className="size-4 mr-1 text-green-600 dark:text-green-400" />
                Completed
              </>
            ) : (
              'Mark complete'
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 shrink-0"
            disabled={!nextLesson}
            aria-label="Next lesson"
            title={nextLesson?.title}
            onClick={() => nextLesson && navigate(`/lesson/${nextLesson.id}`)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      <FloatingAITutor
          open={aiOpen}
          onOpenChange={handleAiOpenChange}
          lessonId={lesson.id}
          lessonTitle={lesson.title}
          lessonDescription={lesson.description}
          lessonContent={contentState === 'ready' ? lesson.content.markdown : ''}
          moduleName={moduleName}
          tags={lesson.metadata.tags}
          currentSection={currentSection}
          sectionTitles={sectionTitles}
          prefilledMessage={prefilledMessage}
      />
    </div>
  );
}

// ─── Section Observer ──────────────────────────────────────────────────────

/**
 * Watches all [data-section-title] elements in the document and reports
 * the currently most-visible section title via callback.
 *
 * Uses IntersectionObserver for performance (no scroll handlers).
 * Re-observes whenever the DOM mutates (e.g., navigation to a new lesson)
 * via a MutationObserver.
 */
function SectionObserver({
  onVisibleSection,
}: {
  onVisibleSection: (section: string | undefined) => void;
}) {
  const callbackRef = useRef(onVisibleSection);
  // Assigned in an effect: mutating a ref during render is unsafe under
  // concurrent rendering (the render can be thrown away after the write).
  useEffect(() => {
    callbackRef.current = onVisibleSection;
  }, [onVisibleSection]);

  useEffect(() => {
    // Track which sections are currently intersecting + their ratios
    const visibleSections = new Map<string, number>();

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const title =
            (entry.target as HTMLElement).dataset.sectionTitle || '';
          if (!title) continue;
          if (entry.isIntersecting) {
            visibleSections.set(title, entry.intersectionRatio);
          } else {
            visibleSections.delete(title);
          }
        }

        // Pick the section with highest ratio (or undefined if none)
        let best: string | undefined;
        let bestRatio = 0;
        visibleSections.forEach((ratio, title) => {
          if (ratio > bestRatio) {
            best = title;
            bestRatio = ratio;
          }
        });
        callbackRef.current(best);
      },
      {
        // Trigger at multiple thresholds for better "most visible" resolution
        threshold: [0, 0.25, 0.5, 0.75, 1],
        rootMargin: '-80px 0px -40% 0px', // offset for sticky header
      }
    );

    const observe = () => {
      io.disconnect();
      document
        .querySelectorAll<HTMLElement>('[data-section-title]')
        .forEach((el) => io.observe(el));
    };

    observe();

    // Re-observe when DOM changes (e.g., HMR, lazy-loaded widgets)
    const mo = new MutationObserver(() => observe());
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  return null;
}

function StatusBadge({ status }: { status: LessonStatus }) {
  const config = {
    completed: {
      variant: 'default' as const,
      icon: CheckCircle2,
      label: 'Completed',
      className:
        'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
    },
    available: {
      variant: 'secondary' as const,
      icon: CirclePlay,
      label: 'Available',
      className: '',
    },
    locked: {
      variant: 'outline' as const,
      icon: Lock,
      label: 'Locked',
      className: '',
    },
  };
  const { variant, icon: Icon, label, className } = config[status];
  return (
    <Badge variant={variant} className={className}>
      <Icon className="size-3" />
      {label}
    </Badge>
  );
}

function DifficultyBadge({
  difficulty,
}: {
  difficulty: 'beginner' | 'intermediate' | 'advanced';
}) {
  const config = {
    beginner: {
      label: 'Beginner',
      className:
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
    },
    intermediate: {
      label: 'Intermediate',
      className:
        'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
    },
    advanced: {
      label: 'Advanced',
      className:
        'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
    },
  };
  const { label, className } = config[difficulty];
  return (
    <Badge variant="secondary" className={`text-[0.65rem] ${className}`}>
      {label}
    </Badge>
  );
}
