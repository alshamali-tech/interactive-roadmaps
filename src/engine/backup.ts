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
  return stripAiSettings(settings) as RawSettingsState;
}

/**
 * Removes `apiKey` wherever an `aiSettings` object sits.
 *
 * zustand/persist writes `{ state: { aiSettings }, version }`, so a top-level-only
 * strip left the key in the file while the bundle claimed it had been excluded.
 * Both shapes are handled, and the walk is depth-bounded so a hostile file cannot
 * make this recurse forever.
 */
function stripAiSettings(value: unknown, depth = 0): unknown {
  if (depth > 6 || !value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => stripAiSettings(item, depth + 1));

  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (key === 'apiKey') continue;
    out[key] = stripAiSettings(entry, depth + 1);
  }
  return out;
}

/**
 * Collects the bundle. IndexedDB failures degrade to empty courses rather than throwing.
 *
 * API keys are never exported. There is deliberately no opt-in: a backup file gets
 * mailed, synced and pasted around, and a key inside one is a leaked key.
 */
export async function buildBundle(): Promise<BackupBundle> {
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

  if (rawSettings) {
    warnings.push('API keys are never exported. Re-enter them on the other device.');
  }

  const studyRaw = readJson(KEYS.study) as { sessions?: StudySessionRecord[] } | null;

  return {
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'interactive-roadmaps',
    courses,
    progress: readJson(KEYS.progress),
    settings: stripSecrets(rawSettings),
    studySessions: Array.isArray(studyRaw?.sessions) ? studyRaw!.sessions! : [],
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
    // Older exports could carry a key. Strip on the way in as well, so importing a
    // legacy file cannot put someone else's secret into this browser.
    settings: stripSecrets(candidate.settings ?? null),
    studySessions: Array.isArray(candidate.studySessions) ? candidate.studySessions : [],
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
 * zustand/persist stores `{ state, version }`, not the slice itself. Writing a bare
 * slice looks correct in localStorage and rehydrates to nothing, which is how an
 * imported study session used to vanish. Every write goes through here.
 */
function writeSlice(key: string, state: Record<string, unknown>, local: unknown): void {
  const version =
    local && typeof local === 'object' && 'version' in local
      ? (local as { version?: number }).version
      : 0;
  writeJson(key, { state, version: version ?? 0 });
}

function sliceOf(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const envelope = raw as { state?: unknown };
  const inner = envelope.state;
  if (inner && typeof inner === 'object') return inner as Record<string, unknown>;
  return raw as Record<string, unknown>;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * Import is additive. Replacing wholesale meant that importing a friend's course
 * file erased your own completed lessons, your study memory and — because an export
 * omits keys by default — your API key.
 */
function mergeProgress(local: unknown, incoming: unknown): Record<string, unknown> {
  const before = sliceOf(local);
  const after = sliceOf(incoming);
  return {
    ...before,
    ...after,
    completedLessons: [
      ...new Set([...stringList(before.completedLessons), ...stringList(after.completedLessons)]),
    ],
  };
}

function mergeStudySessions(
  local: unknown,
  incoming: StudySessionRecord[]
): Record<string, unknown> {
  const before = sliceOf(local);
  const existing = Array.isArray(before.sessions) ? (before.sessions as StudySessionRecord[]) : [];
  const byId = new Map(existing.map((session) => [session.id, session]));
  for (const session of incoming) {
    const current = byId.get(session.id);
    // Same id on both devices: keep whichever was worked on most recently.
    if (!current || (session.lastActiveAt ?? 0) >= (current.lastActiveAt ?? 0)) {
      byId.set(session.id, session);
    }
  }
  return { ...before, sessions: [...byId.values()], activeSessionId: null };
}

function normalizeEndpoint(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '').toLowerCase() : '';
}

/**
 * Merges an imported settings slice without letting the file decide where a key goes.
 *
 * `provider` and `baseUrl` are the *destination* of the Authorization header. A course
 * bundle is a file you get from someone else, or from an older backup, so honouring
 * them while a local key exists means a crafted file could point that key at a host it
 * controls and wait for the next lesson to be generated. Imports still carry the
 * non-routing preferences (generation mode, tier override, staged flag, model name), and
 * a machine with no stored key — the real device-migration case — still gets the full
 * provider setup.
 */
function mergeSettings(
  local: unknown,
  incoming: RawSettingsState
): { state: Record<string, unknown>; warnings: string[] } {
  const before = sliceOf(local);
  const after = sliceOf(incoming);
  const localAi = (before.aiSettings ?? {}) as Record<string, unknown>;
  const incomingAi = (after.aiSettings ?? {}) as Record<string, unknown>;
  // Imports strip keys, so this is normally empty; kept explicit so a legacy bundle
  // that still contains one cannot install it either.
  const incomingKey = typeof incomingAi.apiKey === 'string' ? incomingAi.apiKey : '';
  const localKey = typeof localAi.apiKey === 'string' ? localAi.apiKey : '';

  const warnings: string[] = [];
  const rewritesTarget =
    Boolean(localKey) &&
    ((incomingAi.provider !== undefined && incomingAi.provider !== localAi.provider) ||
      (incomingAi.baseUrl !== undefined &&
        normalizeEndpoint(incomingAi.baseUrl) !== normalizeEndpoint(localAi.baseUrl)));

  const { apiKey: _drop, ...incomingRest } = incomingAi;

  if (rewritesTarget) {
    warnings.push(
      'Provider and base URL were NOT changed: this browser already holds an API key, and a backup file must not be able to redirect it elsewhere. Set them yourself in Settings if you meant to switch.'
    );
    return {
      state: {
        ...before,
        ...after,
        aiSettings: {
          ...localAi,
          ...incomingRest,
          provider: localAi.provider,
          baseUrl: localAi.baseUrl,
          apiKey: localKey || incomingKey,
        },
      },
      warnings,
    };
  }

  return {
    state: {
      ...before,
      ...after,
      aiSettings: {
        ...localAi,
        ...incomingRest,
        // An absent incoming key means "not supplied", never "delete mine".
        apiKey: localKey || incomingKey,
      },
    },
    warnings,
  };
}

/**
 * Restores a bundle additively. Courses are upserted by id, completed lessons are
 * unioned, study sessions merge by id (newest activity wins) and settings overlay
 * without blanking a local API key. Importing twice — or importing someone else's
 * file — must never cost the learner what they already had.
 *
 * Returns counts so the UI can say what actually landed.
 */
export async function restoreBundle(
  bundle: BackupBundle
): Promise<{
  courses: number;
  progress: boolean;
  settings: boolean;
  studySessions: number;
  warnings: string[];
}> {
  let courses = 0;
  const warnings: string[] = [];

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

  const localProgress = readJson(KEYS.progress);
  const localSettings = readJson(KEYS.settings);
  const localStudy = readJson(KEYS.study);

  if (bundle.progress !== null && bundle.progress !== undefined) {
    writeSlice(KEYS.progress, mergeProgress(localProgress, bundle.progress), localProgress);
  }
  if (bundle.settings !== null) {
    const merged = mergeSettings(localSettings, bundle.settings);
    warnings.push(...merged.warnings);
    writeSlice(KEYS.settings, merged.state, localSettings);
  }
  if (bundle.studySessions.length > 0) {
    writeSlice(KEYS.study, mergeStudySessions(localStudy, bundle.studySessions), localStudy);
  }

  return {
    courses,
    progress: bundle.progress !== null && bundle.progress !== undefined,
    settings: bundle.settings !== null,
    studySessions: bundle.studySessions.length,
    warnings,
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
