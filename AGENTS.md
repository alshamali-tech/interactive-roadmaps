# AGENTS.md — working contract for AI agents in this repository

Read this before changing code **or authoring content**. Every claim below was verified
against the tree; if you find one that is no longer true, fix this file in the same commit.
This file is the single source of truth for how courses are built here. (The old
`docs/MCP_INSTRUCTIONS.md` was folded into this file when the MCP tooling was removed.)

## What this project is

**Interactive Roadmaps** — a zero-backend React 19 + Vite + TypeScript SPA that turns
articles/roadmaps into interactive engineering courses. No server, no database, no accounts:
settings and learner progress live in `localStorage`, generated courses in IndexedDB
(Dexie), and AI calls go straight from the browser to OpenAI / Groq / Ollama.

Design philosophy worth preserving: **no custom CLI scripts, no build complexity, works
offline, phone-first.** Propose a Vitest-powered solution before proposing a new script.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` (port 5173) |
| Full test suite | `npx vitest run` |
| Single file | `npx vitest run src/engine/contentValidation.test.ts` |
| Typecheck | `npx tsc -b` (must be clean; **run it — Vitest strips types without checking**) |
| Build | `npm run build` (`tsc -b && vite build`) |
| Lint | `npx eslint <paths>` — see baseline warning below |
| Validate authored content | `npx vitest run src/engine/contentValidation.test.ts` |

`vitest --reporter=basic` no longer exists in Vitest 5; it fails at startup. Use the default.
There is **no MCP server** anymore (`mcp-server/`, `mcpBridge`, `McpDraftsPanel` were removed
to `_removed/mcp/`). Content is authored directly as JSON and validated by the test suite.

## Layout that matters

```
src/engine/     aiService, courseGenerator, stagePipeline (S1), stagePrompts (S2),
                stageContext (S3), stageValidators (S4), stageAssembler (S5),
                modelCapability (S6), generationHistory + generationSession + retry (S8),
                lessonParser, extractor, prompts, diagramPrompts, diagramGenerator,
                generatorSchema (all Zod schemas), registry, contextManager (chat
                trimming, NOT the stage tracker), chatHistory, chatPersona,
                challengePrompts, localCourses (Dexie), backup, analytics,
                webllm, settings, progress, studySession + studyStore,
                contentValidation.test.ts, liveAbCheck.test.ts (env-gated)
src/components/universal/   the 5 widgets (Sandbox, Mutator, TradeOff, ContextDiagram, SocraticChat)
src/components/core/        SettingsModal, MarkdownRenderer, FloatingAITutor,
                            GenerationProgress + progressStages, ErrorBoundary,
                            DataBackupPanel, LearningStatsPanel, StudySessionBar,
                            settingsGate.ts (openSettings())
src/components/layout/      Header, Sidebar, Layout, themeStore, sidebarStore,
                            navItems.ts (the one section list)
src/pages/                  Home, Lesson, CourseGenerator, MyCourses, CustomCourse, Study (/study)
src/lib/        utils (cn), diagramLayout + tokenCounter + tradeOffScenarios (widget internals),
                wordStats (the one countWords/stripMarkdown)
src/content/    authored curriculum: backend/*.json (live), _drafts/ (inert plans + briefs)
src/curriculum/ graph.ts (tracks/modules/lessons), jsonTracks.ts (JSON loader),
                schema.ts — types DERIVED from generatorSchema's Zod via z.infer/z.input
docs/           ARCHITECTURE.md, EVALUATION.md, OLLAMA_SETUP.md, COURSE_GENERATION_PLAN.md
```

---

# COURSE AUTHORING PLAYBOOK

This is the reusable method for building any track (backend, system-design,
software-architecture, …). Follow it exactly; it encodes ~50 modules of hard-won lessons.

## 1. The content model

- A **track** is a DAG of **modules**; a module is an ordered list of **lessons**.
- Live content ships as **pure-data JSON bundles**, one file = one module:
  `src/content/<track-id>/<module-id>.json`. The loader (`src/curriculum/jsonTracks.ts`)
  auto-merges every `kind: "track-module"` file under `src/content/**` **except `_drafts/`**.
  **No `graph.ts` edit is needed** to add a module or a whole new track.
- Bundle envelope (the loader + `contentValidation.test.ts` enforce all of it):

```json
{
  "kind": "track-module",
  "track":  { "id": "backend", "title": "Backend Engineering", "description": "…" },
  "module": { "id": "m10-http-apis", "title": "HTTP & APIs", "description": "…", "order": 10 },
  "lessons": [ {
    "id": "be-client-server", "title": "…", "description": "…",
    "prerequisites": ["be-frontend-basics"],
    "metadata": { "difficulty": "beginner", "estimatedMinutes": 30, "tags": ["http"], "version": "1.0.0" },
    "content": { "markdown": "…one JSON string…", "widgets": [ … ] }
  } ]
}
```

Loader rules that fail fast:
- `kind` must be exactly `"track-module"`. A lessons-bearing live file without it is flagged.
- Track `id`/module `id` are kebab-case; `module.order` is an explicit integer ≥ 0.
- **All files of a track must declare identical `track.title` and `track.description`** —
  copy them verbatim from an existing file of that track. A mismatch rejects the whole track.
- Lesson ids are **globally unique** across all tracks; module ids unique; duplicate = error.
- Every lesson states `prerequisites` and `content.widgets` **explicitly** (no schema defaults).
- Tracks sort by id; modules by `(order, id)`. New tracks appear in the UI automatically
  (Home lists tracks from the merged graph; `navItems.ts` is sections, not tracks).

## 2. Depth contract (floors, NOT ceilings)

| Difficulty | Minimum markdown words | Widgets |
|---|---|---|
| beginner | ≥ 1200 | 2–4 |
| intermediate | ≥ 1600 | 2–4 |
| advanced | ≥ 2000 | 2–4 |

No upper word limit. Write as long as the topic genuinely needs. **Padding to hit a floor is
forbidden** — if a topic needs fewer words it is two lessons merged or one lesson split.
`metadata.estimatedMinutes` is schema-capped at 1–60; the true effort of a multi-hour project
lives in its written brief, not this field. Word counts are measured with the app's own
`src/lib/wordStats.ts` (`countWords`/`stripMarkdown`) — code blocks count; do not hand-wave.

**Every lesson MUST also carry (the rubric):**
1. A concrete **worked example** with real numbers or real code the learner follows line by line.
2. ≥ 1 **failure mode** told as *symptom → diagnosis → fix* (building for failure is the point).
3. A **retrieval prompt** — a "Check yourself" question answered before reading on (testing effect).
4. **Honest scope** — what the lesson does *not* cover and where that lives.
5. Structure **WHAT → WHY → HOW**; zero unexplained jargon for beginner lessons; Key takeaways.

## 3. Prerequisite honesty (hard rule)

Never write "you already know X", "as we covered", "the X you learned" unless X is taught in a
**listed prerequisite or earlier in the same module**. Check the DAG closure, not your memory.
If a lesson needs a concept taught elsewhere that is *not* an ancestor, either teach the minimum
**inline (self-contained)** or use an explicit **forward/sibling pointer** ("you will meet X in
module Y; here is the minimum"). A capstone placed before its theory module must be self-contained.
Run a false-prior-knowledge scan on every lesson before promoting.

## 4. The five widgets (JSON shapes + when to use)

Widget `type` keys are **hyphenated**: `sandbox`, `mutator`, `trade-off`, `context-diagram`,
`socratic-chat`. Underscore forms match no schema and render as dead text. Each widget is
`{ "id": "<lessonId>-widget-N", "type": …, "props": { … } }`, and the markdown must place it with
`{{widget:<lessonId>-widget-N}}`. **Marker parity is checked both directions** by
`contentValidation.test.ts` (set-based; HTML-commented markers are ignored).

| Concept needs | Widget | Why |
|---|---|---|
| Experiment / arithmetic / transform | `sandbox` | hands-on cause-and-effect; the math becomes interactive |
| Find-the-bug / debugging | `mutator` | active repair; broken-but-fixable code with hidden tests |
| A decision between approaches | `trade-off` | judgment; metrics + justification |
| A flow / architecture / relationship | `context-diagram` | visual; React Flow, auto-layout |
| Guided help / mock interview / rapid quiz | `socratic-chat` | tutor / interview / challenge — interview & challenge also run offline (self-check) |

Default to **2 widgets**; add a 3rd/4th only when each teaches something the others do not.
Never add a widget just to hit a number.

**sandbox** `props`: `inputType` (`text`|`code`), `outputType` (`text`|`html`|`json`),
`initialState` (string), optional `processFunction` (JS string defining `function process(input){…}`
or an expression using `input`), `label`, `placeholder`, `tokenLimit`, `widgetId` (localStorage key).
Runs via `new Function('input', …)` in strict mode in the page origin — authored content only.

**mutator** `props`: `language` (`python`|`javascript`|`typescript`|`sql`), `brokenCode`, `hint`,
`testCases` (array of `"call(args) => expected"`), optional `title`. Semantics (from `Mutator.tsx`):
`parseTestCase` splits on the **last** `=>`; `expected` is parsed as a **JS literal** (quoted strings,
numbers, booleans, null, objects/arrays via `new Function`); comparison is **deep equality**; the
learner's code runs as `"use strict"; <code>; return (<call>);`. Hint unlocks after **2 failed runs**,
`maxHints` default 1. Mobile uses a textarea (not Monaco). **Broken code must fail ≥ 1 test; the
intended fix must pass all.** Hints guide conceptually, never give the answer.

**trade-off** `props`: `scenario`, `options` (2–4, each `{id, name, description, pros[], cons[],
metrics{cost, performance, complexity, scalability}}`, metrics 1–10; `scalability` defaults to 5),
optional `explanation`, `requireJustification` (forces a written reason before consequences).

**context-diagram** `props`: `{ diagram: { type, title, nodes[], edges[] } }`.
`type` ∈ flow|relationship|architecture|sequence. Constraints (`DiagramSchema.superRefine`):
**2–8 nodes**, **1–10 edges**, unique kebab ids, `label` ≤ 20 chars, `description` ≤ 200,
`title` ≤ 50, edge `label` ≤ 15. Node `type` ∈ input/process/decision/output/storage/service.
**flow** must be acyclic and have ≥ 1 input + ≥ 1 output. **decision** nodes need ≥ 2 outgoing edges.
No orphan nodes; one connected graph. Optional `color` (hex) / `icon` (Lucide name) are honoured;
a malformed format invalidates the whole diagram. Keep decision labels ≤ 12 chars (128px diamond).
**Design to exactly ≤ 8 nodes / ≤ 10 edges before writing** — read the schema, do not trust memory.

**socratic-chat** `props`: `mode` (tutor|interview|challenge, default tutor), `topic` (required for
interview), `difficulty` (junior|mid|senior), `timeLimit` (minutes), `maxQuestions` (≤ 10, interview),
`challengeQuestions` (`[{question, modelAnswer}]`). **No lesson is ever provider-blocked.** Without a
connected model: challenge mode offers *Reveal & Self-check* (the learner writes an answer, the model
answer is revealed, and the learner scores themselves 100/60/20 — the app never invents a grade);
interview mode runs a *self-run* interview from `challengeQuestions` when present (write → reveal →
score 1–5 → report), or an honest five-prompt self-run scaffold when no question bank is authored.
**Authoring implication:** give every interview widget a `challengeQuestions` bank (5–6 questions with
model answers) so its offline form is a real interview, not the generic scaffold. Only the optional
chat tutor and the *adaptive/graded* AI behaviour need a provider — name those as human gates.

## 5. Tolerant text-lab parser (mandatory for key=value sandboxes)

Any sandbox whose `initialState` is `key=value` pairs MUST parse tolerantly: accept **any order**,
separators of space/comma/colon/newline/tab, case-insensitive keys, spaces around `=`; omitted keys
fall back to `initialState` defaults with a "Using defaults for: …" note; garbage yields full defaults,
**never a dead "Format: …" help line that ignores the learner's numbers**. Use a backslash-free
tokenizer (so the JS string has zero backslashes and zero double quotes — see escaping below).
Guard invalid values by name; make every key change the output (a dead input is a bug). The default
output must be byte-identical to a naive parse of the defaults. This rule exists because strict
ordered regexes silently ignored reordered input across six labs before the hygiene pass.

**Input chips:** the Sandbox now derives clickable `key=value` chips from `initialState` (text inputs,
≥ 2 keys, max 12). Clicking a chip selects that key's value in the textarea so typing replaces it.
Authoring implication: keep the full key vocabulary in `initialState` — the chips are only as good as
the defaults you ship.

## 6. Execute-to-verify protocol (do not guess)

The Python sandbox has **no project-filesystem access** and **no JS engine**. Verify by:
1. **Compose in Python**, `json.dumps` the bundle, and **predict the exact byte size**. After writing,
   read the file size from disk; a mismatch means an escaping/character drift — investigate, do not assume.
2. **Positive dry-run controls**: `edit_file` with `dryRun:true` and `oldText` = a fragment you believe
   is on disk → expect an **empty diff**. **Negative control**: a deliberately wrong fragment → expect
   "Could not find exact match". This proves what is on disk without a full decode.
3. **Decode-from-disk** where feasible: read the markdown line back, `json.loads` it, sha256-compare to
   the composed text. Assert ASCII-only, zero unescaped double quotes, zero stray backslashes.
4. **Port widget logic to exact Python** (JS-faithful `Math.round`/`toFixed`, integer arithmetic to avoid
   float traps) and run: sandbox tolerance matrix (reorder/comma/colon/newline forms byte-identical),
   every verdict branch reachable, guards reject by name, every key changes output; mutator broken-fails
   and fix-passes against the real `Mutator.tsx` semantics; diagram passes every ported DiagramSchema rule.
5. Compute **every prose number** in Python and match it to its widget. Never state a number you did not run.

## 7. Escaping conventions (the #1 historical failure)

- **`write_file` writes the `content` parameter verbatim.** Type a literal `\n` (backslash-n) and it
  lands as backslash-n — correct for a JSON string value. Type a real newline and it lands as a newline.
- **`edit_file` JSON-decodes its `edits` parameter once.** To put a backslash-n *inside a JSON string
  value on disk*, the tool argument needs a **doubled** `\\n`. A single `\n` in an `edit_file` argument
  becomes a real newline → an invalid multi-line JSON string. This caused the m21/m31/m23 invalid-JSON
  failures. **Probe the escaping with a tiny scratch file before a large write**, and let the byte-size
  prediction catch any drift (each lost escape backslash shrinks the file by exactly 1 byte per newline).
- Prefer markdown prose that is **ASCII-only, with zero double quotes and zero backslashes** (use single
  quotes in code fences, hyphens not em dashes). Then the only escaping is `\n` for newlines, and the
  double-escape bug class is structurally impossible. Build code fences in Python with `chr(96)*3` if the
  sandbox code-extractor mangles literal triple-backticks.

## 8. Naming, versioning, badges, promotion

- Lesson ids: `<track-prefix>-<slug>` (backend uses `be-`). Module ids: `mNN-<slug>`.
- Bump `metadata.version` on meaningful edits (1.0.0 → 1.1.0 depth, → 1.1.1 widget-only fix). The app
  fingerprints lessons and shows **NEW** / **UPDATED** badges automatically (`contentUpdates.ts`);
  detection works even if you forget the bump, but the bump is the human-facing header signal.
- **Append-only** when extending a live module: never rewrite existing lessons (their hashes are verified).
  Add new lesson objects; the existing bytes stay untouched.
- Promotion flow: author under `_drafts/` → verify (§6) → write/move to `src/content/<track>/` →
  loader auto-merges → record in `PLAN.md` (next § number) and `topics.json` (per-lesson `depthPass`,
  module `status: promoted`, estimates). `_drafts/` is inert; the validator ignores it.
- Keep a running `PLAN.md` (decisions, corrections, hashes, gates) and `topics.json` (machine-readable
  plan: modules, lessons, widget types, roadmap-topic mapping, estimates). They are the source of truth.

## 9. Human gates (never claim these done)

The agent runs Python ports and byte/decode checks. The following are **the user's gates**, always named:
- `npx vitest run` (whole-file `JSON.parse` + full Zod of every lesson + merged-graph DAG check)
- `npx tsc -b` and `npm run build`
- `npm run dev` browser render: widgets behave, Monaco mutators at mobile widths, React Flow diagrams,
  trade-off justification, sandbox tolerance by typing reordered input, sidebar track switcher/filter.
- **Offline widget paths are testable without a provider** (challenge self-check, interview self-run,
  sandbox chips). Only the *AI-graded/adaptive* behaviour of socratic-chat and the chat tutor need a
  connected model — name that as the remaining human gate.
- Project builds, failure-injection drills, load tests, live-key smoke tests are performed by the learner.

## 9b. UX policies (hard rules, user-mandated)

- **Open curriculum — no locks, ever.** `getLessonStatus` returns only `completed`/`available` for an
  existing lesson; prerequisites render as *Recommended first* advice (`getPrereqGap`). A senior
  engineer must be able to open any lesson directly. Do not reintroduce gating.
- **No lesson is blocked by an AI provider.** Every authored widget must be usable offline (see §4
  socratic self-check/self-run). The chat tutor is optional chrome, not lesson content.
- **One track at a time in the sidebar** (`sidebarStore.activeTrackId`), with a lesson filter box,
  per-track progress bar and Expand all / Collapse all. Home caps module lists at 5 with a
  *View all N modules* link to `/track/:id`. Long flat lists are the failure this replaces.
- **Prerequisites stay honest even though nothing locks** (§3): an open curriculum makes the
  self-contained-minimum rule *more* important, because learners will jump in mid-track.

## 10. Track roadmap & reuse

- **backend** — COMPLETE (31 modules / 122 lessons / 255 widgets incl. m06-linux-cloud-awareness and
  the P0/P1/P2 production expansion).
- **system-design** — NEXT. Plan: `src/content/_drafts/system-design/{PLAN.md,topics.json}`.
- **software-architecture** — AFTER system-design. Plan: `src/content/_drafts/software-architecture/`.
- **frontend** — LOW PRIORITY (user's explicit ordering).
- New tracks **reuse** backend lessons by prerequisite reference rather than re-teaching (e.g. system-design
  cites `be-sharding-cap`, `be-caching`, `be-replication`). Cross-track prerequisites are allowed by the
  loader (ids are global) — but verify the referenced id exists and is genuinely an ancestor before claiming
  prior knowledge. Source of topics: roadmap.sh first, then supplement with established canon (DDIA,
  Alex Xu, Kleppmann, Evans, Richards/Ford, Martin, Fowler) and label course-added topics honestly.

---

## Non-obvious invariants (violating these causes silent breakage)

1. **Widget type keys are hyphenated** (see §4). Underscore forms render as dead text; neither `tsc`
   nor the validators catch a wrong marker. `lessonParser` normalizes underscores on *input* only.
2. **`src/engine/contextManager.ts` is not the staged-pipeline context.** It trims chat history for
   `aiService`. The S3 stage tracker is `src/engine/stageContext.ts`. Do not "fix" by overwriting.
3. **There is no `lessonLength` field.** Lesson size is `metadata.estimatedMinutes` (1–60); word budgets
   derive from it at 130 words/minute.
4. **`docs/` is ignored by `docs/*`, with each tracked file re-included by its own `!docs/NAME.md`
   negation.** A new doc is untracked unless you add a matching negation line. (The MCP doc negations
   were removed with the docs.)
5. **Validation entry point is a test, not a script.** `npm run validate:lesson` does not exist; plain
   Node cannot resolve extensionless TS imports or the `@` alias. Use `contentValidation.test.ts`.
6. **Staged generation is opt-in** (`settings.useStagedGeneration`, off by default). Tier-based widget
   gating only applies inside the staged pipeline.
7. **Widget ids are generated by the parser** as `${lessonId}-widget-${n}` for AI markdown; authored JSON
   states them explicitly. A marker with no widget renders as dead text; a widget with no marker is never
   shown. `contentValidation.test.ts` checks both directions.
8. **`:::widget` syntax is whitespace-delimited** — `:::widget context-diagram`, never the braced form.
   (This matters for AI-generated markdown; authored JSON uses structured widget objects directly.)
9. **Progress keys are shared.** Generated courses namespace as `custom:${courseId}:${lessonId}`; reusing
   raw ids would cross-mark static curriculum lessons complete.
10. **AI must always be mocked** in tests (`vi.mock('@/engine/aiService', …)`); every generation entry point
    takes `settings` as a parameter — nothing in `src/engine` reads `useSettingsStore` except
    `diagramGenerator` (deliberate fallback).
11. **The bundle is split on purpose.** `App.tsx` lazily loads every route but Home; `registry.ts` registers
    `mutator` + `context-diagram` lazily (Monaco + @xyflow/react). A new widget render site needs a `Suspense`
    boundary (`MarkdownRenderer` has one); `vite.config.ts` `manualChunks` stays limited to the eager react
    runtime. First paint ~490 kB, not 1.5 MB.
12. **`src/lib/wordStats.ts` owns `countWords`/`stripMarkdown`.** A third local definition would silently
    disagree about whether a code block costs words.
13. **Study weak spots come from a `WEAK:` line** the model writes (`studySession.ts` rule 2 →
    `studyStore.appendTurn`/`extractWeakSpots` → `buildStudyMemory`). Rename in only one place and the loop
    goes quiet without failing.
14. **Analytics never leaves the device.** `analytics.ts` is a localStorage journal with no endpoint/fetch/
    timer. The event union is a promise: a name with no emitter shows as a dead row in `LearningStatsPanel`
    (this is why `mcp_draft_previewed` was removed from both when the panel was deleted).
15. **A feature is not finished until something links to it.** `navItems.ts` is the single section list;
    `navigation.test.tsx` fails if a section loses its link. Tracks, however, are listed dynamically from
    the merged graph — a new JSON track needs no nav edit.

## House conventions

- Match the surrounding file: typed functional components, `cn()` for classes, semantic Tailwind tokens
  (`bg-muted`, `text-foreground`) over raw palette colors.
- Comments explain *why*, not what. Keep the deliberate-spec-departure notes at file tops.
- Never mutate caller data (`fixCommonDiagramErrors`, `calculateDiagramLayout` return copies).
- Determinism in layout code: code-point comparison, not `localeCompare` (locale/ICU dependent).
- React 19 supports `inert` as a prop (closed mobile drawer). Child effects run before parent effects;
  `Layout` sets no `document.title` — each page owns its head via `usePageMeta`.

## Testing notes

- `environment: 'jsdom'` for all tests; setup in `src/test/setup.ts`; include `src/**/*.{test,spec}.{ts,tsx}`.
- jsdom has **no IndexedDB** — mock `./localCourses` rather than relying on a real DB.
- React Flow renders nodes in a `visibility:hidden` measured container in jsdom; query by
  `data-node-type`/`data-icon`, not `getByRole` (see `ContextDiagram.test.tsx`).
- Mock `window.matchMedia` per test and reset in `beforeEach`.
- Guard async state writes against unmount (`aliveRef` pattern).
- Rendering a **lazy route** needs `{ timeout: 8000 }` (RTL `findBy*` defaults to 1 s).

## Known-broken baseline (do not blame your change, but do not extend)

- `npx eslint src` is red repo-wide (mostly `no-explicit-any` in older tests and
  `react-hooks/set-state-in-effect`). Lint **your** files individually against that baseline.
  `no-new-func` is on (error); every intentional `new Function` carries a directive saying why.
- `tsc -b` is incremental and has reported a stale clean result right after an edit. Trust the exit code
  of the run that follows a change; re-run `npm run build` before concluding a file typechecks.
- `index.html` ships `noindex, nofollow`; `public/robots.txt` matches. Flipping to public indexing is a
  human decision. Per-route SEO is limited by client-only rendering (needs prerendering).

## Working tree hazards

- The user runs **more than one agent session against this same worktree**; another session can commit or
  move files mid-task. Before committing, re-check `git status --short` and `git log --oneline -3`, and
  confirm your edits survived by grepping a signature identifier rather than trusting a diffstat.
- Commit locally. "Commit your changes" does **not** authorize pushing to `origin`.
- Do not revert or restage work you did not author; surface it instead.
- File writes report LF→CRLF warnings; harmless here.

## Where the authoritative rules live

| Concern | Source of truth |
|---|---|
| Content shapes / widget props | `src/engine/generatorSchema.ts` (Zod) |
| What agents may author / how | **this file** (AGENTS.md) |
| Rendered widget set | `src/engine/registry.ts` |
| Static curriculum + JSON loader | `src/curriculum/graph.ts` + `jsonTracks.ts` + `src/content/**` |
| Tier behaviour | `src/engine/modelCapability.ts` |
| Stage plan | `src/engine/stagePipeline.ts` + `stageContext.ts` |
| Diagram constraints | `DiagramSchema` superRefine in `generatorSchema.ts` |
| Per-track plan & topic map | `src/content/_drafts/<track>/{PLAN.md,topics.json}` |
