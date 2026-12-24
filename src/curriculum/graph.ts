import type { Lesson, Module, Track } from './schema';
import { module01Lessons } from '@/content/ai-engineer/module-01-foundations';
import { loadJsonTracks } from './jsonTracks';

// ─── Lessons ────────────────────────────────────────────────────────────────

const lesson1: Lesson = {
  id: 'lesson-1',
  title: 'Introduction to Programming',
  description: 'Learn what programming is and why it matters.',
  prerequisites: [],
  metadata: {
    difficulty: 'beginner',
    estimatedMinutes: 30,
    tags: ['fundamentals', 'intro', 'getting-started'],
    version: '1.0.0',
  },
  content: {
    markdown: `# Introduction to Programming

Programming is the process of creating instructions that tell a computer what to do.
These instructions are written in a **programming language**, which serves as a bridge
between human thought and machine execution.

## Why Learn Programming?

Programming is one of the most valuable skills in the modern world. Whether you want to
build websites, develop mobile apps, analyze data, or automate tasks, programming gives
you the power to create and innovate.

## How Programs Work

At its core, every program follows three basic steps:

1. **Input** — receive data from the user or another source
2. **Process** — manipulate the data according to your instructions
3. **Output** — display or store the results

This simple model underpins everything from simple scripts to complex distributed systems.

## Try It Yourself: Input → Process → Output

Here's a live sandbox. Type anything in the left pane and watch the right pane
update in real-time. The \`process\` function transforms your input into HTML.

{{widget:sandbox-echo}}

Now try a code-style sandbox — type JavaScript and see it evaluated as text output:

{{widget:sandbox-code}}
`,
    widgets: [
      {
        id: 'sandbox-echo',
        type: 'sandbox',
        props: {
          inputType: 'text',
          outputType: 'html',
          initialState: 'Hello, Engineer!',
          label: 'Live Preview: Text → HTML',
          placeholder: 'Type something and watch it become HTML...',
          processFunction: `function process(input) {
  // Reverse the input, uppercase it, and wrap in styled HTML
  const reversed = input.split('').reverse().join('');
  return \`
    <div style="font-family: system-ui, sans-serif;">
      <h2 style="color: #0066cc; margin: 0 0 8px;">Your input:</h2>
      <p style="font-size: 18px; background: #f0f4ff; padding: 12px; border-radius: 6px; margin: 0 0 12px;">\${input}</p>
      <h2 style="color: #0066cc; margin: 0 0 8px;">Reversed:</h2>
      <p style="font-size: 18px; background: #fff0f4; padding: 12px; border-radius: 6px; margin: 0 0 12px;">\${reversed}</p>
      <p style="color: #666; font-size: 13px;">Character count: <strong>\${input.length}</strong> | Word count: <strong>\${input.trim().split(/\\s+/).filter(Boolean).length}</strong></p>
    </div>
  \`;
}`,
        },
      },
      {
        id: 'sandbox-code',
        type: 'sandbox',
        props: {
          inputType: 'code',
          outputType: 'text',
          initialState: 'const x = 10;\nconst y = 20;\nreturn x + y;',
          label: 'JavaScript Evaluator',
          placeholder: 'Write JavaScript code that returns a value...',
          processFunction: `function process(input) {
  // Safely evaluate the code and return the result
  try {
    const fn = new Function(input);
    const result = fn();
    return 'Result: ' + (result === undefined ? '(no return value — add "return" to your code)' : JSON.stringify(result, null, 2));
  } catch (err) {
    return 'Error: ' + err.message;
  }
}`,
        },
      },
    ],
  },
};

const lesson2: Lesson = {
  id: 'lesson-2',
  title: 'Variables and Data Types',
  description: 'Understand how to store and manipulate data.',
  prerequisites: ['lesson-1'],
  metadata: {
    difficulty: 'beginner',
    estimatedMinutes: 45,
    tags: ['variables', 'data-types', 'fundamentals'],
    version: '1.0.0',
  },
  content: {
    markdown: `# Variables and Data Types

Variables are containers for storing data values. Think of them as labeled boxes where
you can put different types of information.

## Declaring Variables

In JavaScript, you can declare variables using \`let\`, \`const\`, or the older \`var\` keyword:

\`\`\`javascript
let name = "Alice";     // can be reassigned
const age = 30;         // cannot be reassigned
\`\`\`

## Common Data Types

| Type | Example | Description |
|------|---------|-------------|
| String | \`"hello"\` | Text values |
| Number | \`42\`, \`3.14\` | Numeric values |
| Boolean | \`true\`, \`false\` | Logical values |
| Null | \`null\` | Intentional absence of value |
| Undefined | \`undefined\` | Uninitialized variable |

## Type Coercion

JavaScript is dynamically typed, which means variables can hold different types at
different times. This can lead to surprising behavior:

\`\`\`javascript
"5" + 3   // "53" (string concatenation)
"5" - 3   // 2   (numeric subtraction)
\`\`\`

## Experiment: Type Coercion Sandbox

Play with type coercion live. Change the input and watch JavaScript's
surprising behavior in real-time:

{{widget:sandbox-coercion}}

## Challenge: Fix the Calculator

Can you spot the bug in this function? The developer meant to create a
\`multiply\` function, but something is wrong with the operator...

{{widget:mutator-calculator}}
`,
    widgets: [
      {
        id: 'sandbox-coercion',
        type: 'sandbox',
        props: {
          inputType: 'code',
          outputType: 'text',
          initialState: '"5" + 3',
          label: 'Type Coercion Lab',
          placeholder: 'Try: "5" - 3  or  true + 1  or  [] + {}',
          processFunction: `function process(input) {
  try {
    const fn = new Function('return (' + input + ')');
    const result = fn();
    return 'Expression:  ' + input +
           '\\nResult:      ' + String(result) +
           '\\nType:        ' + typeof result +
           '\\nJSON:        ' + JSON.stringify(result);
  } catch (err) {
    return 'Error: ' + err.message;
  }
}`,
        },
      },
      {
        id: 'mutator-calculator',
        type: 'mutator',
        props: {
          language: 'javascript',
          title: 'Fix the Multiply Function',
          brokenCode: 'function multiply(a, b) {\n  return a + b;\n}',
          testCases: [
            'multiply(2, 3) => 6',
            'multiply(0, 5) => 0',
            'multiply(-1, 4) => -4',
            'multiply(10, 10) => 100',
          ],
          hint: 'Look at the operator inside the function. Is `+` the right operator for multiplication?',
        },
      },
    ],
  },
};

const lesson3: Lesson = {
  id: 'lesson-3',
  title: 'Control Flow',
  description: 'Master conditionals and loops to control program flow.',
  prerequisites: ['lesson-1', 'lesson-2'],
  metadata: {
    difficulty: 'intermediate',
    estimatedMinutes: 60,
    tags: ['conditionals', 'loops', 'control-flow', 'logic'],
    version: '1.0.0',
  },
  content: {
    markdown: `# Control Flow

Control flow determines the order in which your code executes. Without it, programs
would just run every line from top to bottom. With control flow, you can make decisions,
repeat actions, and handle different scenarios.

## Conditionals

The \`if...else\` statement lets your program choose different paths:

\`\`\`javascript
if (temperature > 30) {
  console.log("It's hot outside!");
} else if (temperature > 15) {
  console.log("Nice weather.");
} else {
  console.log("It's cold!");
}
\`\`\`

## Loops

Loops let you repeat code until a condition is met:

\`\`\`javascript
// for loop — when you know how many iterations
for (let i = 0; i < 5; i++) {
  console.log(i);
}

// while loop — when you don't know in advance
let count = 0;
while (count < 3) {
  console.log(count);
  count++;
}
\`\`\`

## Common Pitfalls

Always make sure your loop condition will eventually become false, or you'll create an
**infinite loop** that crashes your program!

## Challenge: Fix the Even Checker

This function should return \`true\` for even numbers and \`false\` for odd numbers.
But the logic is backwards — can you debug it?

{{widget:mutator-even}}

## Reading a Data Flow Diagram

Control flow isn't just for code — it's the foundation of **data pipelines** too.

The diagram below is a read-only view of a pipeline. Positions are computed
automatically from the connections, so you can focus on the flow itself:

- **Pan and zoom** the canvas to inspect a crowded graph
- **Click a node** to read what that step actually does
- On a narrow screen the same content becomes a **vertical card list**, with each step's
  details and its outgoing connections shown inline
- Use **Explain This Diagram** to ask the AI tutor to walk through the flow with you

A well-formed pipeline has one entry point, one exit, no cycles, and every step reachable
from the entry. Notice how the diagram encodes that: look for any node that nothing points
to, and any edge that would loop back.

{{widget:pipeline-demo}}

## Engineering Decisions: Choosing a Cache Strategy

Every engineering decision involves **trade-offs**. Let's practice with a real-world
scenario: you need to cache API responses to improve performance. Which caching
solution do you choose?

{{widget:tradeoff-cache}}
`,
    widgets: [
      {
        id: 'mutator-even',
        type: 'mutator',
        props: {
          language: 'javascript',
          title: 'Fix the Even Number Checker',
          brokenCode: 'function isEven(n) {\n  if (n % 2 === 0) {\n    return false;\n  } else {\n    return true;\n  }\n}',
          testCases: [
            'isEven(2) => true',
            'isEven(3) => false',
            'isEven(0) => true',
            'isEven(7) => false',
            'isEven(100) => true',
          ],
          hint: 'If `n % 2 === 0` is true, that means the number IS divisible by 2 — which makes it even, not odd!',
        },
      },
      {
        id: 'pipeline-demo',
        type: 'context-diagram',
        props: {
          diagram: {
            type: 'flow',
            title: '🧩 Data Processing Pipeline',
            nodes: [
              { id: 'source', label: 'Data Source', type: 'input', description: 'Raw input stream' },
              { id: 'filter', label: 'Filter', type: 'process', description: 'Remove invalid entries' },
              { id: 'validator', label: 'Valid?', type: 'decision', description: 'Schema check' },
              { id: 'transform', label: 'Transform', type: 'process', description: 'Normalize & enrich' },
              { id: 'error', label: 'Error Log', type: 'process', description: 'Failed records' },
              { id: 'output', label: 'Database', type: 'output', description: 'Persist results' },
            ],
            edges: [
              { from: 'source', to: 'filter' },
              { from: 'filter', to: 'validator' },
              { from: 'validator', to: 'transform', label: 'Yes' },
              { from: 'validator', to: 'error', label: 'No' },
              { from: 'transform', to: 'output' },
            ],
          },
        },
      },
      {
        id: 'tradeoff-cache',
        type: 'trade-off',
        props: {
          scenario: 'You need to cache API responses to improve performance. Which caching solution do you choose?',
          options: [
            {
              id: 'redis',
              name: 'Redis',
              description: 'In-memory data store with rich data structures',
              pros: [
                'Extremely fast (sub-millisecond latency)',
                'Supports complex data types (lists, sets, hashes)',
                'Built-in persistence and replication',
                'Large ecosystem and community',
              ],
              cons: [
                'Memory-bound (expensive at scale)',
                'Single-threaded (limits throughput)',
                'Requires separate infrastructure',
              ],
              metrics: { cost: 6, performance: 9, complexity: 5, scalability: 7 },
            },
            {
              id: 'memcached',
              name: 'Memcached',
              description: 'Simple distributed memory caching system',
              pros: [
                'Multi-threaded (higher throughput)',
                'Simple and battle-tested',
                'Easy horizontal scaling',
              ],
              cons: [
                'Only supports simple key-value strings',
                'No persistence (data lost on restart)',
                'Limited to 250 bytes per key',
              ],
              metrics: { cost: 5, performance: 8, complexity: 3, scalability: 8 },
            },
            {
              id: 'in-memory',
              name: 'In-Memory (Node Map)',
              description: 'Application-level caching with Map or LRU cache',
              pros: [
                'Zero infrastructure overhead',
                'Fastest possible access (no network)',
                'Full control over eviction policy',
              ],
              cons: [
                'Not shared across instances',
                'Lost on restart',
                'Memory pressure on app server',
                'Cache stampedes on cold start',
              ],
              metrics: { cost: 1, performance: 10, complexity: 2, scalability: 2 },
            },
          ],
          explanation:
            'For most production systems, Redis is the best default choice due to its flexibility and features. Memcached shines when you need maximum throughput for simple key-value lookups. In-memory caching is great for single-instance apps or as a first-level cache in a multi-tier strategy.',
        },
      },
    ],
  },
};

// ─── Module ─────────────────────────────────────────────────────────────────

const fundamentalsModule: Module = {
  id: 'module-fundamentals',
  title: 'Programming Fundamentals',
  description: 'Core concepts every engineer needs to master.',
  lessons: [lesson1, lesson2, lesson3],
};

// ─── AI Engineer Module ─────────────────────────────────────────────────────

const aiFoundationsModule: Module = {
  id: 'module-ai-foundations',
  title: 'Module 1: Foundations',
  description:
    'Core concepts every AI engineer needs — from tokens and context windows to networking fundamentals.',
  lessons: module01Lessons,
};

// ─── Track ──────────────────────────────────────────────────────────────────

export const tracks: Track[] = [
  {
    id: 'track-software-engineering',
    title: 'Software Engineering',
    description:
      'A comprehensive learning path from programming basics to full-stack mastery.',
    modules: [fundamentalsModule],
  },
  {
    id: 'ai-engineer',
    title: 'AI Engineer Roadmap',
    description:
      'Master the skills needed to build, deploy, and scale AI-powered applications.',
    modules: [aiFoundationsModule],
  },
  // JSON-authored tracks: every live `kind: "track-module"` bundle under
  // src/content/** (drafts excluded). New JSON modules need no edit here —
  // see src/curriculum/jsonTracks.ts for the bundle contract.
  ...loadJsonTracks(),
];
