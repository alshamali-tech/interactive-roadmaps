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
 */
export function useLessonContent(lessonId: string | undefined): {
  state: LessonContentState;
  retry: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LessonContentState>(() =>
    !lessonId || isLessonHydrated(lessonId) ? 'ready' : 'loading'
  );

  useEffect(() => {
    if (!lessonId) {
      setState('ready');
      return;
    }
    if (isLessonHydrated(lessonId)) {
      setState('ready');
      return;
    }
    let active = true;
    setState('loading');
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

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { state, retry };
}