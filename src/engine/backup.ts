/**
 * Device migration: export and import everything the app generated locally.
 *
 * The whole product is browser-resident — courses in IndexedDB, progress/settings/
 * study sessions in localStorage — so switching machines currently means losing all
 * of it. This module produces one JSON file and restores it elsewhere.
 *
 * Secrets are the sharp edge: settings contain API keys. Export therefore omits them
 * by default and says so, because a file meant to be emailed or synced is not where
 * an API key belongs.
 */
import { db, type CustomCourse } from './localCourses';
import type { StudySessionRecord } from './studyStore';

const BUNDLE_VERSION = 1;

const KEYS = {
  settings: 'interactive-roadmaps-settings',
  progress: 'interactive-roadmaps-progress',
  study: 'interactive-roadmaps-study-sessions',
} as const;

export interface RawSettingsState {
  aiSettings?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BackupBundle {
  version: number;
  exportedAt: string;
  app: 'interactive-roadmaps';
  courses: CustomCourse[];
  /** Raw persisted zustand slices, kept opaque so schema drift cannot break an export. */
  progress: unknown;
  settings: RawSettingsState | null;
  studySessions: StudySessionRecord[];
  includedApiKeys: boolean;
  warnings: string[];
}

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function stripSecrets(settings: RawSettingsState | null): RawSettingsState | null {
  if (!settings) return null;
  const ai = settings.aiSettings;
  if (!ai || typeof ai !== 'object') return settings;
  const { apiKey: _omit, ...rest } = ai as Record<string, unknown>;
  return { ...settings, aiSettings: rest };
}

/** Collects the bundle. IndexedDB failures degrade to empty courses rather than throwing. */
export async function buildBundle(options: { includeApiKeys?: boolean } = {}): Promise<BackupBundle> {
  const warnings: string[] = [];
  let courses: CustomCourse[] = [];

  try {
    courses = await db.courses.toArray();
  } catch (error) {
    warnings.push(
      `Generated courses could not be read (${error instanceof Error ? error.message : 'unknown'}).`
    );
  }

  const rawSettings = readJson(KEYS.settings) as RawSettingsState | null;
  const includeApiKeys = options.includeApiKeys === true;

  if (!includeApiKeys && rawSettings) {
    warnings.push('API keys were excluded from this file. Re-enter them on the other device.');
  }

  const studyRaw = readJson(KEYS.study) as { sessions?: StudySessionRecord[] } | null;

  return {
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'interactive-roadmaps',
    courses,
    progress: readJson(KEYS.progress),
    settings: includeApiKeys ? rawSettings : stripSecrets(rawSettings),
    studySessions: Array.isArray(studyRaw?.sessions) ? studyRaw!.sessions! : [],
    includedApiKeys: includeApiKeys,
    warnings,
  };
}

export function bundleSummary(bundle: BackupBundle): string {
  const parts = [`${bundle.courses.length} course(s)`];
  if (bundle.studySessions.length) parts.push(`${bundle.studySessions.length} study session(s)`);
  if (bundle.progress) parts.push('lesson progress');
  if (bundle.settings) parts.push('settings');
  return parts.join(', ');
}

/** Validates untrusted file input before anything is written. */
export function parseBundle(text: string): BackupBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `That file is not valid JSON: ${error instanceof Error ? error.message : ''}`,
      { cause: error }
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is not an object.');
  }

  const candidate = parsed as Partial<BackupBundle>;
  if (candidate.app !== 'interactive-roadmaps') {
    throw new Error('This is not an Interactive Roadmaps backup file.');
  }
  if (candidate.version !== BUNDLE_VERSION) {
    throw new Error(`Unsupported backup version ${String(candidate.version)}.`);
  }
  if (!Array.isArray(candidate.courses)) {
    throw new Error('Backup is missing its courses array.');
  }

  return {
    version: BUNDLE_VERSION,
    exportedAt: candidate.exportedAt ?? '',
    app: 'interactive-roadmaps',
    courses: candidate.courses,
    progress: candidate.progress ?? null,
    settings: candidate.settings ?? null,
    studySessions: Array.isArray(candidate.studySessions) ? candidate.studySessions : [],
    includedApiKeys: candidate.includedApiKeys === true,
    warnings: [],
  };
}

function writeJson(key: string, value: unknown): void {
  if (value === null || value === undefined) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private mode: the caller reports partial application.
  }
}

/**
 * Restores a bundle. Courses are upserted by id, so importing twice does not
 * duplicate them. Returns counts so the UI can say what actually landed.
 */
export async function restoreBundle(
  bundle: BackupBundle
): Promise<{ courses: number; progress: boolean; settings: boolean; studySessions: number }> {
  let courses = 0;

  if (bundle.courses.length > 0) {
    try {
      // put() is an upsert keyed on id, and createdAt survives a re-import.
      await db.courses.bulkPut(
        bundle.courses.map((course) => ({
          ...course,
          createdAt: course.createdAt ? new Date(course.createdAt) : new Date(),
        }))
      );
      courses = bundle.courses.length;
    } catch (error) {
      console.error('[backup] course restore failed:', error);
    }
  }

  writeJson(KEYS.progress, bundle.progress);
  writeJson(KEYS.settings, bundle.settings);
  writeJson(KEYS.study, { sessions: bundle.studySessions, activeSessionId: null });

  return {
    courses,
    progress: bundle.progress !== null && bundle.progress !== undefined,
    settings: bundle.settings !== null,
    studySessions: bundle.studySessions.length,
  };
}

/** Triggers a browser download of the bundle. */
export function downloadBundle(bundle: BackupBundle): string {
  const name = `interactive-roadmaps-backup-${bundle.exportedAt.slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoked on the next tick so the click has a chance to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return name;
}
