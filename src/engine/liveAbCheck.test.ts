/// <reference types="node" />
/**
 * Live A/B harness for staged vs single-call generation.
 *
 * This exists because every other test in the repo mocks `generateRawCompletion`, so
 * nothing has ever measured the thing Sprint 2 claims: that splitting a lesson into
 * stages produces better output on a weak model. It is skipped unless `LIVE_AB=1`, so
 * the normal suite stays fast, deterministic and offline.
 *
 * Usage (see docs/EVALUATION.md):
 *   $env:LIVE_AB='1'
 *   $env:AI_PROVIDER='ollama'; $env:AI_MODEL='qwen2.5:7b'
 *   $env:AI_BASE_URL='http://localhost:11434/v1'
 *   $env:ARTICLE_FILE='sample.md'
 *   npx vitest run src/engine/liveAbCheck.test.ts
 *
 * It prints a comparison table and writes both lessons to ab-results/ for reading.
 * The numbers are cheap; the judgement of which one is worth reading stays human.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { generateCoursePlan, generateLessonsFromPlan, regenerateLesson } from './courseGenerator';
import type { AISettings, AIProvider } from './settings';
import type { GeneratedLesson } from './generatorSchema';

const enabled = process.env.LIVE_AB === '1';
const provider = (process.env.AI_PROVIDER ?? 'ollama') as AIProvider;
const model = process.env.AI_MODEL ?? '';
const baseUrl = process.env.AI_BASE_URL ?? 'http://localhost:11434/v1';
const apiKey = process.env.AI_API_KEY ?? '';
const articleFile = process.env.ARTICLE_FILE ?? '';
const numLessons = Number(process.env.AB_LESSONS ?? 2);
const timeoutMs = Number(process.env.AB_TIMEOUT_MS ?? 900000);

const settings: AISettings = {
  provider,
  apiKey,
  baseUrl,
  model,
  generationMode: 'focused',
  // Deliberately left at auto: the harness should measure the tier the app infers.
  modelTierOverride: 'auto',
};

/** Rough size proxy: real tokenisers are provider-specific, chars/4 is comparable across runs. */
function approxTokens(text: string): number {
  return Math.round(text.length / 4);
}

interface RunMetrics {
  mode: 'staged' | 'single';
  ok: boolean;
  seconds: number;
  words: number;
  headings: number;
  widgets: string[];
  violations: number;
  error?: string;
  lessons: GeneratedLesson[];
}

function measure(
  mode: 'staged' | 'single',
  seconds: number,
  lessons: GeneratedLesson[],
  error?: string
): RunMetrics {
  const first = lessons[0];
  const markdown = first?.content.markdown ?? '';

  return {
    mode,
    ok: !error && !!first,
    seconds: Math.round(seconds),
    words: markdown.trim().split(/\s+/).filter(Boolean).length,
    headings: (markdown.match(/^#{1,6}\s/gm) ?? []).length,
    widgets: (first?.content.widgets ?? []).map((widget) => widget.type),
    // Declared-but-unplaced widgets are the failure mode readers notice as dead text.
    violations: (first?.content.widgets ?? []).filter(
      (widget) => !markdown.includes(`<widget id="${widget.id}"`) && !markdown.includes(`{{widget:${widget.id}}}`)
    ).length,
    error,
    lessons,
  };
}

async function run(
  mode: 'staged' | 'single',
  source: string,
  plan: Parameters<typeof generateLessonsFromPlan>[1]
): Promise<RunMetrics> {
  const started = Date.now();
  try {
    const course = await generateLessonsFromPlan(source, plan, settings, {
      staged: mode === 'staged',
      resume: false,
      onProgress: (progress) => console.info(`  [${mode}] ${progress.message}`),
    });
    return measure(mode, (Date.now() - started) / 1000, course.lessons);
  } catch (error) {
    console.error(`  [${mode}] failed:`, error);
    return measure(
      mode,
      (Date.now() - started) / 1000,
      [],
      error instanceof Error ? error.message : String(error)
    );
  }
}

describe.skipIf(!enabled)('Live A/B: staged vs single-call', () => {
  it(
    'produces a comparison table for a human to judge',
    async () => {
      expect(model, 'set AI_MODEL').not.toBe('');
      expect(articleFile && existsSync(resolve(articleFile)), 'set ARTICLE_FILE to an existing file').toBe(
        true
      );

      const source = readFileSync(resolve(articleFile), 'utf8');
      console.info(
        `\nSource: ${articleFile} (${approxTokens(source)} approx tokens of input)\nProvider: ${provider} ${model}\nLessons requested: ${numLessons}\n`
      );

      // One shared plan, so the only variable is the generation mode.
      const plan = await generateCoursePlan(source, numLessons, settings, {});
      console.info(`Plan: ${plan.lessons.map((l) => l.title).join(' | ')}\n`);

      const single = await run('single', source, plan);
      const staged = await run('staged', source, plan);

      const rows = [single, staged];
      const header = ['mode', 'ok', 'sec', 'words', 'headings', 'widgets', 'unplaced', 'error'];
      const table = [
        header,
        ...rows.map((row) => [
          row.mode,
          row.ok ? 'yes' : 'NO',
          String(row.seconds),
          String(row.words),
          String(row.headings),
          row.widgets.join('+') || 'none',
          String(row.violations),
          row.error?.slice(0, 40) ?? '',
        ]),
      ];
      const width = header.map((_, i) => Math.max(...table.map((r) => r[i].length)));
      console.info(table.map((r) => r.map((c, i) => c.padEnd(width[i])).join('  ')).join('\n'));

      mkdirSync('ab-results', { recursive: true });
      for (const row of rows) {
        writeFileSync(
          resolve('ab-results', `${row.mode}.json`),
          JSON.stringify(
            { mode: row.mode, provider, model, metrics: { ...row, lessons: undefined }, lessons: row.lessons },
            null,
            2
          ),
          'utf8'
        );
      }
      console.info('\nWrote ab-results/single.json and ab-results/staged.json — read both lessons.\n');

      // Only structural guarantees are asserted; quality is the human's judgement.
      expect(single.lessons.length).toBeGreaterThan(0);
      expect(staged.lessons.length).toBeGreaterThan(0);
    },
    timeoutMs
  );

  it(
    'measures a single-lesson regeneration under staged mode',
    async () => {
      const source = readFileSync(resolve(articleFile), 'utf8');
      const plan = await generateCoursePlan(source, 1, settings, {});
      const course = await generateLessonsFromPlan(source, plan, settings, { staged: true });

      const started = Date.now();
      const regenerated = await regenerateLesson(source, plan, 0, course.lessons, settings, {
        staged: true,
      });
      console.info(
        `\nRegenerated 1 lesson in ${((Date.now() - started) / 1000).toFixed(1)}s, ` +
          `${approxTokens(regenerated[0].content.markdown)} approx tokens out.\n`
      );
      expect(regenerated[0].content.markdown.length).toBeGreaterThan(0);
    },
    timeoutMs
  );
});
