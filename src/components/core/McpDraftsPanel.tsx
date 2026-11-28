import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, FileCode2, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  fetchDraftLessons,
  listDrafts,
  probeBridge,
  previewCourseId,
  type DraftSummary,
} from '@/engine/mcpBridge';
import { saveGeneratedCourse } from '@/engine/localCourses';
import { track } from '@/engine/analytics';

/**
 * One string rather than adjacent JSX expressions: splitting "2 KB" from its
 * number makes the line unmatchable by text queries and awkward for screen
 * readers, which then announce three separate fragments.
 */
function describeDraft(draft: DraftSummary): string {
  const size =
    draft.bytes >= 1024 * 1024
      ? `${(draft.bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(draft.bytes / 1024))} KB`;
  const modified = new Date(draft.mtime).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `${size} · ${modified}`;
}

/**
 * MCP draft previews.
 *
 * Renders nothing when the bridge is not running: this is an optional authoring
 * affordance, so an unreachable loopback port is a normal state, not an error the
 * learner should be shown.
 */
export function McpDraftsPanel() {
  const navigate = useNavigate();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const aliveRef = useRef(true);

  // Loading is inlined in the effect and re-triggered by a token, rather than
  // calling a shared helper: the lint rule follows the helper and cannot see that
  // its first statement awaits, so it reports the state writes as synchronous.
  useEffect(() => {
    aliveRef.current = true;

    const run = async () => {
      const probe = await probeBridge();
      if (!aliveRef.current) return;

      if (!probe.reachable) {
        setAvailable(false);
        setDrafts([]);
        return;
      }

      try {
        const found = await listDrafts();
        if (!aliveRef.current) return;
        setDrafts(found);
        setAvailable(true);
      } catch (err) {
        if (!aliveRef.current) return;
        setAvailable(false);
        setError(err instanceof Error ? err.message : 'Could not read drafts');
      }
    };

    void run();

    return () => {
      aliveRef.current = false;
    };
  }, [reloadToken]);

  const handlePreview = async (draft: DraftSummary) => {
    setBusy(draft.id);
    setError(null);
    try {
      const lessons = await fetchDraftLessons(draft.id);
      if (!aliveRef.current) return;

      // Reuses the same local course store, so the draft opens with real widgets,
      // the tutor and progress tracking — the same reader a learner gets.
      await saveGeneratedCourse(
        {
          title: `Draft preview: ${draft.id}`,
          description:
            'Generated course created from an MCP draft for review. Promote the draft to add it to the curriculum.',
          lessons,
        },
        previewCourseId(draft.id)
      );

      if (!aliveRef.current) return;
      track('mcp_draft_previewed', { lessons: lessons.length });
      navigate(`/course/${previewCourseId(draft.id)}`);
    } catch (err) {
      if (!aliveRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not preview this draft');
      setBusy(null);
    }
  };

  if (available === null) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Checking for MCP drafts…
      </p>
    );
  }

  if (!available) return null;

  return (
    <section
      aria-labelledby="mcp-drafts-heading"
      className="rounded-lg border border-border bg-card p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="mcp-drafts-heading" className="flex items-center gap-2 text-sm font-semibold">
          <FileCode2 className="size-4 text-primary" />
          MCP drafts
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={() => setReloadToken((n) => n + 1)} className="gap-1.5">
          <RefreshCw className="size-3.5" />
          Refresh
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        Drafted by your local AI agent but not yet promoted into the curriculum. Previewing
        stores a temporary local course so you can read it exactly as a learner would.
      </p>

      {drafts.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No drafts waiting. Ask your agent to run <code>create_lesson_draft</code>.
        </p>
      )}

      <ul className="space-y-2">
        {drafts.map((draft) => (
          <li
            key={draft.id}
            className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{draft.id}</p>
              <p className="text-xs text-muted-foreground">{describeDraft(draft)}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handlePreview(draft)}
              disabled={busy === draft.id}
              className="gap-1.5 shrink-0"
            >
              <ExternalLink className="size-3.5" />
              {busy === draft.id ? 'Loading…' : 'Preview'}
            </Button>
          </li>
        ))}
      </ul>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
