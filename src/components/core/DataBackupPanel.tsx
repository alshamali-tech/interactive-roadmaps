import { useRef, useState } from 'react';
import { Download, Upload, Loader2, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildBundle, bundleSummary, downloadBundle, parseBundle, restoreBundle } from '@/engine/backup';
import { useSettingsStore } from '@/engine/settings';
import { useProgressStore } from '@/engine/progress';
import { useStudyStore } from '@/engine/studyStore';

/**
 * Device migration panel: export everything this browser holds into one JSON file,
 * or restore a previous one.
 *
 * Restoring writes storage first and then rehydrates the live stores, otherwise the
 * UI would keep showing pre-import state until a refresh and the user would assume
 * the import failed.
 *
 * API keys are never exported, with no opt-in: a file that gets emailed, synced or
 * pasted into a chat is not where a secret belongs. Keys are stripped on import too,
 * so a legacy file cannot introduce one.
 */
export function DataBackupPanel() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setBusy('export');
    setError(null);
    setMessage(null);
    try {
      const bundle = await buildBundle();
      const name = downloadBundle(bundle);
      setMessage(`Exported ${bundleSummary(bundle)} to ${name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy(null);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('import');
    setError(null);
    setMessage(null);

    try {
      const bundle = parseBundle(await file.text());
      const result = await restoreBundle(bundle);

      // Push storage back into the running stores so the change is visible now.
      useSettingsStore.persist.rehydrate();
      useProgressStore.persist.rehydrate();
      useStudyStore.persist.rehydrate();

      setMessage(
        `Imported ${result.courses} course(s)` +
          (result.studySessions ? `, ${result.studySessions} study session(s)` : '') +
          (result.progress ? ', progress' : '') +
          (result.settings ? ', settings' : '') +
          // v2 records. Appended AFTER settings so the summary reads in the same
          // order as bundleSummary, and omitted entirely for a v1 file (both 0).
          (result.reviewCards ? `, ${result.reviewCards} review card(s)` : '') +
          (result.rubricEvidence ? `, ${result.rubricEvidence} rubric evidence entr(ies)` : '') +
          '. Reload to apply provider settings everywhere.' +
          // A file is not allowed to move an existing key to a new host; say so
          // instead of letting the import appear to have changed the provider.
          (result.warnings.length ? ` ${result.warnings.join(' ')}` : '')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <fieldset className="pt-4 border-t border-border">
      <legend className="block text-sm font-medium text-foreground mb-1.5">Your Data</legend>
      <p className="text-xs text-muted-foreground mb-3">
        Everything lives in this browser. Export a single file to move generated courses,
        progress, your review queue, recorded project evidence, study sessions and settings
        to another device.
      </p>
      <p className="text-xs text-muted-foreground mb-3">
        Importing <strong className="text-foreground">adds</strong> to what is here: lessons you
        already completed stay completed, a session present on both devices keeps the more recent
        one, and a file exported without keys never clears the key you are using.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void handleExport()} disabled={busy !== null} className="gap-1.5">
          {busy === 'export' ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          Export
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => fileRef.current?.click()}
          disabled={busy !== null}
          className="gap-1.5"
        >
          {busy === 'import' ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
          Import
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          aria-label="Choose a backup file to import"
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
      </div>

      <p className="mt-2.5 flex items-start gap-1.5 text-xs text-muted-foreground">
        <KeyRound className="size-3.5 mt-0.5 shrink-0" />
        <span>
          API keys are never exported — an exported key is a leaked key. Re-enter yours on the
          other device; everything else comes across.
        </span>
      </p>

      {message && (
        <p role="status" className="mt-2 text-xs text-green-600 dark:text-green-400">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
