/**
 * P7 — connection state
 *
 * Reports whether the app can reach a provider right now, so the UI can say "offline: AI is
 * unavailable, everything else still works" instead of letting a request fail confusingly.
 */
import { useEffect, useState } from 'react';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}

/** Registers the offline service worker in production builds only. */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return;
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      // Offline support is an enhancement; a failed registration must not surface as a
      // broken app, but it should be visible to a developer.
      console.warn('[sw] registration failed — offline reload will not work:', error);
    });
  });
}
