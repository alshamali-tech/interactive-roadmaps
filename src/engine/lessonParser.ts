/**
 * Lesson Parser — Two-pass generation support
 *
 * Parses markdown with :::widget markers into structured lesson data.
 * This is the second pass in "focused" generation mode:
 *   Pass 1: LLM writes natural markdown with widget markers
 *   Pass 2: This parser extracts widgets and builds valid lesson JSON
 *
 * Widget marker format:
 *   :::widget <type>
 *   key: value
 *   key: value
 *   key: value
 *   key: value
 *   :::
 *
 * Supported types: sandbox, mutator, trade-off (also accepts trade_off),
 *                  context-diagram (also accepts context_diagram), socratic-chat,
 *                  html-preview (also accepts html_preview)
 * Invalid widgets are silently skipped rather than failing the whole lesson.
 */

import { WidgetConfigSchema, DiagramSchema, type WidgetConfig, type Diagram } from './generatorSchema';

// Matches :::widget <type> ... ::: blocks (non-greedy)
// \n? before closing ::: allows matching empty-body widgets like :::widget sandbox\n:::
const WIDGET_BLOCK_RE = /:::widget\s+(sandbox|mutator|trade-off|trade_off|context-diagram|context_diagram|socratic-chat|socratic_chat|html-preview|html_preview)[ \t]*\n([\s\S]*?)\n?:::/gi;

/**
 * Parse key: value pairs from a widget block body.
 * Handles:
 * - Simple string values: `key: value`
 * - Multiline values (continuation lines that don't start with `key:`)
 * - Repeated keys become arrays (for testCase, pro, con)
 */
function parseWidgetBody(body: string): Record<string, string | string[]> {
  const props: Record<string, string | string[]> = {};
  const lines = body.split('\n');

  let currentKey = '';
  const currentLines: string[] = [];

  function flush() {
    if (!currentKey) return;
    const val = currentLines.join('\n').trim();
    if (props[currentKey] !== undefined) {
      // Key repeated — convert to array
      const existing = props[currentKey];
      if (Array.isArray(existing)) {
        existing.push(val);
      } else {
        props[currentKey] = [existing as string, val];
      }
    } else {
      props[currentKey] = val;
    }
    currentLines.length = 0;
  }

  for (const line of lines) {
    const trimmed = line.trim();
    // Blank lines inside a multiline value are content (code formatting), not
    // separators — keep them once a key is open.
    if (!trimmed) {
      if (currentKey) currentLines.push('');
      continue;
    }

    // A new key: value pair only when the line starts at column 0. An INDENTED
    // "word:" line is a continuation — this is what lets css/js values contain
    // lines like "color: red" or "foo: 1" without being torn into fake keys.
    const indented = /^[ \t]/.test(line);
    const kv = indented ? null : trimmed.match(/^([a-zA-Z_]\w*):\s*(.*)$/);
    if (kv) {
      flush();
      currentKey = kv[1];
      if (kv[2]) currentLines.push(kv[2]);
      continue;
    }

    // Continuation line
    if (currentKey) {
      currentLines.push(trimmed);
    }
  }
  flush();

  return props;
}

function asString(val: string | string[] | undefined, fallback = ''): string {
  if (Array.isArray(val)) return val.join('\n');
  return val ?? fallback;
}

function asStringArray(val: string | string[] | undefined): string[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') return [val];
  return [];
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'string' ? parseFloat(val) : Number(val);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Try to parse a string as JSON. Returns null if parsing fails.
 */
function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeSandbox(props: Record<string, string | string[]>): WidgetConfig | null {
  const inputTypeStr = asString(props.inputType).toLowerCase();
  const inputType = inputTypeStr === 'code' ? 'code' : 'text';

  const outputTypeStr = asString(props.outputType).toLowerCase();
  const outputType = outputTypeStr === 'html' ? 'html' : outputTypeStr === 'json' ? 'json' : 'text';

  const widget: WidgetConfig = {
    id: '',
    type: 'sandbox',
    props: {
      inputType,
      outputType,
      initialState: asString(props.initialState, 'Try it...'),
      processFunction: asString(props.processFunction) || undefined,
      label: asString(props.label) || undefined,
      placeholder: asString(props.placeholder) || undefined,
      tokenLimit: props.tokenLimit ? clampNumber(props.tokenLimit, 1, 100000, 0) || undefined : undefined,
      widgetId: asString(props.widgetId) || undefined,
    },
  };

  const validation = WidgetConfigSchema.safeParse(widget);
  return validation.success ? validation.data : null;
}

function normalizeMutator(props: Record<string, string | string[]>): WidgetConfig | null {
  // Accept both testCase and testCases as the repeated key
  let testCases = asStringArray(props.testCase);
  if (testCases.length === 0) testCases = asStringArray(props.testCases);

  const validLanguages = ['python', 'javascript', 'typescript', 'sql'] as const;
  const lang = asString(props.language, 'javascript').toLowerCase();
  const language = validLanguages.includes(lang as typeof validLanguages[number])
    ? (lang as typeof validLanguages[number])
    : 'javascript';

  const widget: WidgetConfig = {
    id: '',
    type: 'mutator',
    props: {
      language,
      brokenCode: asString(props.brokenCode),
      hint: asString(props.hint),
      testCases,
      title: asString(props.title) || undefined,
    },
  };

  const validation = WidgetConfigSchema.safeParse(widget);
  return validation.success ? validation.data : null;
}

function normalizeTradeOff(props: Record<string, string | string[]>): WidgetConfig | null {
  // Flat naming convention: optionA_name, optionA_pro, optionA_con, optionA_cost, etc.
  const options = [];

  for (const prefix of ['optionA', 'optionB', 'optionC', 'optionD']) {
    const name = asString(props[`${prefix}_name`]);
    if (!name) continue;

    const pros = asStringArray(props[`${prefix}_pro`]);
    if (pros.length === 0) {
      // Also accept comma-separated in a single value
      const prosStr = asString(props[`${prefix}_pros`]);
      if (prosStr) pros.push(...prosStr.split(',').map(s => s.trim()).filter(Boolean));
    }

    const cons = asStringArray(props[`${prefix}_con`]);
    if (cons.length === 0) {
      const consStr = asString(props[`${prefix}_cons`]);
      if (consStr) cons.push(...consStr.split(',').map(s => s.trim()).filter(Boolean));
    }

    options.push({
      id: prefix.toLowerCase().replace('option', 'opt-'),
      name,
      description: asString(props[`${prefix}_description`]),
      pros,
      cons,
      metrics: {
        cost: clampNumber(props[`${prefix}_cost`], 1, 10, 5),
        performance: clampNumber(props[`${prefix}_performance`], 1, 10, 5),
        complexity: clampNumber(props[`${prefix}_complexity`], 1, 10, 5),
        scalability: clampNumber(props[`${prefix}_scalability`], 1, 10, 5),
      },
    });
  }

  // Need at least 2 options
  while (options.length < 2) {
    options.push({
      id: `opt-${options.length}`,
      name: `Option ${options.length + 1}`,
      description: '',
      pros: [],
      cons: [],
      metrics: { cost: 5, performance: 5, complexity: 5, scalability: 5 },
    });
  }

  const widget: WidgetConfig = {
    id: '',
    type: 'trade-off',
    props: {
      scenario: asString(props.scenario, 'Choose the best approach'),
      options: options.slice(0, 4),
      explanation: asString(props.explanation) || undefined,
      requireJustification:
        asString(props.requireJustification).toLowerCase() === 'true' ? true : undefined,
    },
  };

  const validation = WidgetConfigSchema.safeParse(widget);
  return validation.success ? validation.data : null;
}

/**
 * Parse and validate a context-diagram widget body.
 * Supports two formats:
 * 1. JSON body: The entire body is a JSON object matching DiagramSchema
 * 2. Key-value: `diagram: <json-string>` where the value is parsed as JSON
 *
 * Returns null if validation fails, logging a warning with the error details.
 */
function normalizeContextDiagram(body: string, props: Record<string, string | string[]>): WidgetConfig | null {
  let diagramData: unknown = null;

  // Try to parse the entire body as JSON first
  const trimmedBody = body.trim();
  if (trimmedBody.startsWith('{')) {
    diagramData = tryParseJson(trimmedBody);
  }

  // Fall back to the 'diagram' key-value pair
  if (diagramData === null) {
    const diagramStr = asString(props.diagram);
    if (diagramStr) {
      diagramData = tryParseJson(diagramStr);
    }
  }

  if (diagramData === null) {
    console.warn('[lessonParser] context-diagram: Could not parse diagram data as JSON');
    return null;
  }

  // Validate against DiagramSchema
  const result = DiagramSchema.safeParse(diagramData);
  if (!result.success) {
    const errors = result.error.issues
      .map(i => `  • ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    console.warn(
      `[lessonParser] context-diagram: Diagram could not be rendered due to structural issues.\n${errors}`
    );
    return null;
  }

  const diagram: Diagram = result.data;

  const widget: WidgetConfig = {
    id: '',
    type: 'context-diagram',
    props: {
      diagram,
    },
  };

  const validation = WidgetConfigSchema.safeParse(widget);
  return validation.success ? validation.data : null;
}

/**
 * html-preview: a tiny live page rendered in a sandboxed iframe (see previewDoc).
 * `html` is required and non-empty; css/js/title/brief/height are optional. The
 * multiline css/js values survive because parseWidgetBody treats indented lines
 * as continuations.
 */
function normalizeHtmlPreview(props: Record<string, string | string[]>): WidgetConfig | null {
  const html = asString(props.html).trim();
  if (!html) return null;

  const widget: WidgetConfig = {
    id: '',
    type: 'html-preview',
    props: {
      html,
      css: asString(props.css) || undefined,
      js: asString(props.js) || undefined,
      title: asString(props.title) || undefined,
      brief: asString(props.brief) || undefined,
      height: props.height ? Math.round(clampNumber(props.height, 120, 900, 320)) : undefined,
    },
  };

  const validation = WidgetConfigSchema.safeParse(widget);
  return validation.success ? validation.data : null;
}

function normalizeSocraticChat(props: Record<string, string | string[]>): WidgetConfig | null {
  const modeStr = asString(props.mode, 'tutor').toLowerCase();
  const mode = ['tutor', 'interview', 'challenge'].includes(modeStr)
    ? (modeStr as 'tutor' | 'interview' | 'challenge')
    : 'tutor';

  const difficultyStr = asString(props.difficulty, 'mid').toLowerCase();
  const difficulty = ['junior', 'mid', 'senior'].includes(difficultyStr)
    ? (difficultyStr as 'junior' | 'mid' | 'senior')
    : 'mid';

  // Parse challenge questions from repeated challengeQuestion/challengeAnswer keys
  const questions = asStringArray(props.challengeQuestion);
  const answers = asStringArray(props.challengeAnswer);
  const challengeQuestions = questions.length > 0
    ? questions.map((q, i) => ({
        question: q,
        modelAnswer: answers[i] || '',
      }))
    : undefined;

  const widget: WidgetConfig = {
    id: '',
    type: 'socratic-chat',
    props: {
      mode,
      topic: asString(props.topic) || undefined,
      difficulty,
      timeLimit: props.timeLimit ? clampNumber(props.timeLimit, 1, 120, 5) : undefined,
      maxQuestions: props.maxQuestions ? clampNumber(props.maxQuestions, 1, 10, 5) : 5,
      challengeQuestions,
    },
  };

  const validation = WidgetConfigSchema.safeParse(widget);
  return validation.success ? validation.data : null;
}

function normalizeWidget(type: string, body: string, props: Record<string, string | string[]>): WidgetConfig | null {
  // Empty body = no props at all = clearly a mistake, skip it
  if (Object.keys(props).length === 0 && !body.trim().startsWith('{')) return null;

  const normalizedType = type.toLowerCase()
    .replace('trade_off', 'trade-off')
    .replace('context_diagram', 'context-diagram')
    .replace('socratic_chat', 'socratic-chat')
    .replace('html_preview', 'html-preview');

  switch (normalizedType) {
    case 'sandbox':
      return normalizeSandbox(props);
    case 'mutator':
      return normalizeMutator(props);
    case 'trade-off':
      return normalizeTradeOff(props);
    case 'context-diagram':
      return normalizeContextDiagram(body, props);
    case 'socratic-chat':
      return normalizeSocraticChat(props);
    case 'html-preview':
      return normalizeHtmlPreview(props);
    default:
      return null;
  }
}

/**
 * Parse a focused-mode lesson response (markdown with :::widget markers)
 * into structured content with extracted widgets.
 *
 * @param raw - The raw markdown output from the LLM
 * @param lessonId - Lesson ID used to prefix widget IDs (e.g., "lesson-1")
 * @returns Parsed markdown (with widget markers replaced by <widget> tags) and widget array
 */
export function parseFocusedLesson(
  raw: string,
  lessonId: string
): { markdown: string; widgets: WidgetConfig[] } {
  const widgets: WidgetConfig[] = [];
  let widgetCounter = 0;

  // Strip any markdown code fences the model might wrap around its output
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^```(?:markdown|md)?\s*\n?/i, '');
  cleaned = cleaned.replace(/\n?\s*```\s*$/i, '');

  const markdown = cleaned.replace(WIDGET_BLOCK_RE, (_match, type: string, body: string) => {
    widgetCounter++;
    const props = parseWidgetBody(body);
    const widget = normalizeWidget(type, body, props);

    if (!widget) {
      // Invalid widget — remove the marker entirely, leave surrounding text
      return '';
    }

    widget.id = `${lessonId}-widget-${widgetCounter}`;
    widgets.push(widget);

    return `\n<widget id="${widget.id}" />\n`;
  });

  return {
    markdown: markdown.trim(),
    widgets,
  };
}
