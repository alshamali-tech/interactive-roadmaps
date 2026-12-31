/**
 * P7 — offline support
 *
 * The app is already offline-capable in data terms (curriculum is bundled, progress is
 * localStorage, generated courses are IndexedDB). What it lacked was a cached shell, so a
 * reload without network showed a blank page. This service worker caches the build.
 *
 * Rules that matter:
 * - Only same-origin GET requests are cached. AI provider calls (OpenAI/Groq/Ollama) are
 *   never cached — they carry the user's prompts and must not be replayed from a disk cache.
 * - Navigations are network-first with a cache fallback, so deploys land normally but an
 *   offline reload still works.
 * - Hashed build assets are cache-first (immutable); anything else is stale-while-revalidate.
 */

const CACHE = 'interactive-roadmaps-v3';
const SHELL = ['/', '/index.html', '/favicon.svg', '/icons.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isSameOriginGet(request) {
  if (request.method !== 'GET') return false;
  try {
    return new URL(request.url).origin === self.location.origin;
  } catch {
    return false;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never touch cross-origin traffic: AI completions, model listings, remote images.
  if (!isSameOriginGet(request)) return;

  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          // Cache each navigation under its OWN url: build-time prerendering
          // (scripts/prerender.mjs) gives /lesson/<id> its own HTML, and caching
          // every navigation as '/index.html' would serve one lesson's shell for
          // all offline reloads. The generic shell stays the final fallback.
          caches.open(CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match('/index.html'))
            .then((cached) => cached || caches.match('/'))
        )
    );
    return;
  }

  const immutable = /\/assets\/.+\.[0-9a-f]{6,}\.(js|css|svg|png|woff2?)$/.test(url.pathname);

  if (immutable) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
            return response;
          })
      )
    );
    return;
  }

  // Stale-while-revalidate for everything else same-origin.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
