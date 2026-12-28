/**
 * Executable widget audit — the scalable answer to "review every widget".
 *
 * contentValidation.test.ts proves every widget is *schema-valid* and every marker
 * matches. This suite goes further and *runs* the authored widget code, catching the
 * defect classes that schema validation cannot see and that have actually bitten this
 * project: a sandbox whose processFunction throws on its own default input, a mutator
 * whose "broken" code already passes every test (nothing to fix), and a trade-off with
 * out-of-range metrics. It mirrors the real runtime semantics of Sandbox.tsx and
 * Mutator.tsx so a pass here means the widget behaves, not just that it parses.
 *
 * Hard assertions (must pass): sandbox runs on its default without throwing; mutator
 * broken code fails >= 1 test; trade-off shape is sane. Tolerance and dead-input findings
 * for key=value labs are *reported* (console.warn) rather than asserted, so a legacy lab
 * surfaces as a finding to fix instead of silently breaking the whole suite.
 *
 * No custom CLI script: this runs under the existing Vitest runner (AGENTS.md).
 */
import { describe, it, expect } from 'vitest';
import { WidgetConfigSchema } from './generatorSchema';
import type { WidgetConfig } from './generatorSchema';

interface LooseLesson {
  id?: string;
  content?: { markdown?: string; widgets?: WidgetConfig[] };
}

const jsonFiles = import.meta.glob('../content/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

const widgets: { lessonId: string; widget: WidgetConfig }[] = [];
for (const [filePath, data] of Object.entries(jsonFiles)) {
  if (filePath.includes('/_drafts/')) continue;
  if (!data || typeof data !== 'object') continue;
  const obj = data as { kind?: unknown; lessons?: unknown };
  if (obj.kind !== 'track-module' || !Array.isArray(obj.lessons)) continue;
  for (const lesson of obj.lessons as LooseLesson[]) {
    for (const w of lesson.content?.widgets ?? []) {
      const parsed = WidgetConfigSchema.safeParse(w);
      if (parsed.success) widgets.push({ lessonId: String(lesson.id), widget: parsed.data });
    }
  }
}

// ── Sandbox executor: mirrors Sandbox.tsx computeOutput exactly ──────────────
function runSandbox(processFunction: string, input: string): { out: string; err: string | null } {
  try {
    // Authored lesson code, run the same way the widget runs it. Strict mode; the
    // function body is authored content, never learner input in this audit.
    // eslint-disable-next-line no-new-func
    const executor = new Function(
      'input',
      `"use strict";\n${processFunction}\nif (typeof process !== "function") { throw new Error("must define process(input)"); }\nreturn process(input);`
    );
    const result = executor(input);
    return { out: result == null ? '' : String(result), err: null };
  } catch (e) {
    return { out: '', err: e instanceof Error ? e.message : String(e) };
  }
}

// ── Mutator semantics: ported from Mutator.tsx ───────────────────────────────
function parseTestCase(raw: string): { call: string; expected: string } | null {
  const i = raw.lastIndexOf('=>');
  if (i === -1) return null;
  const call = raw.slice(0, i).trim();
  const expected = raw.slice(i + 2).trim();
  return call && expected ? { call, expected } : null;
}
function parseExpected(raw: string): unknown {
  const t = raw.trim();
  if (t === 'null') return null;
  if (t === 'undefined') return undefined;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  try {
    // Authored expected literals are JS (unquoted keys), not JSON — same as Mutator.tsx.
    // eslint-disable-next-line no-new-func
    return new Function(`return (${t})`)();
  } catch {
    return t;
  }
}
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
function runMutator(brokenCode: string, call: string): { actual: unknown; error: string | null } {
  try {
    // Runs the authored broken code against an authored test call — the exercise itself.
    // eslint-disable-next-line no-new-func
    const fn = new Function(`"use strict";\n${brokenCode}\nreturn (${call});`);
    return { actual: fn(), error: null };
  } catch (e) {
    return { actual: undefined, error: e instanceof Error ? e.message : String(e) };
  }
}

const byType = (t: string) => widgets.filter((w) => w.widget.type === t);
const toleranceFindings: string[] = [];
const deadKeyFindings: string[] = [];

describe('widget audit — census', () => {
  it('collects widgets non-vacuously and reports the type census', () => {
    expect(widgets.length).toBeGreaterThan(0);
    const census: Record<string, number> = {};
    for (const { widget } of widgets) census[widget.type] = (census[widget.type] ?? 0) + 1;
    // eslint-disable-next-line no-console
    console.info('[widget audit] census:', JSON.stringify(census), 'total', widgets.length);
    // eslint-disable-next-line no-console
    console.info('[widget audit] provider-gated socratic-chat:', byType('socratic-chat').length);
  });
});

describe('widget audit — sandbox runs on its default', () => {
  it.each(byType('sandbox').map((w) => [w.lessonId, w.widget.id, w.widget]))(
    '%s / %s',
    (lessonId, widgetId, widget) => {
      const props = (widget as { props: { processFunction?: string; initialState: string } }).props;
      if (!props.processFunction) return; // echo sandbox: input passes through, nothing to run
      const { err } = runSandbox(props.processFunction, props.initialState);
      expect(err, `sandbox ${widgetId} in ${lessonId} threw on its own default: ${err}`).toBeNull();

      // Report-only: key=value labs should tolerate reordering and have no dead keys.
      const pairs = props.initialState.match(/[A-Za-z]+ *= *[A-Za-z0-9]+/g);
      if (pairs && pairs.length >= 2 && /^\s*[A-Za-z]+ *=/.test(props.initialState)) {
        const base = runSandbox(props.processFunction, props.initialState).out;
        const reordered = runSandbox(props.processFunction, [...pairs].reverse().join(' ')).out;
        if (reordered !== base) toleranceFindings.push(`${lessonId}/${widgetId}: reorder changes output`);
        for (const pair of pairs) {
          const key = pair.split('=')[0].trim();
          const perturbed = props.initialState.replace(pair, `${key}=999999`);
          if (runSandbox(props.processFunction, perturbed).out === base) {
            deadKeyFindings.push(`${lessonId}/${widgetId}: key "${key}" may not change output`);
          }
        }
      }
    }
  );
});

describe('widget audit — mutator broken code is genuinely broken', () => {
  it.each(byType('mutator').map((w) => [w.lessonId, w.widget.id, w.widget]))(
    '%s / %s',
    (lessonId, widgetId, widget) => {
      const props = (widget as { props: { brokenCode: string; testCases: string[] } }).props;
      expect(props.testCases.length, `mutator ${widgetId} has no tests`).toBeGreaterThan(0);
      let failures = 0;
      for (const raw of props.testCases) {
        const parsed = parseTestCase(raw);
        expect(parsed, `mutator ${widgetId}: unparseable test "${raw}"`).not.toBeNull();
        if (!parsed) continue;
        const { actual, error } = runMutator(props.brokenCode, parsed.call);
        const passed = error === null && deepEqual(actual, parseExpected(parsed.expected));
        if (!passed) failures++;
      }
      expect(failures, `mutator ${widgetId} in ${lessonId}: broken code passes ALL tests (nothing to fix)`).toBeGreaterThan(0);
    }
  );
});

describe('widget audit — trade-off shape', () => {
  it.each(byType('trade-off').map((w) => [w.lessonId, w.widget.id, w.widget]))(
    '%s / %s',
    (_lessonId, widgetId, widget) => {
      const props = (widget as { props: { options: { metrics: Record<string, number> }[] } }).props;
      expect(props.options.length).toBeGreaterThanOrEqual(2);
      expect(props.options.length).toBeLessThanOrEqual(4);
      for (const opt of props.options) {
        for (const [k, v] of Object.entries(opt.metrics)) {
          expect(v, `${widgetId} metric ${k} out of 1-10`).toBeGreaterThanOrEqual(1);
          expect(v, `${widgetId} metric ${k} out of 1-10`).toBeLessThanOrEqual(10);
        }
      }
    }
  );
});

describe('widget audit — findings report (report-only)', () => {
  it('logs tolerance and dead-key findings for key=value labs', () => {
    if (toleranceFindings.length) {
      // eslint-disable-next-line no-console
      console.warn('[widget audit] tolerance findings:\n' + toleranceFindings.join('\n'));
    }
    if (deadKeyFindings.length) {
      // eslint-disable-next-line no-console
      console.warn('[widget audit] dead-key findings:\n' + deadKeyFindings.join('\n'));
    }
    // eslint-disable-next-line no-console
    console.info(`[widget audit] tolerance findings: ${toleranceFindings.length}, dead-key findings: ${deadKeyFindings.length}`);
    expect(true).toBe(true);
  });
});
