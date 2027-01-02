import { useCallback, useId, useMemo, useState } from 'react';
import { Play, RotateCcw, Square, Eye } from 'lucide-react';
import type { HtmlPreviewProps } from '@/curriculum/schema';
import {
  PREVIEW_SANDBOX,
  buildPreviewDoc,
  clampPreviewHeight,
} from '@/engine/previewDoc';
import { cn } from '@/lib/utils';

/**
 * Live HTML/CSS/JS preview — the sixth widget type.
 *
 * Frontend lessons previously had to *describe* what markup does, or simulate it
 * with a key=value lab. This renders the real thing: the learner edits HTML/CSS/JS
 * and sees the actual browser result.
 *
 * Safety (see engine/previewDoc.ts for the full argument):
 *  - the frame is `sandbox="allow-scripts"` WITHOUT `allow-same-origin`, so it runs
 *    in an opaque origin and cannot read this page, its localStorage or its keys;
 *  - a `default-src 'none'` CSP inside the frame blocks every network request, so
 *    nothing can be exfiltrated and no remote image can act as a tracking pixel.
 *
 * Deliberate limits, stated rather than hidden:
 *  - Code runs ONLY on an explicit Run, never on keystroke. A preview that re-ran
 *    while typing would execute half-written loops constantly.
 *  - A learner can still write `while (true) {}`. A frame cannot be preempted from
 *    the parent, so the Stop button UNMOUNTS the iframe — that is the real escape
 *    hatch, and it is why Run is explicit.
 *  - No console bridge to the parent: runtime errors are printed inside the frame.
 */
type Pane = 'html' | 'css' | 'js';

const PANES: { id: Pane; label: string }[] = [
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'js', label: 'JS' },
];

export function HtmlPreview({
  title,
  brief,
  html,
  css = '',
  js = '',
  height,
}: HtmlPreviewProps) {
  const initial = useMemo(() => ({ html, css, js }), [html, css, js]);
  const [draft, setDraft] = useState(initial);
  const [pane, setPane] = useState<Pane>('html');
  // The applied document is separate from the draft: editing never re-executes.
  const [doc, setDoc] = useState<string | null>(() => buildPreviewDoc(initial));
  // Bumping the key remounts the frame, discarding the previous document's timers
  // and listeners instead of layering a second copy on top of them.
  const [runId, setRunId] = useState(0);
  // Stable per-instance id prefix: two previews on one page must not share label
  // targets, and the id must NOT change when Run bumps the frame key.
  const uid = useId();

  const frameHeight = clampPreviewHeight(height);
  const dirty =
    draft.html !== initial.html || draft.css !== initial.css || draft.js !== initial.js;

  const run = useCallback(() => {
    setDoc(buildPreviewDoc(draft));
    setRunId((n) => n + 1);
  }, [draft]);

  const reset = useCallback(() => {
    setDraft(initial);
    setDoc(buildPreviewDoc(initial));
    setRunId((n) => n + 1);
  }, [initial]);

  const stop = useCallback(() => setDoc(null), []);

  return (
    <section
      className="rounded-xl border border-border bg-card overflow-hidden"
      aria-label={title ? `Live preview: ${title}` : 'Live HTML preview'}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <Eye className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <h4 className="text-sm font-semibold text-foreground flex-1 min-w-0 truncate">
          {title ?? 'Live preview'}
        </h4>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-muted-foreground">
          sandboxed
        </span>
      </header>

      {brief && (
        <p className="px-3 pt-2 text-xs text-muted-foreground">{brief}</p>
      )}

      <div className="grid gap-0 md:grid-cols-2">
        {/* Editor */}
        <div className="flex flex-col border-b md:border-b-0 md:border-r border-border">
          <div role="tablist" aria-label="Source pane" className="flex items-center gap-1 px-2 pt-2">
            {PANES.map((p) => (
              <button
                key={p.id}
                role="tab"
                type="button"
                aria-selected={pane === p.id}
                onClick={() => setPane(p.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  pane === p.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-foreground/80 hover:bg-muted'
                )}
              >
                {p.label}
                {p.id !== 'html' && draft[p.id].length > 0 && (
                  <span className="ml-1 text-[0.6rem] opacity-70">•</span>
                )}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`${uid}-${pane}`}>
            {pane.toUpperCase()} source
          </label>
          <textarea
            id={`${uid}-${pane}`}
            value={draft[pane]}
            onChange={(e) => {
              const v = e.target.value;
              // Explicit per-pane update: a computed key of union type widens the
              // object's inferred shape, which the state's type does not accept.
              setDraft((d) =>
                pane === 'html' ? { ...d, html: v } : pane === 'css' ? { ...d, css: v } : { ...d, js: v }
              );
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={12}
            className="m-2 min-h-[16rem] resize-y rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex flex-wrap items-center gap-2 px-2 pb-2">
            <button
              type="button"
              onClick={run}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Play className="size-3.5" aria-hidden="true" /> Run
            </button>
            <button
              type="button"
              onClick={reset}
              disabled={!dirty}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground/80 hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" /> Reset
            </button>
            <button
              type="button"
              onClick={stop}
              disabled={doc === null}
              title="Remove the preview frame — use this if your code started an endless loop"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground/80 hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Square className="size-3.5" aria-hidden="true" /> Stop
            </button>
          </div>
        </div>

        {/* Preview */}
        <div className="flex flex-col">
          <p className="px-3 pt-2 text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
            Result
          </p>
          <div className="p-2">
            {doc === null ? (
              <div
                className="flex items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground"
                style={{ height: frameHeight }}
              >
                Preview stopped. Press Run to render again.
              </div>
            ) : (
              <iframe
                key={runId}
                title={title ? `Preview: ${title}` : 'HTML preview result'}
                srcDoc={doc}
                sandbox={PREVIEW_SANDBOX}
                referrerPolicy="no-referrer"
                loading="lazy"
                className="w-full rounded-lg border border-border bg-white"
                style={{ height: frameHeight }}
              />
            )}
          </div>
          <p className="px-3 pb-2 text-[0.7rem] text-muted-foreground">
            Runs in an isolated frame with no network access. It cannot read this page or your
            settings. Edits apply only when you press Run.
          </p>
        </div>
      </div>
    </section>
  );
}