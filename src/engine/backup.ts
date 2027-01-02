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
import { db, saveGeneratedCourse, type CustomCourse } from './localCourses';
import type { StudySessionRecord } from './studyStore';
import { GeneratedCourseSchema, type GeneratedCourse } from './generatorSchema';
import { OUTCOME_RANK, pruneOldest, type WidgetSignal, type WidgetOutcome } from './signals';
import type { SrsCard } from './srs';

/**
 * v2 adds the two durable learning records that v1 silently dropped on migration:
 * the spaced-repetition queue and the rubric evidence (gates + attestations +
 * widget outcomes). v1 files still import — they simply carry neither.
 */
const BUNDLE_VERSION = 2;
const ACCEPTED_VERSIONS = [1, 2];

const KEYS = {
  settings: 'interactive-roadmaps-settings',
  progress: 'interactive-roadmaps-progress',
  study: 'interactive-roadmaps-study-sessions',
  srs: 'interactive-roadmaps-srs',
  signals: 'interactive-roadmaps-signals',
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
  /** v2+: raw persisted SRS slice ({ state: { cards } }). Absent in v1 files. */
  srs?: unknown;
  /** v2+: raw persisted signals slice ({ state: { widgets, gates, attest } }). */
  signals?: unknown;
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
    srs: readJson(KEYS.srs),
    signals: readJson(KEYS.signals),
    warnings,
  };
}

export function bundleSummary(bundle: BackupBundle): string {
  const parts = [`${bundle.courses.length} course(s)`];
  if (bundle.studySessions.length) parts.push(`${bundle.studySessions.length} study session(s)`);
  if (bundle.progress) parts.push('lesson progress');
  const cards = srsCardsOf(bundle.srs);
  if (Object.keys(cards).length) parts.push(`${Object.keys(cards).length} review card(s)`);
  const ev = signalsOf(bundle.signals);
  const evidence = Object.keys(ev.gates).length + Object.keys(ev.attest).length;
  if (evidence) parts.push(`${evidence} rubric evidence entr(ies)`);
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
  if (typeof candidate.version !== 'number' || !ACCEPTED_VERSIONS.includes(candidate.version)) {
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
    srs: candidate.srs ?? null,
    signals: candidate.signals ?? null,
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

// ── v2: the review queue and the rubric evidence ────────────────────────────

/** Read the cards map out of a raw persisted SRS slice, dropping malformed rows. */
export function srsCardsOf(raw: unknown): Record<string, SrsCard> {
  const cards = sliceOf(raw).cards;
  if (!cards || typeof cards !== 'object') return {};
  const out: Record<string, SrsCard> = {};
  for (const [key, value] of Object.entries(cards as Record<string, unknown>)) {
    const c = value as Partial<SrsCard> | null;
    if (
      c && typeof c.lessonId === 'string' && c.lessonId &&
      typeof c.box === 'number' && Number.isFinite(c.box) &&
      typeof c.dueDay === 'number' && Number.isFinite(c.dueDay)
    ) {
      out[key] = {
        lessonId: c.lessonId,
        box: Math.max(0, Math.floor(c.box)),
        dueDay: Math.floor(c.dueDay),
        addedDay: typeof c.addedDay === 'number' ? Math.floor(c.addedDay) : Math.floor(c.dueDay),
        ...(typeof c.lastReviewedDay === 'number' ? { lastReviewedDay: Math.floor(c.lastReviewedDay) } : {}),
        reviews: typeof c.reviews === 'number' ? Math.max(0, Math.floor(c.reviews)) : 0,
      };
    }
  }
  return out;
}

/**
 * Pure: keep the MORE ADVANCED card per lesson — higher box, then more reviews,
 * then the earlier due day (the more urgent one). Importing an older device's
 * file must never demote a card you have already worked up to box 4.
 */
export function mergeSrsCards(
  local: Record<string, SrsCard>,
  incoming: Record<string, SrsCard>
): Record<string, SrsCard> {
  const out: Record<string, SrsCard> = { ...local };
  for (const [id, card] of Object.entries(incoming)) {
    const cur = out[id];
    if (
      !cur ||
      card.box > cur.box ||
      (card.box === cur.box && card.reviews > cur.reviews) ||
      (card.box === cur.box && card.reviews === cur.reviews && card.dueDay < cur.dueDay)
    ) {
      out[id] = card;
    }
  }
  return out;
}

export interface SignalsSlice {
  widgets: Record<string, WidgetSignal>;
  gates: Record<string, number>;
  attest: Record<string, number>;
}

const OUTCOMES: WidgetOutcome[] = ['run', 'justified', 'pass'];

/** Read + sanitize the three signal maps out of a raw persisted slice. */
export function signalsOf(raw: unknown): SignalsSlice {
  const s = sliceOf(raw);
  const widgets: Record<string, WidgetSignal> = {};
  const gates: Record<string, number> = {};
  const attest: Record<string, number> = {};
  const w = s.widgets;
  if (w && typeof w === 'object') {
    for (const [k, v] of Object.entries(w as Record<string, unknown>)) {
      const e = v as Partial<WidgetSignal> | null;
      if (e && typeof e.outcome === 'string' && OUTCOMES.includes(e.outcome as WidgetOutcome)) {
        widgets[k] = {
          outcome: e.outcome as WidgetOutcome,
          at: typeof e.at === 'number' ? e.at : 0,
          runs: typeof e.runs === 'number' ? Math.max(0, Math.floor(e.runs)) : 0,
        };
      }
    }
  }
  for (const [map, target] of [[s.gates, gates], [s.attest, attest]] as const) {
    if (map && typeof map === 'object') {
      for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) target[k] = v;
      }
    }
  }
  return { widgets, gates, attest };
}

/**
 * Pure: merge recorded work additively. Gates keep the higher count, attestations
 * union (newest timestamp wins), widget outcomes stay sticky-best with the larger
 * run count — re-importing the same file twice cannot inflate the counters.
 */
export function mergeSignals(local: SignalsSlice, incoming: SignalsSlice): SignalsSlice {
  const gates: Record<string, number> = { ...local.gates };
  for (const [k, v] of Object.entries(incoming.gates)) gates[k] = Math.max(gates[k] ?? 0, v);
  const attest: Record<string, number> = { ...local.attest };
  for (const [k, v] of Object.entries(incoming.attest)) attest[k] = Math.max(attest[k] ?? 0, v);
  const widgets: Record<string, WidgetSignal> = { ...local.widgets };
  for (const [k, v] of Object.entries(incoming.widgets)) {
    const cur = widgets[k];
    if (!cur) { widgets[k] = v; continue; }
    widgets[k] = {
      outcome: OUTCOME_RANK[cur.outcome] >= OUTCOME_RANK[v.outcome] ? cur.outcome : v.outcome,
      at: Math.max(cur.at, v.at),
      runs: Math.max(cur.runs, v.runs),
    };
  }
  return { widgets: pruneOldest(widgets, 4000), gates, attest };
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
  reviewCards: number;
  rubricEvidence: number;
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

  // v2 records. A v1 file carries neither, so these are no-ops there.
  const incomingCards = srsCardsOf(bundle.srs);
  let reviewCards = 0;
  if (Object.keys(incomingCards).length > 0) {
    const localSrs = readJson(KEYS.srs);
    const merged = mergeSrsCards(srsCardsOf(localSrs), incomingCards);
    reviewCards = Object.keys(merged).length;
    writeSlice(KEYS.srs, { cards: merged }, localSrs);
  }

  const incomingSignals = signalsOf(bundle.signals);
  let rubricEvidence = 0;
  if (
    Object.keys(incomingSignals.widgets).length > 0 ||
    Object.keys(incomingSignals.gates).length > 0 ||
    Object.keys(incomingSignals.attest).length > 0
  ) {
    const localSignals = readJson(KEYS.signals);
    const merged = mergeSignals(signalsOf(localSignals), incomingSignals);
    rubricEvidence = Object.keys(merged.gates).length + Object.keys(merged.attest).length;
    writeSlice(KEYS.signals, { ...merged }, localSignals);
  }

  return {
    courses,
    progress: bundle.progress !== null && bundle.progress !== undefined,
    settings: bundle.settings !== null,
    studySessions: bundle.studySessions.length,
    reviewCards,
    rubricEvidence,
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

// ── Sharing ONE course ──────────────────────────────────────────────────────

/**
 * A single generated course, for handing to someone else.
 *
 * Deliberately NOT a backup: it carries only the course content (title,
 * description, lessons) — no id, no createdAt, no progress, no settings, no keys,
 * no chat history. A shareable file must not leak the sender's learning record,
 * and the receiver's own progress must not be touched by opening it.
 */
export interface CourseShareFile {
  app: 'interactive-roadmaps';
  kind: 'course';
  version: 1;
  exportedAt: string;
  course: GeneratedCourse;
}

export function buildCourseShare(course: CustomCourse): CourseShareFile {
  return {
    app: 'interactive-roadmaps',
    kind: 'course',
    version: 1,
    exportedAt: new Date().toISOString(),
    course: {
      title: course.title,
      description: course.description,
      lessons: course.lessons,
    },
  };
}

/** Validates an untrusted shared-course file before anything is written. */
export function parseCourseShare(text: string): GeneratedCourse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `That file is not valid JSON: ${error instanceof Error ? error.message : ''}`,
      { cause: error }
    );
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Course file is not an object.');
  const f = parsed as Partial<CourseShareFile>;
  if (f.app !== 'interactive-roadmaps' || f.kind !== 'course') {
    throw new Error('This is not an Interactive Roadmaps course file.');
  }
  if (f.version !== 1) throw new Error(`Unsupported course file version ${String(f.version)}.`);
  const result = GeneratedCourseSchema.safeParse(f.course);
  if (!result.success) {
    throw new Error(
      `The course inside that file is invalid: ${result.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`
    );
  }
  return result.data;
}

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'course'
  );
}

/** Downloads one course as a shareable file (content only). */
export function downloadCourseShare(course: CustomCourse): string {
  const share = buildCourseShare(course);
  const name = `course-${slugify(course.title)}.json`;
  const blob = new Blob([JSON.stringify(share, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return name;
}

/**
 * Imports a shared course as a NEW local course (fresh id + createdAt), so it can
 * never overwrite one of yours that happens to share an id. Progress is untouched.
 */
export async function importCourseShare(
  text: string
): Promise<{ id: string; title: string; lessons: number }> {
  const course = parseCourseShare(text);
  const id = await saveGeneratedCourse(course);
  return { id, title: course.title, lessons: course.lessons.length };
}
