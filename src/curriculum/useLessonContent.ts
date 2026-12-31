import { useCallback, useEffect, useState } from 'react';
import {
  ensureLessonContent,
  isLessonHydrated,
  subscribeContent,
} from '@/curriculum/graph';

export type LessonContentState = 'loading' | 'ready' | 'error';

/**
 * Drive a lesson page's content gate.
 *
 * The curriculum's metadata is synchronous (graph.ts), but a lesson's markdown
 * and widgets lazy-load per bundle. This hook fetches the one bundle the lesson
 * needs, reports loading/ready/error, and re-renders the page when hydration
 * completes. `retry` re-attempts a failed fetch (a chunk can fail on a flaky
 * connection; React.lazy caches rejections, so the page needs its own retry).
 *
 * Hydration mutates the lesson object in place, so the page reads the filled
 * content on the re-render this hook triggers — no second source of truth.
 *
 * The lessonId-change reset happens DURING RENDER (React's "adjust state when a
 * prop changes" pattern, same as SettingsModal's draft sync), not in an effect:
 * the mount case is already covered by the lazy useState initializer, and an
 * in-effect setState('loading') was the flagged set-state-in-effect. The effect
 * below only kicks off the async fetch and sets state in its callbacks.
 */
export function useLessonContent(lessonId: string | undefined): {
  state: LessonContentState;
  retry: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LessonContentState>(() =>
    !lessonId || isLessonHydrated(lessonId) ? 'ready' : 'loading'
  );

  // Render-phase adjustment: when the lesson changes, reset the gate before paint.
  // The identity guard is what keeps this from looping (React re-renders once with
  // the new prevId, the guard is then false, and it settles).
  const [prevId, setPrevId] = useState<string | undefined>(lessonId);
  if (prevId !== lessonId) {
    setPrevId(lessonId);
    setAttempt(0);
    setState(!lessonId || isLessonHydrated(lessonId) ? 'ready' : 'loading');
  }

  useEffect(() => {
    // Nothing to fetch: no id, or already hydrated (the render phase set 'ready').
    if (!lessonId || isLessonHydrated(lessonId)) return;
    let active = true;
    ensureLessonContent(lessonId)
      .then(() => {
        if (active) setState('ready');
      })
      .catch(() => {
        if (active) setState('error');
      });
    // Another view may hydrate the same bundle first; reflect it immediately.
    const unsubscribe = subscribeContent(() => {
      if (active && isLessonHydrated(lessonId)) setState('ready');
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [lessonId, attempt]);

  const retry = useCallback(() => {
    setState('loading');
    setAttempt((a) => a + 1);
  }, []);
  return { state, retry };
}
