import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllCustomCourses, deleteCustomCourse } from '@/engine/localCourses';
import { downloadCourseShare, importCourseShare } from '@/engine/backup';
import { openSettings } from '@/components/core/settingsGate';
import { clearLessonHistory, pruneHistory, scopedLessonId } from '@/engine/generationHistory';
import { clearConversationsMatching } from '@/engine/chatHistory';
import { track } from '@/engine/analytics';
import { LearningStatsPanel } from '@/components/core/LearningStatsPanel';
import { isResumable, loadSession, pendingLessonCount } from '@/engine/generationSession';
import type { GenerationSession } from '@/engine/generationSession';
import type { CustomCourse } from '@/engine/localCourses';
import { useProgressStore } from '@/engine/progress';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Download,
  FolderOpen,
  PlayCircle,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import { usePageMeta } from '@/hooks/usePageMeta';

/** Same namespacing CustomCourse uses — see invariant 9 in AGENTS.md. */
function lessonKey(courseId: string, lessonId: string): string {
  return `custom:${courseId}:${lessonId}`;
}

export function MyCourses() {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<CustomCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<GenerationSession | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const aliveRef = useRef(true);
  const completedLessons = useProgressStore((state) => state.completedLessons);

  usePageMeta({
    title: 'My Courses · Interactive Roadmaps',
    description:
      'Courses you generated from your own notes, docs and articles — stored locally in this browser, ready offline.',
  });

  useEffect(() => {
    aliveRef.current = true;

    const run = async () => {
      try {
        const allCourses = await getAllCustomCourses();
        if (aliveRef.current) setCourses(allCourses);
      } catch (err) {
        console.error('Failed to load courses:', err);
        if (aliveRef.current) {
          setLoadError(
            err instanceof Error
              ? `Could not read your courses (${err.message}). Private browsing or a full IndexedDB is the usual cause.`
              : 'Could not read your courses.'
          );
        }
      } finally {
        if (aliveRef.current) setLoading(false);
      }
    };

    void run();
    // Age out abandoned stage journals (S8) — nothing else calls this.
    void pruneHistory();
    // A generation interrupted before its first save has no course row to show it,
    // so this is the only place a learner can find out work is waiting.
    const resumable = loadSession();
    if (aliveRef.current && isResumable(resumable)) setPending(resumable);

    return () => {
      aliveRef.current = false;
    };
  }, []);

  const progressByCourse = useMemo(() => {
    const completed = new Set(completedLessons);
    return new Map(
      courses.map((course) => {
        const keys = course.lessons.map((lesson) => lessonKey(course.id, lesson.id));
        return [
          course.id,
          {
            done: keys.filter((key) => completed.has(key)).length,
            // "Continue" must mean the first lesson still unfinished, not `done + 1`:
            // a learner who jumped ahead would be sent past the ones they skipped.
            next: keys.findIndex((key) => !completed.has(key)),
          },
        ];
      })
    );
  }, [courses, completedLessons]);

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Are you sure you want to delete "${title}"?`)) {
      return;
    }

    try {
      // Delete the S8 stage journal for this course's lessons too — removing only
      // the course row left those IndexedDB records orphaned permanently.
      const target = courses.find((c) => c.id === id);
      if (target) {
        // Scoped by course title: generated lessons are all `lesson-1, lesson-2, …`,
        // so clearing by bare id deleted every other course's resume journal too.
        await Promise.all(
          target.lessons.map((lesson) =>
            clearLessonHistory(scopedLessonId(target.title, lesson.id))
          )
        );
      }
      await deleteCustomCourse(id);
      // Tutor conversations about this course are keyed by course id in localStorage,
      // so deleting the IndexedDB row alone left every chat about it behind.
      const chats = clearConversationsMatching(`custom:${id}:`);
      setCourses(courses.filter((c) => c.id !== id));
      track('course_deleted', { lessons: target?.lessons.length ?? 0, chats });
    } catch (err) {
      console.error('Failed to delete course:', err);
      setLoadError('The course could not be deleted. Try again.');
    }
  };

  /** Share one course: content only, no progress/keys (see engine/backup.ts). */
  const handleShare = (course: CustomCourse) => {
    try {
      const name = downloadCourseShare(course);
      setNotice(`Saved ${name} — it carries the course only, never your progress or API keys.`);
    } catch (err) {
      console.error('Failed to export course:', err);
      setLoadError('The course could not be exported. Try again.');
    }
  };

  /** Import a shared course as a NEW course; existing courses/progress untouched. */
  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const res = await importCourseShare(text);
      const all = await getAllCustomCourses();
      if (!aliveRef.current) return;
      setCourses(all);
      setLoadError(null);
      setNotice(`Imported “${res.title}” — ${res.lessons} lesson(s), added as a new course.`);
    } catch (err) {
      if (!aliveRef.current) return;
      setLoadError(
        err instanceof Error ? err.message : 'That course file could not be imported.'
      );
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-4 sm:p-8">
        <div className="h-9 w-64 mb-2 rounded-md bg-muted animate-pulse" />
        <div className="h-4 w-80 mb-8 rounded-md bg-muted animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[0, 1, 2].map((n) => (
            <div key={n} className="h-44 rounded-lg bg-muted animate-pulse" />
          ))}
        </div>
        <p className="sr-only" role="status">
          Loading your courses…
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
        <div>
          <h1 className="text-2xl sm:text-4xl font-bold mb-2">My Custom Courses</h1>
          <p className="text-muted-foreground">
            Courses you've generated from articles, documentation, and notes
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleImportFile(file);
            }}
          />
          <Button
            variant="outline"
            onClick={() => fileRef.current?.click()}
            className="gap-1.5"
            title="Import a course file someone shared with you"
          >
            <Upload className="size-4" />
            Import course
          </Button>
          <Button onClick={() => navigate('/generate')} className="gap-1.5">
            <Plus className="size-4" />
            Generate New Course
          </Button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="mb-6 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground"
        >
          {notice}
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-2 rounded-lg border border-destructive/40
                     bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <AlertCircle className="size-4 mt-0.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {pending && (
        <Card className="mb-6 border-primary/30 bg-primary/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="text-sm font-medium text-foreground">
                “{pending.plan.title}” is part-generated
              </p>
              <p className="text-xs text-muted-foreground">
                {pending.generatedLessons.length} of {pending.plan.lessons.length} lessons finished
                ({pendingLessonCount(pending)} still to go). Resuming costs no extra calls for the
                stages already done.
              </p>
            </div>
            <Button size="sm" onClick={() => navigate('/generate')} className="gap-1.5">
              <PlayCircle className="size-4" />
              Resume generation
            </Button>
          </CardContent>
        </Card>
      )}

      {/* What this browser recorded about your learning */}
      <div className="mb-8">
        <LearningStatsPanel />
      </div>

      {courses.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <FolderOpen className="mx-auto mb-4 size-12 text-muted-foreground/50" />
            <h2 className="text-2xl font-semibold mb-2">No courses yet</h2>
            <p className="text-muted-foreground mb-6 max-w-md mx-auto">
              Generate your first interactive course from any article or documentation. It stays in
              this browser and works offline.
            </p>
            <Button size="lg" onClick={() => navigate('/generate')} className="gap-2">
              <Plus className="size-4" />
              Generate Your First Course
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map((course) => {
            const { done, next } = progressByCourse.get(course.id) ?? { done: 0, next: 0 };
            const percent = course.lessons.length
              ? Math.round((done / course.lessons.length) * 100)
              : 0;

            return (
              <Card key={course.id} className="hover:shadow-lg transition-shadow">
                <CardHeader>
                  <CardTitle className="text-lg line-clamp-2">
                    {course.title}
                  </CardTitle>
                  {course.description && (
                    <CardDescription className="line-clamp-2">{course.description}</CardDescription>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <BookOpen className="size-3.5" />
                      {course.lessons.length} lessons
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="size-3.5" />
                      {new Date(course.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[0.7rem] text-muted-foreground">
                      <span>
                        {done} of {course.lessons.length} complete
                      </span>
                      {percent === 100 && <span className="text-green-600 dark:text-green-400">done</span>}
                    </div>
                    <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-500"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                </CardContent>
                <CardFooter className="gap-2">
                  <Button
                    onClick={() =>
                      navigate(`/course/${course.id}${next > 0 ? `?l=${next + 1}` : ''}`)
                    }
                    className="flex-1"
                  >
                    {done > 0 && done < course.lessons.length ? 'Continue' : 'Open Course'}
                  </Button>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={() => handleShare(course)}
                    aria-label={`Export ${course.title} as a shareable course file`}
                    title="Export this course (content only)"
                  >
                    <Download className="size-4" />
                  </Button>
                  <Button
                    variant="destructive"
                    size="icon-sm"
                    onClick={() => void handleDelete(course.id, course.title)}
                    aria-label={`Delete ${course.title}`}
                    title="Delete course"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-8 text-xs text-muted-foreground">
        Moving to another device?{' '}
        <button
          type="button"
          onClick={openSettings}
          className="text-primary underline underline-offset-2 hover:text-primary/80"
        >
          Export your data
        </button>{' '}
        — Settings → Your Data writes everything on this page into one file you can import anywhere.
      </p>
    </div>
  );
}
