/**
 * The document a live-preview widget renders inside its sandboxed iframe.
 *
 * WHY A FRAME, NOT THE PAGE
 * -------------------------
 * A "render any HTML/CSS/JS" widget that ran in this origin would reopen the exact
 * hole the rest of the app closes: lesson markup is authored/model-produced, and
 * script running in the page origin can read the API keys in localStorage. The
 * sandbox/mutator widgets already avoid this by executing in a Worker with no DOM.
 * A preview needs a real DOM, so it gets a real *separate* origin instead:
 *
 *   sandbox="allow-scripts"   — scripts run, but WITHOUT allow-same-origin the
 *                               frame is an opaque origin: no access to the parent
 *                               document, its localStorage, its cookies or its
 *                               IndexedDB. Also no popups, no top-level navigation,
 *                               no form submission, no modals.
 *   CSP default-src 'none'    — nothing loads from the network. No fetch/XHR/beacon
 *                               exfiltration, no remote images (tracking pixels),
 *                               no remote fonts. Inline style/script and data: URLs
 *                               are the only allowed sources.
 *
 * Both layers are deliberate: the sandbox attribute contains the code, the CSP
 * contains the data. Neither is optional, and previewDoc.test.ts pins them.
 *
 * This module is pure string composition so the policy is unit-testable without a
 * browser (jsdom does not enforce iframe sandboxing or CSP).
 */

/** The exact sandbox token list. Never add `allow-same-origin` to this. */
export const PREVIEW_SANDBOX = 'allow-scripts';

/**
 * Network-blocking CSP for the preview document.
 *
 * `unsafe-inline` is required — the learner's own CSS/JS IS inline content, and
 * that is the whole point of the widget. It is safe *here* because the frame is an
 * opaque origin with no network: inline script has nothing to reach.
 */
export const PREVIEW_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  'media-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "object-src 'none'",
].join('; ');

export interface PreviewSource {
  html: string;
  css?: string;
  js?: string;
}

/**
 * Neutralize a closing tag that would otherwise terminate the host <style> or
 * <script> element early and let the remainder parse as markup.
 *
 * Inside a script, `<\/script>` is the standard escape (the backslash is ignored by
 * the JS tokenizer inside a string, and outside a string it is a syntax error the
 * learner will see reported). Inside CSS the same escape is valid in a string.
 */
function guardClose(source: string, tag: 'script' | 'style'): string {
  return source.replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');
}

/**
 * Compose the preview document.
 *
 * A minimal reset is applied first so an empty stylesheet still renders readable
 * text on a light surface — the learner's CSS comes after it and wins. Runtime
 * errors are printed INTO the frame (never postMessage'd to the parent): a preview
 * that silently does nothing teaches nothing.
 */
export function buildPreviewDoc({ html, css = '', js = '' }: PreviewSource): string {
  const style = guardClose(css, 'style');
  const script = guardClose(js, 'script');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; padding: 12px; font-family: system-ui, -apple-system, Segoe UI, sans-serif;
       font-size: 15px; line-height: 1.5; color: #0f172a; background: #ffffff; }
img, video, canvas, svg { max-width: 100%; }
#__preview_error { margin: 8px 0 0; padding: 8px; border-radius: 6px; background: #fef2f2;
                   color: #991b1b; font: 12px/1.45 ui-monospace, monospace; white-space: pre-wrap; }
</style>
<style>
${style}
</style>
</head>
<body>
${html}
<script>
(function () {
  function report(message) {
    var box = document.getElementById('__preview_error');
    if (!box) {
      box = document.createElement('pre');
      box.id = '__preview_error';
      document.body.appendChild(box);
    }
    box.textContent = String(message);
  }
  window.addEventListener('error', function (e) { report(e.message || 'Script error'); });
  window.addEventListener('unhandledrejection', function (e) {
    report('Unhandled promise rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
  });
})();
</script>
<script>
${script}
</script>
</body>
</html>`;
}

/** Hard cap on any one source pane, so a paste cannot bloat a lesson or the DOM. */
export const PREVIEW_MAX_SOURCE = 20000;

/** Frame height bounds (px). Bounded so a preview cannot take over the page. */
export const PREVIEW_MIN_HEIGHT = 120;
export const PREVIEW_MAX_HEIGHT = 900;
export const PREVIEW_DEFAULT_HEIGHT = 320;

export function clampPreviewHeight(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : PREVIEW_DEFAULT_HEIGHT;
  return Math.min(PREVIEW_MAX_HEIGHT, Math.max(PREVIEW_MIN_HEIGHT, n));
}