/**
 * The preview document's two containment layers, pinned.
 *
 * jsdom does not enforce iframe sandboxing or CSP, so these assertions are about
 * the *policy we emit*, not about browser behaviour. The browser check (a preview
 * cannot read the parent, cannot fetch) is a human gate.
 */
import { describe, it, expect } from 'vitest';
import {
  PREVIEW_SANDBOX,
  PREVIEW_CSP,
  buildPreviewDoc,
  clampPreviewHeight,
  PREVIEW_DEFAULT_HEIGHT,
  PREVIEW_MIN_HEIGHT,
  PREVIEW_MAX_HEIGHT,
} from './previewDoc';

describe('preview containment policy', () => {
  it('never grants same-origin access to the frame', () => {
    expect(PREVIEW_SANDBOX).toBe('allow-scripts');
    expect(PREVIEW_SANDBOX).not.toContain('allow-same-origin');
    // The other escape hatches stay off too.
    for (const token of ['allow-top-navigation', 'allow-popups', 'allow-forms', 'allow-modals']) {
      expect(PREVIEW_SANDBOX).not.toContain(token);
    }
  });

  it('blocks every network vector while allowing the learner\'s own inline code', () => {
    expect(PREVIEW_CSP).toContain("default-src 'none'");
    expect(PREVIEW_CSP).toContain("connect-src 'none'");
    expect(PREVIEW_CSP).toContain("form-action 'none'");
    expect(PREVIEW_CSP).toContain("object-src 'none'");
    expect(PREVIEW_CSP).toContain("base-uri 'none'");
    // Remote images are a tracking-pixel channel: data: only.
    expect(PREVIEW_CSP).toContain('img-src data:');
    expect(PREVIEW_CSP).toContain("script-src 'unsafe-inline'");
    expect(PREVIEW_CSP).toContain("style-src 'unsafe-inline'");
  });

  it('emits the CSP inside the document it builds', () => {
    const doc = buildPreviewDoc({ html: '<h1>Hi</h1>' });
    expect(doc).toContain('http-equiv="Content-Security-Policy"');
    expect(doc).toContain(PREVIEW_CSP);
    expect(doc).toContain('<h1>Hi</h1>');
  });
});

describe('buildPreviewDoc', () => {
  it('places the learner CSS after the reset so it wins', () => {
    const doc = buildPreviewDoc({ html: '<p>x</p>', css: 'p { color: red; }' });
    expect(doc.indexOf('color-scheme')).toBeLessThan(doc.indexOf('p { color: red; }'));
  });

  it('cannot be broken out of by a closing script tag in the JS pane', () => {
    const doc = buildPreviewDoc({
      html: '<p>x</p>',
      js: 'var s = "</script><img src=x onerror=alert(1)>";',
    });
    // Exactly the two authored script elements — the injected one is escaped.
    expect(doc.match(/<script>/g)?.length).toBe(2);
    expect(doc.match(/<\/script>/g)?.length).toBe(2);
    expect(doc).toContain('<\\/script>');
  });

  it('cannot be broken out of by a closing style tag in the CSS pane', () => {
    const payload = '<script>alert(1)</script>';
    const doc = buildPreviewDoc({ html: '<p>x</p>', css: 'a {} </style>' + payload });
    // The containment property is that the style element is NOT closed early, so
    // the payload stays inert CSS text. Counting raw '<script>' substrings would
    // be wrong: the payload's own opener is still present as text inside the style
    // block, and text inside <style> never creates an element.
    expect(doc.match(/<\/style>/g)?.length).toBe(2);
    const learnerStyle = doc.slice(doc.lastIndexOf('<style>'), doc.lastIndexOf('</style>'));
    expect(learnerStyle).toContain(payload);
    // Only the two authored script elements exist outside that block.
    expect(doc.replace(learnerStyle, '').match(/<script>/g)?.length).toBe(2);
  });

  it('is case-insensitive about the breakout attempt', () => {
    const doc = buildPreviewDoc({ html: '<p>x</p>', js: 'var s = "</ScRiPt>";' });
    expect(doc.match(/<\/script>/g)?.length).toBe(2);
  });

  it('reports runtime errors inside the frame, never to the parent', () => {
    const doc = buildPreviewDoc({ html: '<p>x</p>' });
    expect(doc).toContain("addEventListener('error'");
    expect(doc).toContain('__preview_error');
    expect(doc).not.toContain('postMessage');
    expect(doc).not.toContain('parent.');
  });

  it('handles empty optional panes without emitting stray markup', () => {
    const doc = buildPreviewDoc({ html: '<p>x</p>' });
    expect(doc.match(/<style>/g)?.length).toBe(2);
    expect(doc.match(/<script>/g)?.length).toBe(2);
  });
});

describe('clampPreviewHeight', () => {
  it('bounds the frame and falls back for junk', () => {
    expect(clampPreviewHeight(undefined)).toBe(PREVIEW_DEFAULT_HEIGHT);
    expect(clampPreviewHeight('tall')).toBe(PREVIEW_DEFAULT_HEIGHT);
    expect(clampPreviewHeight(Number.NaN)).toBe(PREVIEW_DEFAULT_HEIGHT);
    expect(clampPreviewHeight(1)).toBe(PREVIEW_MIN_HEIGHT);
    expect(clampPreviewHeight(99999)).toBe(PREVIEW_MAX_HEIGHT);
    expect(clampPreviewHeight(320.6)).toBe(321);
    expect(clampPreviewHeight(400)).toBe(400);
  });
});