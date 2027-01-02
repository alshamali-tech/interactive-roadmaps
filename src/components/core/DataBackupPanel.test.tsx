/**
 * Device-migration panel tests: the affordances around backup.ts, not its storage
 * logic (that has its own suite). backup.ts is mocked because jsdom has no
 * IndexedDB, so the real buildBundle cannot collect courses here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataBackupPanel } from './DataBackupPanel';
import { buildBundle, downloadBundle, parseBundle, restoreBundle } from '@/engine/backup';
import type { BackupBundle } from '@/engine/backup';
import { useSettingsStore } from '@/engine/settings';
import { useProgressStore } from '@/engine/progress';
import { useStudyStore } from '@/engine/studyStore';

vi.mock('@/engine/backup', () => ({
  buildBundle: vi.fn(),
  bundleSummary: vi.fn(() => '2 courses, 1 study session'),
  downloadBundle: vi.fn(() => 'interactive-roadmaps-backup.json'),
  parseBundle: vi.fn(),
  restoreBundle: vi.fn(),
}));

const bundle = {
  version: 1,
  exportedAt: '2026-12-11T00:00:00.000Z',
  app: 'interactive-roadmaps',
  courses: [],
  progress: null,
  settings: null,
  studySessions: [],
  warnings: [],
} as unknown as BackupBundle;

function fileInput(): HTMLInputElement {
  return screen.getByLabelText('Choose a backup file to import') as HTMLInputElement;
}

function upload(contents: string): void {
  const file = new File([contents], 'backup.json', { type: 'application/json' });
  fireEvent.change(fileInput(), { target: { files: [file] } });
}

let rehydrates: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  rehydrates = [useSettingsStore, useProgressStore, useStudyStore].map((store) =>
    vi.spyOn(store.persist, 'rehydrate')
  );
  vi.mocked(buildBundle).mockReset().mockResolvedValue(bundle);
  vi.mocked(downloadBundle).mockClear();
  vi.mocked(parseBundle).mockReset().mockReturnValue(bundle);
  vi.mocked(restoreBundle).mockReset().mockResolvedValue({
    courses: 2,
    studySessions: 1,
    progress: true,
    settings: true,
    reviewCards: 0,
    rubricEvidence: 0,
    warnings: [],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DataBackupPanel', () => {
  it('exports with no way to opt keys in', async () => {
    render(<DataBackupPanel />);
    await userEvent.click(screen.getByRole('button', { name: /^Export/ }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Exported 2 courses, 1 study session to interactive-roadmaps-backup.json.'
      )
    );
    expect(buildBundle).toHaveBeenLastCalledWith();

    // The opt-in checkbox is gone: a key in a file that gets synced is a leaked key.
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText(/API keys are never exported/i)).toBeInTheDocument();
  });

  it('surfaces an export failure as an alert instead of a silent button', async () => {
    vi.mocked(buildBundle).mockRejectedValueOnce(new Error('Downloads are blocked'));
    render(<DataBackupPanel />);
    await userEvent.click(screen.getByRole('button', { name: /^Export/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Downloads are blocked');
    expect(downloadBundle).not.toHaveBeenCalled();
  });

  it('rehydrates every store after a successful import and says a reload is needed', async () => {
    render(<DataBackupPanel />);
    upload(JSON.stringify(bundle));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Imported 2 course(s), 1 study session(s), progress, settings'
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Reload to apply provider settings everywhere.'
    );
    await waitFor(() => expect(restoreBundle).toHaveBeenCalledWith(bundle));
    rehydrates.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
  });

  it('reports a malformed file and never rehydrates from it', async () => {
    vi.mocked(parseBundle).mockImplementationOnce(() => {
      throw new Error('That file is not an Interactive Roadmaps backup.');
    });
    render(<DataBackupPanel />);
    upload('not json at all');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That file is not an Interactive Roadmaps backup.'
    );
    expect(restoreBundle).not.toHaveBeenCalled();
    rehydrates.forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });

  it('omits sections the bundle did not contain from the summary message', async () => {
    vi.mocked(restoreBundle).mockResolvedValueOnce({
      courses: 0,
      studySessions: 0,
      progress: false,
      settings: false,
      reviewCards: 0,
      rubricEvidence: 0,
      warnings: [],
    });
    render(<DataBackupPanel />);
    upload(JSON.stringify(bundle));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Imported 0 course(s)');
    expect(status).not.toHaveTextContent('study session');
    expect(status).not.toHaveTextContent(', progress');
  });

  it('reports the v2 records (review queue + rubric evidence) when the file carried them', async () => {
    vi.mocked(restoreBundle).mockResolvedValueOnce({
      courses: 1,
      studySessions: 0,
      progress: false,
      settings: false,
      reviewCards: 7,
      rubricEvidence: 3,
      warnings: [],
    });
    render(<DataBackupPanel />);
    upload(JSON.stringify(bundle));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('7 review card(s)');
    expect(status).toHaveTextContent('3 rubric evidence entr(ies)');
  });

  it('locks both buttons while a transfer is running', async () => {
    let release: ((value: BackupBundle) => void) | null = null;
    vi.mocked(buildBundle).mockReturnValueOnce(
      new Promise<BackupBundle>((resolve) => {
        release = resolve;
      })
    );
    render(<DataBackupPanel />);
    await userEvent.click(screen.getByRole('button', { name: /^Export/ }));

    expect(screen.getByRole('button', { name: /^Export/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Import/ })).toBeDisabled();

    release!(bundle);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Import/ })).toBeEnabled());
    expect(rehydrates[0]).not.toHaveBeenCalled();
  });
});
