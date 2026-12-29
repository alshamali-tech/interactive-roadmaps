import { useNavigate, useParams } from 'react-router-dom';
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
import { tracks } from '@/curriculum/graph';
import { useProgressStore } from '@/engine/progress';
import {
  BookOpen,
  Clock,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Flame,
  Hash,
  Sparkles,
  FolderOpen,
  GraduationCap,
  MessageSquareText,
  Map as MapIcon,
  Zap,
} from 'lucide-react';
import type { Difficulty } from '@/curriculum/schema';
import { usePageMeta } from '@/hooks/usePageMeta';
import { formatDuration } from '@/lib/duration';

export function Home() {
  const navigate = useNavigate();
  const { trackId } = useParams();
  const { completedLessons, getLessonStatus } = useProgressStore();

  // Filter tracks if a specific trackId is in the URL
  const displayTracks = trackId
    ? tracks.filter((t) => t.id === trackId)
    : tracks;

  const activeTrack = trackId ? displayTracks[0] : undefined;

  // First-paint promise: concrete totals + a one-tap start, so a visitor knows
  // what this is and can begin within seconds (no signup, no AI key required).
  const allLessons = tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons));
  const totalLessonsAll = allLessons.length;
  const totalWidgetsAll = allLessons.reduce((s, l) => s + l.content.widgets.length, 0);
  const startFirstTrack = () => {
    const t = tracks[0];
    if (!t) return;
    const lessons = t.modules.flatMap((m) => m.lessons);
    const next = lessons.find((l) => getLessonStatus(l.id) === 'available') ?? lessons[0];
    if (next) navigate(`/lesson/${next.id}`);
  };

  // P3: pages own their document head.
  usePageMeta({
    title: activeTrack
      ? `${activeTrack.title} · Interactive Roadmaps`
      : 'Interactive Roadmaps — learn engineering by doing',
    description:
      activeTrack?.description ??
      'Free, offline-friendly interactive engineering courses: AI tutor, live sandboxes, broken-code drills, trade-off simulations and diagrams. Bring your own model.',
  });

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {trackId && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/')}
          className="-ml-2 text-muted-foreground"
        >
          <ArrowLeft className="size-4 mr-1" />
          All tracks
        </Button>
      )}
      {/* Hero — the 3-second promise */}
      <div className="space-y-4">
        <Badge variant="secondary" className="text-xs font-medium">
          🚀 Free · offline-friendly · no signup
        </Badge>
        <h1 className="text-3xl md:text-5xl font-bold text-foreground tracking-tight text-balance">
          {trackId
            ? displayTracks[0]?.title ?? 'Track'
            : 'Learn engineering by doing, not by watching.'}
        </h1>
        <p className="text-muted-foreground text-lg max-w-2xl">
          {trackId
            ? displayTracks[0]?.description ?? ''
            : 'Interactive lessons with live sandboxes, broken-code drills, trade-off simulations and diagrams. Every lesson is open and works without an AI key — connect your own model only if you want a tutor.'}
        </p>
        {!trackId && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
            <Button size="lg" onClick={startFirstTrack} className="gap-2">
              Start learning free
              <ArrowRight className="size-4" />
            </Button>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="size-4" />
                {totalLessonsAll} lessons
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Zap className="size-4" />
                {totalWidgetsAll} interactive widgets
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-4 text-green-600 dark:text-green-400" />
                Works offline
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Overall Progress */}
      <div className="flex items-center gap-4 text-sm text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="size-4 text-green-500" />
          <span>
            <strong className="text-foreground">{completedLessons.length}</strong> lessons
            completed
          </span>
        </div>
      </div>

      {/* Track Cards */}
      <h2 className="text-xl font-semibold text-foreground">Learning Tracks</h2>
      <div className="grid md:grid-cols-2 gap-6">
        {displayTracks.map((track) => {
          const totalLessons = track.modules.reduce((sum, m) => sum + m.lessons.length, 0);
          const totalDuration = track.modules.reduce(
            (sum, m) =>
              sum +
              m.lessons.reduce((s, l) => s + l.metadata.estimatedMinutes, 0),
            0
          );

          const allTags = Array.from(
            new Set(track.modules.flatMap((m) => m.lessons.flatMap((l) => l.metadata.tags)))
          ).slice(0, 5);

          const difficultyOrder: Record<Difficulty, number> = {
            beginner: 0,
            intermediate: 1,
            advanced: 2,
          };
          const maxDifficulty = track.modules
            .flatMap((m) => m.lessons.map((l) => l.metadata.difficulty))
            .reduce<Difficulty>(
              (max, d) => (difficultyOrder[d] > difficultyOrder[max] ? d : max),
              'beginner'
            );

          const trackLessonIds = track.modules.flatMap((m) => m.lessons.map((l) => l.id));
          const completedInTrack = trackLessonIds.filter((id) =>
            completedLessons.includes(id)
          ).length;

          const progressPercent =
            totalLessons > 0 ? Math.round((completedInTrack / totalLessons) * 100) : 0;

          return (
            <Card key={track.id} className="hover:shadow-lg transition-shadow">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-xl">{track.title}</CardTitle>
                  <DifficultyBadge difficulty={maxDifficulty} />
                </div>
                <CardDescription>{track.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="size-4" />
                    {totalLessons} lessons
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="size-4" />
                    {formatDuration(totalDuration)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Hash className="size-4" />
                    {track.modules.length} modules
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {allTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center text-xs bg-muted/60 text-muted-foreground rounded-full px-2 py-0.5"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Progress</span>
                    <span>{progressPercent}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${track.title} progress`}
                    className="h-2 bg-muted rounded-full overflow-hidden"
                  >
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-500 motion-reduce:transition-none"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  {(trackId ? track.modules : track.modules.slice(0, 5)).map((mod) => {
                    const modCompleted = mod.lessons.filter(
                      (l) => completedLessons.includes(l.id)
                    ).length;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() =>
                          mod.lessons[0] && navigate(`/lesson/${mod.lessons[0].id}`)
                        }
                        title={`Open ${mod.title}`}
                        className="w-full text-left text-xs text-muted-foreground bg-muted/50 hover:bg-muted rounded-md px-3 py-2 flex items-center justify-between transition-colors"
                      >
                        <div>
                          <span className="font-medium text-foreground">{mod.title}</span>
                          <span className="ml-2">— {mod.lessons.length} lessons</span>
                        </div>
                        {modCompleted > 0 && (
                          <span className="text-green-700 dark:text-green-400 font-medium">
                            {modCompleted}/{mod.lessons.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {!trackId && track.modules.length > 5 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full text-xs text-muted-foreground"
                      onClick={() => navigate(`/track/${track.id}`)}
                    >
                      View all {track.modules.length} modules
                      <ArrowRight className="size-3 ml-1" />
                    </Button>
                  )}
                </div>
              </CardContent>
              <CardFooter className="flex gap-2">
                <Button
                  onClick={() => {
                    // Navigate to the FIRST UNCOMPLETED available lesson,
                    // falling back to the first lesson if all are done
                    const allLessons = track.modules.flatMap((m) => m.lessons);
                    const nextLesson = allLessons.find(
                      (l) => getLessonStatus(l.id) === 'available'
                    );
                    const fallback = allLessons[0];
                    const target = nextLesson ?? fallback;
                    if (target) {
                      const status = getLessonStatus(target.id);
                      if (status !== 'locked') {
                        navigate(`/lesson/${target.id}`);
                        return;
                      }
                    }
                    navigate('/');
                  }}
                  className="flex-1"
                >
                  {completedInTrack > 0 ? 'Continue Track' : 'Start Track'}
                  <ArrowRight className="size-4 ml-1" />
                </Button>
                <Button
                  variant="outline"
                  onClick={() => navigate(`/track/${track.id}/map`)}
                  aria-label={`Open the ${track.title} roadmap`}
                  title="Open the roadmap"
                  className="gap-1.5"
                >
                  <MapIcon className="size-4" />
                  <span className="hidden sm:inline">Roadmap</span>
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>

      {/* Optional AI-powered extras — below the free curriculum, never the first thing a visitor sees */}
      <div className="space-y-3">
        <h2 className="text-xl font-semibold text-foreground">Beyond the curriculum</h2>
        <p className="text-sm text-muted-foreground">
          These two tools use your own connected model. The courses above never require one.
        </p>
        <div className="grid md:grid-cols-2 gap-6">
          <Card className="bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border-primary/20">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="p-2 bg-primary/20 rounded-lg">
                  <Sparkles className="size-5 text-primary" />
                </div>
                <div>
                  <CardTitle className="text-xl">Generate Your Own Course</CardTitle>
                  <CardDescription>
                    Transform any article, blog post, or documentation into an interactive learning
                    experience
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex gap-3">
              <Button onClick={() => navigate('/generate')} className="flex-1">
                <Sparkles className="size-4 mr-2" />
                Generate New Course
              </Button>
              <Button onClick={() => navigate('/my-courses')} variant="outline" className="flex-1">
                <FolderOpen className="size-4 mr-2" />
                My Courses
              </Button>
            </CardContent>
          </Card>

          <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/20 rounded-lg">
                  <GraduationCap className="size-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <CardTitle className="text-xl">Study with Prof. Stack</CardTitle>
                  <CardDescription>
                    Chunked tutoring on any narrow topic: you predict first, get corrected, and your
                    weak spots come back two sessions later
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <Button
                onClick={() => navigate('/study')}
                variant="outline"
                className="w-full border-emerald-500/30 hover:border-emerald-500/60"
              >
                <MessageSquareText className="size-4 mr-2" />
                Start a study session
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function DifficultyBadge({ difficulty }: { difficulty: Difficulty }) {
  const config = {
    beginner: {
      label: 'Beginner',
      icon: BookOpen,
      className:
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
    },
    intermediate: {
      label: 'Intermediate',
      icon: Flame,
      className:
        'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
    },
    advanced: {
      label: 'Advanced',
      icon: Flame,
      className:
        'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
    },
  };
  const { label, icon: Icon, className } = config[difficulty];
  return (
    <Badge variant="secondary" className={`text-xs ${className}`}>
      <Icon className="size-3" />
      {label}
    </Badge>
  );
}
