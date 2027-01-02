/**
 * Vitest setup file — runs before every test file.
 * Imports @testing-library/jest-dom matchers and provides browser API
 * mocks that jsdom does not implement natively.
 *
 * The browser-global mocks are guarded on `window`: a few suites opt into the
 * node environment (e.g. pythonRuntime.test.ts runs real CPython via Pyodide),
 * where `window`/`Element` do not exist. Unguarded, `Object.defineProperty(window,
 * …)` threw "window is not defined" and failed those suites at load. cleanup() is
 * a no-op when nothing is mounted, so it is safe in either environment.
 */

import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// ── Auto-cleanup after each test ─────────────────────────────────
afterEach(() => {
  cleanup();
});

// ── ResizeObserver Mock ──────────────────────────────────────────
// (globalThis exists in both jsdom and node; the Element references are types only.)
class ResizeObserverMock {
  private observedElements: Set<Element> = new Set();
  constructor(_callback: ResizeObserverCallback) { /* callback not used in tests */ }
  observe(target: Element): void { this.observedElements.add(target); }
  unobserve(target: Element): void { this.observedElements.delete(target); }
  disconnect(): void { this.observedElements.clear(); }
}
globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

// ── Browser-only mocks (jsdom provides window/Element; node does not) ──
if (typeof window !== 'undefined') {
  // ── matchMedia Mock ──────────────────────────────────────────────
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  // ── getBoundingClientRect Mock ───────────────────────────────────
  Element.prototype.getBoundingClientRect = function (): DOMRect {
    return { x: 0, y: 0, width: 200, height: 50, top: 0, right: 200, bottom: 50, left: 0, toJSON: () => ({}) };
  };

  // ── Scroll Mocks ─────────────────────────────────────────────────
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};

  // ── createObjectURL Mock ─────────────────────────────────────────
  if (typeof URL.createObjectURL === 'undefined') { URL.createObjectURL = () => 'blob:mock-url'; }
  if (typeof URL.revokeObjectURL === 'undefined') { URL.revokeObjectURL = () => {}; }

  // ── PointerEvent Polyfill ────────────────────────────────────────
  if (typeof PointerEvent === 'undefined') {
    class PE extends MouseEvent {
      pointerId = 0; width = 1; height = 1; pressure = 0;
      tangentialPressure = 0; tiltX = 0; tiltY = 0; twist = 0;
      pointerType = ''; isPrimary = false;
      constructor(type: string, p: PointerEventInit & MouseEventInit = {}) {
        super(type, p);
        this.pointerId = p.pointerId ?? 0;
        this.pointerType = p.pointerType ?? '';
        this.isPrimary = p.isPrimary ?? false;
      }
    }
    (globalThis as Record<string, unknown>).PointerEvent = PE;
  }
}
