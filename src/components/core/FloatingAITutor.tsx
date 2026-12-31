import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, X, Minimize2, Maximize2, Sparkles, GraduationCap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSettingsStore } from '@/engine/settings';
import { SocraticChat } from '@/components/universal/SocraticChat';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { StudySessionBar } from '@/components/core/StudySessionBar';
import { useStudyStore } from '@/engine/studyStore';

export interface FloatingAITutorProps {
  /** Controlled open state (owned by parent Lesson page) */
  open: boolean;
  /** Callback when the user opens/closes the panel */
  onOpenChange: (open: boolean) => void;
  lessonId: string;
  lessonTitle: string;
  lessonDescription?: string;
  lessonContent?: string;
  moduleName: string;
  tags: string[];
  /** Current H2 section title the user is viewing (from IntersectionObserver) */
  currentSection?: string;
  /** All H2 section titles in the lesson (for roadmap prompt) */
  sectionTitles?: string[];
  /** Pre-fill the chat input (e.g., when user clicks contextual "Ask AI") */
  prefilledMessage?: string;
}

/**
 * Floating AI Tutor — a slide-in chat panel anchored to the bottom-right
 * of the screen. Always discoverable via a FAB + Ctrl+K shortcut.
 *
 * Rendering: uses React Portal so parent CSS (transforms, filters,
 * fixed layouts) never interferes with positioning.
 *
 * State is controlled from the parent (Lesson page) so contextual
 * "Ask AI" prompts in the lesson content can open the panel.
 */
export function FloatingAITutor({
  open,
  onOpenChange,
  lessonId,
  lessonTitle,
  lessonDescription,
  lessonContent,
  moduleName,
  tags,
  currentSection,
  sectionTitles,
  prefilledMessage,
}: FloatingAITutorProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const activeStudyTopic = useStudyStore((state) => {
    const active = state.sessions.find((session) => session.id === state.activeSessionId);
    return active && !active.done ? active.config.topic : null;
  });
  /**
   * Which chat this panel is running. It used to be implied: any open study session
   * hijacked the panel, so a learner who started one earlier could no longer ask a
   * plain lesson question without finding the End button first.
   *
   * The initial value still honours a live session (resuming the loop is the point),
   * and `tab` — not a session-exists check — decides the mode, so switching is
   * always possible. Remounting on change is what rebuilds the system prompt.
   */
  const [tab, setTab] = useState<'tutor' | 'study'>(() => (activeStudyTopic ? 'study' : 'tutor'));
  const studying = tab === 'study' && !!activeStudyTopic;
  // `closing` is true during the exit animation, so the panel stays mounted
  // while it slides out. After the animation we call onOpenChange(false).
  const [closing, setClosing] = useState(false);
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isAIConnected = useSettingsStore((s) => s.isAIConnected);

  // ── Soft-keyboard fit (phones) ────────────────────────────────────────
  // On iOS the layout viewport does NOT shrink when the keyboard opens, so a
  // full-height panel keeps its composer hidden behind the keyboard. The visual
  // viewport does shrink: when it is meaningfully shorter than the layout
  // viewport, size the panel to it. jsdom has no visualViewport, so this is a
  // no-op in tests and on desktop.
  const [keyboardViewport, setKeyboardViewport] = useState<{ height: number; top: number } | null>(() => {
    const viewport = typeof window !== 'undefined' ? window.visualViewport : undefined;
    if (!viewport) return null;
    const keyboardOpen = window.innerHeight - viewport.height > 120;
    return keyboardOpen ? { height: viewport.height, top: viewport.offsetTop } : null;
  });
  useEffect(() => {
    const viewport = typeof window !== 'undefined' ? window.visualViewport : undefined;
    if (!viewport) return;
    const update = () => {
      const keyboardOpen = window.innerHeight - viewport.height > 120;
      setKeyboardViewport(keyboardOpen ? { height: viewport.height, top: viewport.offsetTop } : null);
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);

  const handleClose = () => {
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      onOpenChange(false);
    }, 300);
  };

  // ── Global keyboard shortcut: Ctrl+J / Cmd+J ────────────────────────────
  // (Ctrl+K is the cross-lesson search palette; the tutor moved to Ctrl+J so the
  // two never fight over the same chord on a lesson page.)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore when typing in other inputs
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        onOpenChange(!open);
      }
      if (e.key === 'Escape' && open && !closing) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // handleClose is recreated every render and only ever reads `onOpenChange`, so
    // listing it would re-bind the listener on each keystroke for no behaviour change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, closing, onOpenChange]);

  // ── Focus management ────────────────────────────────────────────────────
  // The trap keeps Tab inside the panel; the effect below still chooses the
  // initial target (the composer) and restores focus to the FAB on close.
  useFocusTrap(panelRef, open && !closing);

  useEffect(() => {
    if (open && !closing) {
      // Focus the textarea after the slide-in animation starts
      const timer = setTimeout(() => {
        const textarea = panelRef.current?.querySelector('textarea');
        if (textarea instanceof HTMLTextAreaElement) textarea.focus();
      }, 180);
      return () => clearTimeout(timer);
    } else if (!open && !closing) {
      // Return focus to FAB when fully closed (without scrolling the page).
      fabRef.current?.focus({ preventScroll: true });
    }
  }, [open, closing]);

  // ── Visibility decisions ────────────────────────────────────────────────
  const showFab = !open || closing; // hide FAB while panel is fully open
  const showPanel = open || closing; // keep panel mounted during exit animation

  // Derived rather than reset from an effect on `open`: a closed panel cannot be
  // maximized, so the extra state write (and its render) was never needed.
  const maximized = isMaximized && open;

  const panelTranslate = open && !closing ? 'translate-x-0' : 'translate-x-full';
  const backdropOpacity = open && !closing ? 'opacity-100' : 'opacity-0';

  const fab = showFab ? (
    <button
      ref={fabRef}
      onClick={() => onOpenChange(true)}
      className="tutor-fab fixed bottom-6 right-6 z-50 group"
      aria-label="Open AI Tutor (Ctrl+J)"
      title="Open AI Tutor (Ctrl+J)"
    >
      <div className="relative">
        <div
          className="w-14 h-14 bg-primary hover:bg-primary/90 rounded-full shadow-lg
                     flex items-center justify-center transition-all
                     hover:scale-110 active:scale-95"
        >
          <MessageCircle className="size-6 text-primary-foreground" />
        </div>
        {isAIConnected && (
          <div
            className="absolute -top-1 -right-1 w-4 h-4 bg-green-500 rounded-full
                       border-2 border-background animate-pulse"
          />
        )}
        <div
          className="absolute bottom-full right-0 mb-2 opacity-0 group-hover:opacity-100
                     transition-opacity pointer-events-none"
        >
          <div
            className="bg-card border border-border rounded-lg px-3 py-2
                       text-xs text-foreground whitespace-nowrap shadow-lg"
          >
            <div className="font-medium">AI Tutor</div>
            <div className="text-muted-foreground text-[0.65rem]">
              Press Ctrl+J to open
            </div>
          </div>
        </div>
      </div>
    </button>
  ) : null;

  const panel = showPanel
    ? createPortal(
        <div className="fixed inset-0 z-[9999] pointer-events-none">
          {/* Backdrop */}
          <div
            className={`absolute inset-0 bg-black/40 backdrop-blur-sm
                        transition-opacity duration-300 pointer-events-auto
                        ${backdropOpacity}`}
            onClick={handleClose}
            aria-hidden="true"
          />
          {/* Panel */}
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={`AI Tutor for ${lessonTitle}`}
            className={`absolute inset-y-0 right-0 flex flex-col bg-background
                        border-l border-border shadow-2xl
                        transition-transform duration-300 ease-in-out
                        pointer-events-auto
                        w-full sm:w-[450px] md:w-[500px]
                        ${panelTranslate}
                        ${maximized ? 'sm:w-full md:w-full' : ''}`}
            style={
              keyboardViewport
                ? { height: keyboardViewport.height, top: keyboardViewport.top, bottom: 'auto' }
                : undefined
            }
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="size-5 text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">
                    AI Tutor
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {lessonTitle}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setIsMaximized(!isMaximized)}
                  className="p-2 hover:bg-muted rounded-md transition-colors"
                  aria-label={isMaximized ? 'Minimize' : 'Maximize'}
                  title={isMaximized ? 'Minimize' : 'Maximize'}
                >
                  {isMaximized ? (
                    <Minimize2 className="size-4 text-muted-foreground" />
                  ) : (
                    <Maximize2 className="size-4 text-muted-foreground" />
                  )}
                </button>
                <button
                  onClick={handleClose}
                  className="p-2 hover:bg-muted rounded-md transition-colors"
                  aria-label="Close AI Tutor (Esc)"
                  title="Close (Esc)"
                >
                  <X className="size-4 text-muted-foreground" />
                </button>
              </div>
            </div>

            {/* Current section pill */}
            {currentSection && (
              <div
                className="px-4 py-1.5 bg-primary/5 border-b border-border
                           text-xs text-muted-foreground flex items-center gap-2"
              >
                <span className="text-primary">📍</span>
                <span className="truncate">
                  Viewing:{' '}
                  <span className="text-foreground font-medium">
                    {currentSection}
                  </span>
                </span>
              </div>
            )}

            {/* Mode tabs + study-session launcher */}
            <div className="border-b border-border bg-card">
              <div
                className="flex items-center gap-1 px-3 pt-2"
                role="tablist"
                aria-label="Chat mode"
                onKeyDown={(e) => {
                  // APG tabs pattern: arrows move between the two tabs.
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  const next = tab === 'tutor' ? 'study' : 'tutor';
                  setTab(next);
                  document.getElementById(`${next}-tab-${lessonId}`)?.focus();
                }}
              >
                <button
                  type="button"
                  role="tab"
                  id={`tutor-tab-${lessonId}`}
                  aria-controls={`chat-panel-${lessonId}`}
                  aria-selected={tab === 'tutor'}
                  tabIndex={tab === 'tutor' ? 0 : -1}
                  onClick={() => setTab('tutor')}
                  className={
                    tab === 'tutor'
                      ? 'rounded-t-md px-3 py-1.5 text-xs font-semibold text-foreground border-b-2 border-primary'
                      : 'rounded-t-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground border-b-2 border-transparent'
                  }
                >
                  <MessageCircle className="size-3.5 inline mr-1 -mt-0.5" />
                  Lesson tutor
                </button>
                <button
                  type="button"
                  role="tab"
                  id={`study-tab-${lessonId}`}
                  aria-controls={`chat-panel-${lessonId}`}
                  aria-selected={tab === 'study'}
                  tabIndex={tab === 'study' ? 0 : -1}
                  onClick={() => setTab('study')}
                  className={
                    tab === 'study'
                      ? 'rounded-t-md px-3 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 border-b-2 border-emerald-500'
                      : 'rounded-t-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground border-b-2 border-transparent'
                  }
                >
                  <GraduationCap className="size-3.5 inline mr-1 -mt-0.5" />
                  Prof. Stack
                  {activeStudyTopic && tab !== 'study' && (
                    <span className="ml-1.5 size-1.5 rounded-full bg-emerald-500 inline-block align-middle" />
                  )}
                </button>
                <Link
                  to="/study"
                  className="ml-auto rounded-md px-2 py-1 text-[0.7rem] text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Open Prof. Stack as a full-page session with your saved topics"
                >
                  Full view
                </Link>
              </div>
              {tab === 'study' && (
                <StudySessionBar
                  defaultTopic={currentSection || lessonTitle}
                  onModeChange={(isStudying) => setTab(isStudying ? 'study' : 'tutor')}
                />
              )}
            </div>

            {/* Chat */}
            <div
              className="flex-1 overflow-hidden"
              role="tabpanel"
              id={`chat-panel-${lessonId}`}
              aria-labelledby={tab === 'study' ? `study-tab-${lessonId}` : `tutor-tab-${lessonId}`}
            >
              <SocraticChat
                key={`chat-${studying ? 'study' : 'tutor'}`}
                context="global"
                mode={studying ? 'study' : 'tutor'}
                topic={activeStudyTopic ?? undefined}
                lessonId={lessonId}
                lessonTitle={lessonTitle}
                lessonDescription={lessonDescription}
                lessonContent={lessonContent}
                moduleName={moduleName}
                tags={tags}
                currentSection={currentSection}
                sectionTitles={sectionTitles}
                prefilledMessage={prefilledMessage}
                placeholder="Ask about this lesson..."
                variant="panel"
              />
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      {fab}
      {panel}
    </>
  );
}
