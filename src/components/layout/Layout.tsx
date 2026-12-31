import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { SearchDialog } from '@/components/core/SearchDialog';
import { ErrorBoundary } from '@/components/core/ErrorBoundary';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { track } from '@/engine/analytics';

/** Shown while a lazily loaded page chunk is in flight (see App.tsx). */
function PageFallback() {
  return (
    <div
      className="flex items-center justify-center min-h-[50vh] text-sm text-muted-foreground"
      role="status"
    >
      Loading…
    </div>
  );
}

/**
 * App shell: sidebar, header, and the main content region.
 *
 * Two deliberate choices:
 * - The ErrorBoundary is keyed by pathname, so navigating away from a broken
 *   route always clears the failure instead of trapping the user on an error card.
 * - No document.title logic lives here. Child page effects run before this
 *   component's effects, so a title set by a page would be overwritten; each page
 *   owns its head via usePageMeta instead.
 */
export function Layout() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const online = useOnlineStatus();
  const countedOffline = useRef(false);

  // Scroll to the top on every forward navigation (PUSH/REPLACE). The app shell
  // scrolls the window (main is min-h-dvh, not a fixed-height inner scroller), so
  // finishing a lesson at the bottom and clicking "Next" used to land the new
  // lesson at the same bottom offset. Reset both the window and the main region
  // (whichever actually scrolls) so a new page always starts at its top.
  // POP (back/forward) is skipped so the browser's own scroll restoration keeps
  // the position you left; a hash target is skipped so anchor links still work.
  useEffect(() => {
    if (navigationType === 'POP') return;
    if (location.hash) return;
    // jsdom (App.test.tsx) implements window.scrollTo but NOT Element.scrollTo,
    // so an unguarded el.scrollTo(0,0) throws "is not a function" and fails the
    // route test. Guard both calls and fall back to scrollTop, which jsdom has.
    if (typeof window.scrollTo === 'function') {
      try {
        window.scrollTo(0, 0);
      } catch {
        /* jsdom logs "not implemented"; the fallback below still resets scroll */
      }
    }
    const el = document.getElementById('main-content');
    if (el) {
      if (typeof el.scrollTo === 'function') el.scrollTo(0, 0);
      else {
        el.scrollTop = 0;
        el.scrollLeft = 0;
      }
    }
  }, [location.pathname, location.hash, navigationType]);

  // "Offline sessions" was a row in the learning-stats panel that nothing produced.
  // One event per dropout, not per render, so the count means visits.
  useEffect(() => {
    if (online) {
      countedOffline.current = false;
      return;
    }
    if (!countedOffline.current) {
      countedOffline.current = true;
      track('offline_session');
    }
  }, [online]);

  return (
    <div className="min-h-dvh flex bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to main content
      </a>
      <Sidebar />
      <SearchDialog />
      <div className="flex-1 flex flex-col min-w-0">
        <Header />
        <main
          id="main-content"
          tabIndex={-1}
          // Extra bottom room on phones: the AI Tutor FAB sits 24px from the bottom
          // and used to cover the last row of lesson controls.
          className="flex-1 p-4 pb-24 sm:p-6 sm:pb-6 overflow-y-auto focus:outline-none"
        >
          {!online && (
            <p
              role="status"
              className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
            >
              You are offline. Lessons, progress and saved courses still work; AI responses and
              URL fetching need a connection.
            </p>
          )}
          {/* Boundary here rather than above <Routes> in App: a lazy page chunk
              must not take the sidebar and header down with it. */}
          <ErrorBoundary resetKey={location.pathname} subject="this page">
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
