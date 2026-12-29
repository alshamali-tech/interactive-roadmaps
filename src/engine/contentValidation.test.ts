/**
 * Authored content validation.
 *
 * `AGENTS.md` tells content authors to validate lessons against the Zod schemas
 * before appending them to a module bundle. This suite is that check, running on
 * every `npm test` — so an invalid hand-authored widget fails CI instead of being
 * silently stripped by lessonParser at runtime.
 *
 * It exists so the workflow needs no bespoke CLI script: Vite resolves the
 * TypeScript sources and the `@` alias here, which plain `node` cannot do for
 * extensionless relative imports.
 *
 * Hybrid content: authored lessons may also ship as JSON (live `track-module`
 * bundles loaded by src/curriculum/jsonTracks.ts, plus inert JSON drafts under
 * _drafts). JSON has no tsc coverage, so every JSON lesson is parsed here with
 * the FULL GeneratedLessonSchema — stricter than the widget-level check the TS
 * modules get, because tsc already checks their lesson shape.
 */
import { describe, it, expect } from 'vitest';
import { WidgetConfigSchema, DiagramSchema, GeneratedLessonSchema } from './generatorSchema';
import type { WidgetConfig } from './generatorSchema';
import { JsonModuleBundleSchema } from '@/curriculum/jsonTracks';

type LooseLesson = {
  id?: string;
  title?: string;
  content?: { markdown?: string; widgets?: WidgetConfig[] };
};

// Eagerly pull in every authored content module. Adding a new module file needs
// no change here.
const contentModules = import.meta.glob('../content/**/*.ts', {
  eager: true,
}) as Record<string, Record<string, unknown>>;

function isLessonShape(value: unknown): value is LooseLesson {
  return !!value && typeof value === 'object' && 'content' in (value as object);
}

function lessonsFrom(module: Record<string, unknown>): LooseLesson[] {
  // A module may export a bare lesson or an array of them. Only accepting arrays
  // silently skipped `content/test/integration-test.ts`, which is the one module
  // that exercises every widget type.
  return Object.values(module).flatMap((exported) => {
    if (Array.isArray(exported)) return exported.filter(isLessonShape);
    return isLessonShape(exported) ? [exported] : [];
  });
}

const collected = Object.entries(contentModules).flatMap(([filePath, module]) =>
  lessonsFrom(module).map((lesson) => ({ filePath, lesson }))
);

// ─── JSON content (hybrid path) ───────────────────────────────────────────────
// Live bundles (kind: "track-module") and JSON drafts both carry `lessons`.
// Files without lessons (course metadata, plans) are skipped. A lessons-bearing
// file OUTSIDE _drafts that lacks the kind marker is flagged: the loader would
// silently ignore it, which is exactly the failure mode this suite exists to kill.
// Read raw and parse here. With `import: 'default'` a malformed bundle aborts the
// whole suite at load time with Vite's bare `trailing characters at line 1 column N`
// and no file name — the opposite of what this suite is for.
const jsonFiles = import.meta.glob('../content/**/*.json', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const jsonCollected: { filePath: string; lesson: LooseLesson }[] = [];
const jsonBundles: { filePath: string; data: unknown }[] = [];
const jsonShapeErrors: string[] = [];

function describeJsonError(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const offset = Number(/position (\d+)/.exec(message)?.[1]);
  if (!Number.isFinite(offset)) return message;
  const upto = text.slice(0, offset);
  const line = upto.split('\n').length;
  const column = offset - (upto.lastIndexOf('\n') + 1) + 1;
  const around = text.slice(Math.max(0, offset - 40), offset + 40).replace(/\s+/g, ' ');
  const cleaned = message.replace(/\s*\(line \d+ column \d+\)/, '');
  return `${cleaned} at line ${line}, column ${column} — near: …${around}…`;
}

const parsedJson: [string, unknown][] = [];
for (const [filePath, text] of Object.entries(jsonFiles)) {
  if (typeof text !== 'string') {
    jsonShapeErrors.push(`${filePath}: expected raw JSON text, received ${typeof text}`);
    continue;
  }
  try {
    parsedJson.push([filePath, JSON.parse(text)]);
  } catch (error) {
    jsonShapeErrors.push(`${filePath}: not valid JSON — ${describeJsonError(text, error)}`);
  }
}

for (const [filePath, data] of parsedJson) {
  if (!data || typeof data !== 'object') continue;
  const obj = data as { kind?: unknown; lessons?: unknown };
  const isDraft = filePath.includes('/_drafts/');

  if ('kind' in obj) {
    if (obj.kind !== 'track-module') {
      jsonShapeErrors.push(
        `${filePath}: unknown kind "${String(obj.kind)}" — the only loadable kind is "track-module"`
      );
      continue;
    }
    jsonBundles.push({ filePath, data });
  } else if ('lessons' in obj && !Array.isArray(obj.lessons)) {
    jsonShapeErrors.push(`${filePath}: "lessons" must be an array`);
    continue;
  } else if (Array.isArray(obj.lessons) && !isDraft) {
    jsonShapeErrors.push(
      `${filePath}: has lessons but no kind: "track-module" — the loader would silently ignore it`
    );
  }

  if (Array.isArray(obj.lessons)) {
    obj.lessons.forEach((lesson, i) => {
      if (isLessonShape(lesson)) jsonCollected.push({ filePath, lesson });
      else jsonShapeErrors.push(`${filePath}: lessons[${i}] is not a lesson object`);
    });
  }
}

/**
 * Every widget needs a marker, and every marker needs a widget — an unmatched
 * reference renders as dead text or an unused component. HTML comments are
 * stripped first: content files park disabled markers like
 * <!-- {{widget:tcp-visualizer}} --> as authoring TODOs, and those never reach
 * the renderer, so flagging them would be a false positive.
 */
function assertWidgetMarkers(lessonId: string, markdown: string, widgets: WidgetConfig[]): void {
  const liveMarkdown = markdown.replace(/<!--[\s\S]*?-->/g, '');
  const referenced = [...liveMarkdown.matchAll(/\{\{widget:([^}]+)\}\}/g)].map((m) => m[1].trim());
  const declared = widgets.map((w) => w.id);
  for (const id of referenced) {
    expect(
      declared,
      `lesson "${lessonId}": markdown references {{widget:${id}}} with no matching widget`
    ).toContain(id);
  }
  for (const id of declared) {
    expect(
      referenced,
      `lesson "${lessonId}": widget "${id}" is declared but never placed in the markdown`
    ).toContain(id);
  }
}

describe('authored content validation', () => {
  it('finds lessons in every authored content module', () => {
    // Guards against the glob silently matching nothing and the suite passing vacuously.
    expect(contentModules).not.toEqual({});
    expect(collected.length).toBeGreaterThan(0);
    // `integration-test.ts` exports one bare lesson, not an array — the collector
    // used to skip that shape and never validate the module holding all 5 widgets.
    // The legacy TS tracks (ai-engineer, software-engineering) were removed to
    // _removed/, so the integration fixture is the only remaining TS content;
    // real curriculum is JSON and is validated by the JSON suite below.
    expect([...new Set(collected.map((c) => c.filePath))]).toEqual(
      expect.arrayContaining(['../content/test/integration-test.ts'])
    );
  });

  it.each(collected.map(({ filePath, lesson }) => [lesson.id ?? '(missing id)', filePath, lesson]))(
    'validates lesson %s (%s)',
    (lessonId, _filePath, lesson) => {
      expect(typeof lesson.title).toBe('string');
      expect((lesson.title ?? '').length).toBeGreaterThan(0);
      expect(Array.isArray(lesson.content?.widgets)).toBe(true);

      const widgets = lesson.content?.widgets ?? [];
      const markdown = lesson.content?.markdown ?? '';

      for (const widget of widgets) {
        const result = WidgetConfigSchema.safeParse(widget);
        if (!result.success) {
          throw new Error(
            `Widget "${String(widget?.id)}" in lesson "${lessonId}" is invalid: ` +
              result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
          );
        }
      }

      // Every widget needs a marker, and every marker needs a widget.
      assertWidgetMarkers(String(lessonId), markdown, widgets);

      // Diagrams are the newest widget type and the easiest to get wrong by hand.
      for (const widget of widgets) {
        if (widget.type !== 'context-diagram') continue;
        const diagram = (widget.props as { diagram?: unknown }).diagram;
        const result = DiagramSchema.safeParse(diagram);
        expect(
          result.success,
          `context-diagram "${widget.id}" failed DiagramSchema: ${
            result.success ? '' : result.error.issues.map((i) => i.message).join('; ')
          }`
        ).toBe(true);
      }
    }
  );
});

describe('JSON content validation', () => {
  it('collects JSON lessons without shape errors (non-vacuous)', () => {
    expect(jsonShapeErrors).toEqual([]);
    // Guards against the JSON path passing vacuously: JSON drafts and/or live
    // bundles exist today. If all JSON content is ever removed, update this.
    expect(jsonCollected.length).toBeGreaterThan(0);
  });

  it.each(jsonBundles.map(({ filePath, data }) => [filePath, data]))(
    'validates live bundle envelope %s',
    (filePath, data) => {
      const result = JsonModuleBundleSchema.safeParse(data);
      if (!result.success) {
        throw new Error(
          `${filePath}: ${result.error.issues
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; ')}`
        );
      }
    }
  );

  it.each(
    jsonCollected.map(({ filePath, lesson }) => [lesson.id ?? '(missing id)', filePath, lesson])
  )(
    'validates JSON lesson %s (%s)',
    (lessonId, filePath, lesson) => {
      // Full lesson schema — JSON has no tsc, so metadata/prerequisites/etc.
      // must be checked here, not just the widgets.
      const result = GeneratedLessonSchema.safeParse(lesson);
      if (!result.success) {
        throw new Error(
          `JSON lesson "${String(lessonId)}" in ${filePath} is invalid: ` +
            result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
        );
      }
      assertWidgetMarkers(
        String(lessonId),
        lesson.content?.markdown ?? '',
        lesson.content?.widgets ?? []
      );
    }
  );
});
