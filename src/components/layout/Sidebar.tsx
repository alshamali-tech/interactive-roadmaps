import { NavLink, useLocation } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useProgressStore } from '@/engine/progress';
import {
  useContentUpdatesStore,
  classifyLesson,
  type LessonUpdateStatus,
} from '@/engine/contentUpdates';
import { tracks } from '@/curriculum/graph';
import { cn } from '@/lib/utils';
import {
  Lock,
  CheckCircle2,
  CirclePlay,
  BookOpen,
  X,
  ChevronRight,
  ChevronDown,
  Package,
  PanelLeftClose,
  PanelLeft,
  Search,
  Map as MapIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NAV_ITEMS } from './navItems';
import { useSidebarStore } from './sidebarStore';
import { useFocusTrap } from '@/hooks/useFocusTrap';

export function Sidebar() {
  const getLessonStatus = useProgressStore((s) => s.getLessonStatus);
  const completedLessons = useProgressStore((s) => s.completedLessons);
  const open = useSidebarStore((s) => s.open);
  const close = useSidebarStore((s) => s.close);
  const desktopCollapsed = useSidebarStore((s) => s.desktopCollapsed);
  const toggleDesktop = useSidebarStore((s) => s.toggleDesktop);
  const toggleModule = useSidebarStore((s) => s.toggleModule);
  const expandedModules = useSidebarStore((s) => s.expandedModules);
  const activeTrackId = useSidebarStore((s) => s.activeTrackId);
  const setActiveTrack = useSidebarStore((s) => s.setActiveTrack);
  const setModulesExpanded = useSidebarStore((s) => s.setModulesExpanded);
  const location = useLocation();
  const [query, setQuery] = useState('');

  // ── One track at a time ────────────────────────────────────────────────
  // A 122-lesson backend track plus the planned System Design and Architecture
  // tracks is not a scrollable list. The switcher shows one track; navigating
  // to a lesson follows its track; the filter box jumps across modules.
  const lessonTrackId = useMemo(() => {
    const match = location.pathname.match(/\/lesson\/([^/]+)/);
    if (!match) return null;
    for (const t of tracks) {
      if (t.modules.some((m) => m.lessons.some((l) => l.id === match[1]))) return t.id;
    }
    return null;
  }, [location.pathname]);

  const activeTrack =
    tracks.find((t) => t.id === activeTrackId) ??
    tracks.find((t) => t.id === lessonTrackId) ??
    tracks[0];

  const filtering = query.trim().length > 0;
  const q = query.trim().toLowerCase();
  const visibleModules = useMemo(() => {
    if (!activeTrack) return [];
    if (!filtering) return activeTrack.modules;
    return activeTrack.modules.filter((m) =>
      m.lessons.some((l) => l.title.toLowerCase().includes(q))
    );
  }, [activeTrack, filtering, q]);

  const trackLessonIds = activeTrack
    ? activeTrack.modules.flatMap((m) => m.lessons.map((l) => l.id))
    : [];
  const trackTotal = trackLessonIds.length;
  const trackCompleted = trackLessonIds.filter((id) =>
    completedLessons.includes(id)
  ).length;
  const trackPercent =
    trackTotal > 0 ? Math.round((trackCompleted / trackTotal) * 100) : 0;
  const moduleIds = activeTrack ? activeTrack.modules.map((m) => m.id) : [];

  // ── Content-update badges (NEW / UPDATED) ──
  const seenFingerprints = useContentUpdatesStore((s) => s.seen);
  const baselineDone = useContentUpdatesStore((s) => s.baselineDone);
  const ensureBaseline = useContentUpdatesStore((s) => s.ensureBaseline);
  // tracks is a module-level constant (TS + JSON bundles merged once at load).
  const allLessons = useMemo(
    () => tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons)),
    []
  );
  useEffect(() => {
    ensureBaseline(allLessons);
  }, [ensureBaseline, allLessons]);
  const updateStatuses = useMemo(() => {
    const map: Record<string, LessonUpdateStatus> = {};
    for (const lesson of allLessons) {
      map[lesson.id] = classifyLesson(lesson, seenFingerprints, baselineDone);
    }
    return map;
  }, [allLessons, seenFingerprints, baselineDone]);
  const newCount = Object.values(updateStatuses).filter((s) => s === 'new').length;
  const updatedCount = Object.values(updateStatuses).filter((s) => s === 'updated').length;

  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );

  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  // ── Mobile drawer behaviour ────────────────────────────────────────────
  // The drawer had a backdrop and `inert` when closed, but while open it did not
  // trap focus, did not close on Escape, and let the page behind scroll under the
  // finger — so a swipe meant to move the lesson list scrolled the lesson instead.
  const drawerRef = useRef<HTMLElement>(null);
  const drawerOpen = !isDesktop && open;
  useFocusTrap(drawerRef, drawerOpen);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen, close]);

  // Auto-expand modules containing current lesson, and follow its track
  useEffect(() => {
    const match = location.pathname.match(/\/lesson\/([^/]+)/);
    if (match) {
      const currentId = match[1];
      for (const track of tracks) {
        for (const mod of track.modules) {
          if (mod.lessons.some((l) => l.id === currentId)) {
            useSidebarStore.getState().setActiveTrack(track.id);
            if (!useSidebarStore.getState().isModuleExpanded(mod.id)) {
              useSidebarStore.getState().toggleModule(mod.id);
            }
          }
        }
      }
    }
  }, [location.pathname]);

  // Close sidebar on mobile when navigating
  useEffect(() => {
    if (!isDesktop && open) {
      close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const showSidebar = isDesktop ? !desktopCollapsed : open;

  return (
    <>
      {/* Mobile backdrop */}
      {!isDesktop && open && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
          onClick={close}
          aria-hidden="true"
        />
      )}

      {/* Collapsed desktop rail */}
      {isDesktop && desktopCollapsed && (
        <aside className="w-14 border-r border-border bg-card flex flex-col items-center py-3 sticky top-0 h-screen shrink-0">
          <button
            onClick={toggleDesktop}
            aria-label="Expand sidebar"
            className="p-2 rounded-md hover:bg-muted transition-colors mb-4"
          >
            <PanelLeft className="size-5 text-muted-foreground" />
          </button>
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              title={label}
              aria-label={label}
              className={({ isActive }) =>
                cn(
                  'p-2 rounded-md hover:bg-muted transition-colors',
                  isActive ? 'text-primary' : 'text-muted-foreground'
                )
              }
            >
              <Icon className="size-5" />
            </NavLink>
          ))}
        </aside>
      )}

      {/* Full sidebar panel */}
      <aside
        ref={drawerRef}
        // On mobile the closed drawer is only translated off-screen, so without
        // this the whole lesson list stays in the tab order behind the page.
        inert={!isDesktop && !showSidebar}
        aria-hidden={!isDesktop && !showSidebar}
        role={drawerOpen ? 'dialog' : undefined}
        aria-modal={drawerOpen ? true : undefined}
        aria-label={drawerOpen ? 'Navigation and lessons' : undefined}
        className={cn(
          'w-72 border-r border-border bg-card flex flex-col overflow-y-auto shrink-0',
          'transition-all duration-300 ease-in-out',
          isDesktop
            ? 'relative top-0 z-0 h-screen sticky top-0'
            : 'fixed top-0 left-0 h-full z-50',
          showSidebar
            ? 'translate-x-0'
            : !isDesktop
              ? '-translate-x-full'
              : 'hidden'
        )}
      >
        {/* Header with collapse button */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="size-4 text-primary shrink-0" />
            <span className="text-sm font-semibold text-foreground truncate">
              {isDesktop ? 'Curriculum' : 'Navigation'}
            </span>
          </div>
          <Button
            variant="ghost"
            // The drawer's dismiss control is the main way out on a phone; 28px is
            // too small a target for that.
            size={isDesktop ? 'icon-xs' : 'icon-sm'}
            onClick={isDesktop ? toggleDesktop : close}
            aria-label={isDesktop ? 'Collapse sidebar' : 'Close sidebar'}
          >
            {isDesktop ? (
              <PanelLeftClose className="size-4" />
            ) : (
              <X className="size-4" />
            )}
          </Button>
        </div>

        <nav className="p-3 border-b border-border space-y-0.5" aria-label="Sections">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <nav className="flex-1 p-4 space-y-6">
          <p className="text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground px-2">
            Curriculum
          </p>
          {(newCount > 0 || updatedCount > 0) && (
            <p className="px-2 text-[0.65rem] text-muted-foreground" role="status">
              {newCount > 0 && (
                <span className="font-semibold text-primary">{newCount} new</span>
              )}
              {newCount > 0 && updatedCount > 0 && ' · '}
              {updatedCount > 0 && (
                <span className="font-semibold text-amber-800 dark:text-amber-400">
                  {updatedCount} updated
                </span>
              )}
              {' '}since your last visit
            </p>
          )}
          {/* Track switcher + progress + filter + bulk expand */}
          <div className="px-2 space-y-2">
            <label className="sr-only" htmlFor="sidebar-track-select">
              Track
            </label>
            <select
              id="sidebar-track-select"
              value={activeTrack?.id ?? ''}
              onChange={(e) => setActiveTrack(e.target.value)}
              className="w-full rounded-md border border-border bg-background px-2 py-2 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            {activeTrack && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[0.65rem] text-muted-foreground">
                  <span>
                    {trackCompleted}/{trackTotal} lessons
                  </span>
                  <span>{trackPercent}%</span>
                </div>
                <div
                  className="h-1.5 bg-muted rounded-full overflow-hidden"
                  role="progressbar"
                  aria-valuenow={trackPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${activeTrack.title} progress`}
                >
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-500 motion-reduce:transition-none"
                    style={{ width: `${trackPercent}%` }}
                  />
                </div>
                <NavLink
                  to={`/track/${activeTrack.id}/map`}
                  className="inline-flex items-center gap-1.5 pt-0.5 text-[0.65rem] font-medium text-primary hover:text-primary/80"
                >
                  <MapIcon className="size-3" />
                  Track map
                </NavLink>
              </div>
            )}
            <div className="relative">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter lessons…"
                aria-label="Filter lessons"
                className="w-full rounded-md border border-border bg-background pl-8 pr-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModulesExpanded(moduleIds, true)}
                className="text-[0.65rem] text-muted-foreground hover:text-foreground transition-colors"
              >
                Expand all
              </button>
              <span className="text-muted-foreground/40 text-[0.65rem]">·</span>
              <button
                type="button"
                onClick={() => setModulesExpanded(moduleIds, false)}
                className="text-[0.65rem] text-muted-foreground hover:text-foreground transition-colors"
              >
                Collapse all
              </button>
            </div>
          </div>

          {activeTrack && (
            <div>
              {filtering && visibleModules.length === 0 && (
                <p className="px-2 text-xs text-muted-foreground italic">
                  No lessons match “{query}”.
                </p>
              )}
              {visibleModules.map((mod) => {
                const expanded = filtering || !!expandedModules[mod.id];
                const lessonsToShow = filtering
                  ? mod.lessons.filter((l) => l.title.toLowerCase().includes(q))
                  : mod.lessons;
                const moduleLessonIds = mod.lessons.map((l) => l.id);
                const completedInModule = moduleLessonIds.filter((id) =>
                  completedLessons.includes(id)
                ).length;
                const totalInModule = mod.lessons.length;
                const allCompleted = completedInModule === totalInModule;

                return (
                  <div key={mod.id} className="mb-2">
                    <button
                      onClick={() => toggleModule(mod.id)}
                      className={cn(
                        'w-full flex items-center gap-2 px-2 py-2.5 rounded-md text-left',
                        'hover:bg-muted/70 active:bg-muted transition-all group',
                        expanded && 'bg-muted/40'
                      )}
                      aria-expanded={expanded}
                    >
                      <div
                        className={cn(
                          'shrink-0 transition-transform duration-200',
                          expanded ? 'rotate-0' : '-rotate-90'
                        )}
                      >
                        <ChevronDown className="size-3.5 text-muted-foreground" />
                      </div>

                      <Package
                        className={cn(
                          'size-4 shrink-0 transition-colors',
                          allCompleted
                            ? 'text-green-600'
                            : expanded
                              ? 'text-primary'
                              : 'text-muted-foreground'
                        )}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-foreground truncate">
                          {mod.title}
                        </div>
                        <div className="text-[0.65rem] text-muted-foreground">
                          {completedInModule}/{totalInModule} lessons
                        </div>
                      </div>
                      {allCompleted && (
                        <CheckCircle2 className="size-3.5 text-green-600 shrink-0" />
                      )}
                    </button>

                    <div
                      className={cn(
                        'overflow-hidden transition-all duration-300 ease-in-out',
                        expanded
                          ? 'max-h-[500px] opacity-100'
                          : 'max-h-0 opacity-0'
                      )}
                    >
                      <div className="ml-4 mt-1 space-y-0.5 border-l border-border pl-2 py-1">
                        {lessonsToShow.map((lesson) => {
                          const status = getLessonStatus(lesson.id);
                          const rowClass = ({ isActive }: { isActive: boolean }) =>
                            cn(
                              'flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-all',
                              isActive
                                ? 'bg-primary/10 text-primary font-medium border-l-2 border-primary -ml-[11px] pl-[7px]'
                                : 'text-foreground/80 hover:bg-muted hover:text-foreground'
                            );

                          // Open curriculum: every lesson is a real link. Prerequisites
                          // are advice on the lesson page, never a lock here.
                          return (
                            <NavLink
                              key={lesson.id}
                              to={`/lesson/${lesson.id}`}
                              className={rowClass}
                            >
                              <StatusIcon status={status} />
                              <span className="truncate text-[0.8rem]">
                                {lesson.title}
                              </span>
                              <UpdateBadge status={updateStatuses[lesson.id]} />
                              <ChevronRight className="size-3 text-muted-foreground/50 ml-auto" />
                            </NavLink>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-border text-xs text-muted-foreground space-y-1">
          <p>© {new Date().getFullYear()} Interactive Roadmaps</p>
          <p className="text-[0.7rem]">
            Everything you make stays in this browser. Bring your own model.
          </p>
        </div>
      </aside>
    </>
  );
}

function StatusIcon({ status }: { status: 'locked' | 'available' | 'completed' }) {
  if (status === 'completed')
    return <CheckCircle2 className="size-3.5 text-green-600 shrink-0" />;
  if (status === 'available')
    return <CirclePlay className="size-3.5 text-primary shrink-0" />;
  return <Lock className="size-3.5 text-muted-foreground shrink-0" />;
}

/**
 * NEW = lesson added since this device's baseline/last visit.
 * UPDATED = content changed since the learner last opened it (hash-based, so
 * it works even when the author forgets to bump metadata.version).
 * Cleared by opening the lesson (Lesson.tsx marks it seen).
 */
function UpdateBadge({ status }: { status?: LessonUpdateStatus }) {
  if (status === 'new') {
    return (
      <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[0.55rem] font-bold uppercase tracking-wide text-primary">
        New
      </span>
    );
  }
  if (status === 'updated') {
    return (
      <span
        className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[0.55rem] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-400"
        title="Updated since you last opened it"
      >
        Updated
      </span>
    );
  }
  return null;
}
