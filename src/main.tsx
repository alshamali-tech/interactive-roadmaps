import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import './print.css';
import App from './App.tsx';
import { registerServiceWorker } from '@/hooks/useOnlineStatus';

// A deploy can delete hashed chunks an open tab still references. Vite fires
// 'vite:preloadError' when a dynamic import's chunk fails to load; without this,
// React.lazy caches the rejection and the page can never recover without a manual
// reload. Reload once per failure window, guarded so a genuinely missing chunk
// cannot cause an infinite reload loop (the ErrorBoundary shows its message instead).
let lastChunkReload = 0;
window.addEventListener('vite:preloadError', (event: Event) => {
  event.preventDefault();
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type === 'reload' && performance.now() < 10_000) return;
  const KEY = 'chunk-reload-at';
  const now = Date.now();
  let last = lastChunkReload;
  try {
    last = Number(sessionStorage.getItem(KEY)) || last;
  } catch {
    /* storage blocked - fall back to the in-memory timestamp */
  }
  if (now - last > 10_000) {
    lastChunkReload = now;
    try {
      sessionStorage.setItem(KEY, String(now));
    } catch {
      /* storage blocked - the navigation-type guard above still prevents loops */
    }
    window.location.reload();
  }
});

registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
