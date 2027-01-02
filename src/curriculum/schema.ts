/**
 * Core Data Models for the Software Engineer Academy Curriculum DAG
 *
 * The curriculum is modeled as a Directed Acyclic Graph (DAG).
 * Lessons are nodes; prerequisites define directed edges pointing
 * to prerequisite lessons that must be completed first.
 *
 * Content is structured as module-level data bundles — each Module
 * contains all its Lessons so the sidebar can render the full
 * curriculum tree without per-lesson file fetches.
 */

import type { WidgetProps } from '@/engine/registry';
import { GeneratedLessonSchema, type WidgetConfigInput } from '@/engine/generatorSchema';
import type { z } from 'zod';

// ─── Widget System ──────────────────────────────────────────────────────────

/**
 * Authored props for one widget type, taken from the Zod union — the single
 * source of truth (src/engine/generatorSchema.ts). The interfaces below add only
 * what is *not* authored (callbacks and UI-only options); repeating schema fields
 * here is what previously let the two definitions drift apart.
 */
type SchemaProps<T extends WidgetConfigInput['type']> = Extract<
  WidgetConfigInput,
  { type: T }
>['props'];

/**
 * Props for a mutator widget — the code fixer challenge widget.
 *
 * Presents a broken code snippet in a Monaco editor alongside hidden
 * deterministic tests. The user must identify and fix the bug(s) to
 * make all tests pass.
 *
 * Test cases use the format: `functionCall(arg1, arg2) => expected`
 *
 * @example
 * ```ts
 * {
 *   language: 'javascript',
 *   brokenCode: 'function add(a, b) {\n  return a - b;\n}',
 *   testCases: ['add(2, 3) => 5', 'add(-1, 1) => 0'],
 *   hint: 'Look at the operator — is subtraction correct for addition?',
 * }
 * ```
 */
export interface MutatorProps extends WidgetProps, SchemaProps<'mutator'> {
  /** Required by the editor UI even though the schema defaults it to [] */
  testCases: string[];
  /** Maximum number of hints available to the user (default: 1) — not authored */
  maxHints?: number;
  /** Callback invoked when the user clicks "Proceed to Next Lesson" after success */
  onNextLesson?: () => void;
  /** Injected by MarkdownRenderer (not authored): scopes widget-activity signals. */
  lessonId?: string;
  widgetId?: string;
}

/**
 * Props for a context-diagram widget — AI-generated interactive diagrams.
 *
 * Renders a read-only, interactive diagram using React Flow. Users can
 * click nodes to see details but cannot drag or modify the structure.
 * Replaces the old NodeGraph widget.
 *
 * @example
 * ```ts
 * {
 *   diagram: {
 *     type: 'flow',
 *     title: 'Request Processing',
 *     nodes: [
 *       { id: 'start', label: 'Start', type: 'input' },
 *       { id: 'process', label: 'Process', type: 'process' },
 *       { id: 'end', label: 'End', type: 'output' },
 *     ],
 *     edges: [
 *       { from: 'start', to: 'process' },
 *       { from: 'process', to: 'end' },
 *     ],
 *   },
 * }
 * ```
 */
export type ContextDiagramProps = WidgetProps & SchemaProps<'context-diagram'>;

/**
 * Props for a sandbox widget — the universal Input → Process → Output primitive.
 *
 * The sandbox provides a split-screen UI where the user types in the input pane
 * and sees the transformed result in the output pane in real-time.
 *
 * The optional `processFunction` is a string of JavaScript that must define a
 * function `process(input)` returning the output value. If omitted, the sandbox
 * runs in "echo" mode (output mirrors input verbatim).
 *
 * @example
 * ```ts
 * {
 *   inputType: 'text',
 *   outputType: 'html',
 *   initialState: 'Hello, World!',
 *   processFunction: `
 *     function process(input) {
 *       return '<h1>' + input + '</h1>';
 *     }
 *   `,
 * }
 * ```
 */
export type SandboxProps = WidgetProps &
  SchemaProps<'sandbox'> & {
    /** Injected by MarkdownRenderer (not authored): scopes widget-activity signals. */
    lessonId?: string;
  };

/**
 * A single option within a TradeOff decision matrix.
 *
 * Each option represents a technology, approach, or solution that the
 * user can evaluate against the others.
 */
export type TradeOffOption = SchemaProps<'trade-off'>['options'][number];

/**
 * Props for a trade-off widget — the decision matrix that teaches
 * engineering trade-offs.
 *
 * Presents a real-world scenario and a set of clickable option cards.
 * Upon selection the widget reveals pros/cons, a metrics comparison
 * table, scenario-based consequence cards, "what if" stress scenarios,
 * and an optional AI-graded written justification.
 *
 * @example
 * ```ts
 * {
 *   scenario: 'You need a database for 100k writes/sec. Choose wisely.',
 *   options: [
 *     { id: 'pg', name: 'PostgreSQL', description: '...', pros: [...], cons: [...], metrics: {...} },
 *     { id: 'cass', name: 'Cassandra', description: '...', pros: [...], cons: [...], metrics: {...} },
 *   ],
 *   explanation: 'For write-heavy workloads, Cassandra is typically the best choice.',
 * }
 * ```
 */
export interface TradeOffProps extends WidgetProps, SchemaProps<'trade-off'> {
  /**
   * When true, the user must write a justification of at least 2 sentences
   * before the consequences are revealed. The justification is sent to the
   * AI for feedback when a provider is connected (offline fallback otherwise).
   * Default: false.
   */
  requireJustification?: boolean;
  /** Injected by MarkdownRenderer (not authored): scopes widget-activity signals. */
  lessonId?: string;
  widgetId?: string;
}

/**
 * A single challenge question for challenge mode.
 */
export type ChallengeQuestionConfig = NonNullable<
  SchemaProps<'socratic-chat'>['challengeQuestions']
>[number];

/**
 * Props for a socratic-chat widget — AI-powered chat with three modes.
 *
 * - tutor (default): General Socratic help during lessons
 * - interview: Mock technical interviews with scored feedback
 * - challenge: Quick knowledge checks with immediate pass/fail feedback
 *
 * @example
 * ```ts
 * {
 *   mode: 'interview',
 *   topic: 'JavaScript Fundamentals',
 *   difficulty: 'mid',
 *   timeLimit: 30,
 *   maxQuestions: 5,
 * }
 * ```
 */
export type SocraticChatProps = WidgetProps & SchemaProps<'socratic-chat'>;

/**
 * Props for an html-preview widget — a bounded live HTML/CSS/JS preview.
 *
 * The markup renders inside a sandboxed iframe (opaque origin, network-blocking
 * CSP), never in this page. See engine/previewDoc.ts for the threat model.
 *
 * @example
 * ```ts
 * {
 *   title: 'Landmarks and headings',
 *   brief: 'Change the div soup into landmarks and watch the outline change.',
 *   html: '<div class="page">...</div>',
 *   css: '.page { display: grid; }',
 *   height: 320,
 * }
 * ```
 */
export type HtmlPreviewProps = WidgetProps & SchemaProps<'html-preview'>;

// ─── Widget Discriminated Union ─────────────────────────────────────────────

/**
 * Discriminated union of all widget configurations, derived from
 * `WidgetConfigSchema` — do not re-declare it here.
 *
 * This is the *authored* (pre-parse) shape. `WidgetConfig` from
 * `@/engine/generatorSchema` is the parsed output shape, where defaulted fields are
 * guaranteed present; parsed values remain assignable here, not the reverse.
 *
 * Use `widget.type` to narrow at runtime.
 */
export type WidgetConfig = WidgetConfigInput;

export type SandboxWidget = Extract<WidgetConfigInput, { type: 'sandbox' }>;
export type MutatorWidget = Extract<WidgetConfigInput, { type: 'mutator' }>;
export type ContextDiagramWidget = Extract<
  WidgetConfigInput,
  { type: 'context-diagram' }
>;
export type TradeOffWidget = Extract<WidgetConfigInput, { type: 'trade-off' }>;
export type SocraticChatWidget = Extract<
  WidgetConfigInput,
  { type: 'socratic-chat' }
>;
export type HtmlPreviewWidget = Extract<WidgetConfigInput, { type: 'html-preview' }>;

// ─── Lesson ─────────────────────────────────────────────────────────────────

/**
 * Lesson difficulty level.
 */
export type Difficulty = 'beginner' | 'intermediate' | 'advanced';

/**
 * A Lesson is a single node in the curriculum DAG.
 *
 * Derived from `GeneratedLessonSchema` rather than declared again here: the
 * authored curriculum and generated lessons are the same shape, and as two
 * hand-written definitions they had already drifted (authored lessons carried an
 * optional `description` that the generated schema lacked, which is why
 * CustomCourse needed a cast to hand a generated lesson to the lesson reader).
 *
 * `z.input` is the *authored* view — schema defaults such as `metadata.version`
 * and `content.widgets` stay optional, so existing content modules keep compiling.
 */
export type Lesson = Omit<z.input<typeof GeneratedLessonSchema>, 'prerequisites' | 'content'> & {
  /**
   * Required here even though the schema supplies a default: authored content
   * must state its position in the DAG explicitly, and making this optional turns
   * every consumer (progress, sidebar, prerequisite chips) into a null check.
   */
  prerequisites: string[];
  /** Same reasoning for widgets, kept as this module's alias so one name is used. */
  content: { markdown: string; widgets: WidgetConfig[] };
};

// ─── Module ─────────────────────────────────────────────────────────────────

/**
 * A Module is a bundle of related lessons.
 * The sidebar loads modules as data bundles — all lessons within a module
 * are available together without individual file fetches.
 */
export interface Module {
  /** Unique identifier for the module */
  id: string;
  /** Display title of the module */
  title: string;
  /** Description of what this module covers */
  description: string;
  /** All lessons in this module (the data bundle) */
  lessons: Lesson[];
}

// ─── Track ──────────────────────────────────────────────────────────────────

/**
 * A Track is a complete learning path consisting of ordered modules.
 */
export interface Track {
  /** Unique identifier for the track */
  id: string;
  /** Display title of the track */
  title: string;
  /** Overview description of the track */
  description: string;
  /** Ordered modules within this track */
  modules: Module[];
}

// ─── DAG Validation ─────────────────────────────────────────────────────────

/**
 * Validates that a curriculum graph is a valid DAG:
 * - All prerequisite references point to existing lesson IDs
 * - No circular dependencies exist
 */
export function validateDAG(tracks: Track[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Collect all lesson IDs across all tracks
  const allLessonIds = new Set<string>();
  for (const track of tracks) {
    for (const mod of track.modules) {
      for (const lesson of mod.lessons) {
        allLessonIds.add(lesson.id);
      }
    }
  }

  // Check that all prerequisites reference existing lessons
  for (const track of tracks) {
    for (const mod of track.modules) {
      for (const lesson of mod.lessons) {
        for (const prereq of lesson.prerequisites) {
          if (!allLessonIds.has(prereq)) {
            errors.push(
              `Lesson "${lesson.id}" references non-existent prerequisite "${prereq}"`
            );
          }
        }
      }
    }
  }

  // Check for circular dependencies using DFS
  const adjacencyList = new Map<string, string[]>();
  for (const track of tracks) {
    for (const mod of track.modules) {
      for (const lesson of mod.lessons) {
        adjacencyList.set(lesson.id, lesson.prerequisites);
      }
    }
  }

  const visited = new Set<string>();
  const inStack = new Set<string>();

  function hasCycle(nodeId: string): boolean {
    if (inStack.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;

    visited.add(nodeId);
    inStack.add(nodeId);

    const deps = adjacencyList.get(nodeId) || [];
    for (const dep of deps) {
      if (hasCycle(dep)) return true;
    }

    inStack.delete(nodeId);
    return false;
  }

  for (const nodeId of allLessonIds) {
    if (hasCycle(nodeId)) {
      errors.push(`Circular dependency detected involving lesson "${nodeId}"`);
      break;
    }
  }

  return { valid: errors.length === 0, errors };
}
