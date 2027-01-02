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

Design philosophy worth preserving: **works offline, phone-first, validation is a test not a
script.** Propose a Vitest-powered solution before proposing a new script. The standing
scripts are build/audit *transforms* or read-only reports, not validation: `gen-catalog.mjs`,
`validate-content.mjs`, `word-audit.mjs`, `og-image.mjs`, `gen-icons.mjs`, `gen-pyodide.mjs`,
`prerender.mjs` (all run by `npm run build`), plus the read-only `review-sd-sa.mjs` and
`audit-diagram-layout.mjs`, and the dry-run-by-default `convert-architecture-diagrams.mjs`
(a general gate-based converter, not a one-shot). **That is the whole of `scripts/` — 11 files.**
One-shot content repairs live in `scripts/` only until applied, then move to
`_removed/scripts/` (quarantine; eslint-ignored, nothing imports it) with a row in that
folder's `README.md` recording what it did and the evidence it was applied. 14 such scripts
were retired on 2027-01-03. Validation itself stays in the Vitest suite.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` (port 5173; regenerates the catalog first) |
| Regenerate catalog | `npm run gen:catalog` (after ANY content edit; dev/build/test run it automatically) |
| Full test suite | `npx vitest run` |
| Single file | `npx vitest run src/engine/contentValidation.test.ts` |
| Typecheck | `npx tsc -b` (must be clean; **run it — Vitest strips types without checking**) |
| Build | `npm run build` (`gen:catalog && validate-content && tsc -b && og-image && vite build && prerender`) |
| Word audit | `npm run audit:words` (`--write` records totals into backend topics.json) |
| SEO prerender | `npm run prerender` (standalone, after a build; also run by `build`) |
| Lint | `npx eslint <paths>` — see baseline warning below |
| Validate authored content | `npx vitest run src/engine/contentValidation.test.ts` |

`vitest --reporter=basic` no longer exists in Vitest 5; it fails at startup. Use the default.

**Metadata/content split (first-paint fix).** `graph.ts` builds `tracks` synchronously from the
generated `catalog.gen.ts` (ids, titles, prerequisites, difficulty, minutes, widget kinds, and a
precomputed content fingerprint per lesson) — NOT from the lesson bodies. Markdown/widgets
lazy-load per bundle via `ensureLessonContent()` when a lesson opens (`useLessonContent` gates the
page). This took the ~1.2 MB gzip content corpus off the entry's critical path. **After editing any
bundle, run `npm run gen:catalog`** (dev/build/test do it automatically); `validate-content.mjs` and
`catalogFreshness.test.ts` fail if the catalog is stale. The catalog fingerprint equals the runtime
`contentUpdates` fingerprint (gen applies the exact Zod strip+defaults), so returning learners get
no false UPDATED badges — `catalogFreshness.test.ts` pins that equivalence across every lesson.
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
src/components/universal/   the 6 widgets (Sandbox, Mutator, TradeOff, ContextDiagram,
                            SocraticChat, HtmlPreview — sandboxed live HTML/CSS/JS preview)
src/components/core/        SettingsModal, MarkdownRenderer, FloatingAITutor,
                            GenerationProgress + progressStages, ErrorBoundary,
                            DataBackupPanel, LearningStatsPanel, StudySessionBar,
                            settingsGate.ts (openSettings())
src/components/layout/      Header, Sidebar, Layout, themeStore, sidebarStore,
                            navItems.ts (the one section list)
src/pages/                  Home, Lesson, TrackMap (/track/:id/map), CourseGenerator, MyCourses,
                            CustomCourse, Study (/study)
src/lib/        utils (cn), diagramLayout + tokenCounter + tradeOffScenarios (widget internals),
                wordStats (the one countWords/stripMarkdown), duration (human time totals)
                ▲ DIAGRAM TYPE IS A LAYOUT DECISION, not a label. `architecture` groups nodes
                  BY NODE TYPE and NEVER reads the edges (input row 0, every process+service
                  row 1, decision 2, storage 3, output 4). Authoring a layered dependency model
                  as `architecture` therefore crams every middle layer onto ONE alphabetical
                  row and renders each dependency between them as a sideways elbow — the
                  "wiring tangle" review. Use `flow` for anything that means "A derives from B":
                  it ranks by longest dependency path (barycenter order, center alignment).
                  `scripts/audit-diagram-layout.mjs` lists the mismatches (read-only).
src/content/    authored curriculum: backend/*.json (live), _drafts/ (inert plans + briefs)
src/curriculum/ graph.ts (synchronous metadata skeleton + lazy content hydration),
                catalog.ts + catalog.gen.ts (generated metadata spine), fingerprints.ts,
                useLessonContent.ts (lesson content gate), jsonTracks.ts (lazy JSON loader),
                trackMap.ts (pure module-map derivation), schema.ts — types DERIVED from Zod
scripts/        word-audit.mjs (audit:words), prerender.mjs (per-lesson SEO HTML + sitemap)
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
`src/lib/wordStats.ts` (`countWords`/`stripMarkdown`) for the **prose** count, which strips fenced and inline
code; the `scripts/word-audit.mjs` gate counts **raw** whitespace-split words, where code blocks DO count.
Clear the floor under BOTH methods (prose >= floor implies raw >= floor); do not hand-wave.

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
  per-track progress bar, Expand all / Collapse all, and a **Track map** link to `/track/:id/map`
  (React Flow module map derived from the lesson DAG by `curriculum/trackMap.ts`). Home caps module
  lists at 5 with a *View all N modules* link to `/track/:id` and a map button per track. Long flat
  lists are the failure this replaces.
- **Prerequisites stay honest even though nothing locks** (§3): an open curriculum makes the
  self-contained-minimum rule *more* important, because learners will jump in mid-track.

## 10. Track roadmap & reuse

- **backend** — COMPLETE (31 modules / 122 lessons / 255 widgets incl. m06-linux-cloud-awareness and
  the P0/P1/P2 production expansion).
- **system-design** — COMPLETE (11 modules / 45 lessons / 91 widgets: sd00–sd06, sd08, sd09-data-in-motion,
  sd10, sd11-mastery). Plan + promotion log: `src/content/_drafts/system-design/{PLAN.md,topics.json}`.
  The 12-lesson breadth expansion (sd08–sd10) is PROMOTED — scripts/promote-sd08b.mjs and promote-sd10b.mjs
  ran 2026-12-30 (sd08 3 lessons, sd10 6 lessons). Mastery was renumbered sd07-mastery → sd11-mastery
  (module id/order only; lesson ids and bytes unchanged) so sd08–sd10 precede it in display order and the
  Journey phase view. Naming fixes: all 5 applied 2026-12-30 (be-oop-solid polymorphism, sd-perf-scale +
  sd-lb service discovery, sd-messaging-patterns pub/sub + choreography, sd-caching-strategies
  client/browser-cache). The caching fix landed on the re-run after its stale-parse verification bug
  (two fixes in one bundle) was fixed. sd-deployment-patterns was the one word-audit FLOOR VIOLATION
  (1668 raw < 2000 advanced); scripts/fix-sd-deployment-depth.mjs adds two real sections (stamp
  survival-headroom tax + stamps as the unit of rollout) -> 2101 prose / 2154 raw, APPLIED 2026-12-30 (owner
  ran it; the word audit now reports no floor violations).
- **be-cors-csp reorder finding** — RESOLVED 2026-12-30 as an audit-harness false positive, NOT a lab defect.
  The lab is order-invariant (verified over all 120 permutations of its 5 pairs); widgetAudit.test.ts's pair
  regex truncated URL/pipe values (origin=https, headers=content-type) so the reorder probe fed a different
  config. Fixed the harness only (value class [^\s,]+; first-separator key/val split). No content/version change.
- **software-architecture** — COMPLETE (10 modules / 30 lessons / 60 widgets; sa00–sa09 all live. sa08 Part B
  promoted 2026-12-30 via scripts/promote-sa08b.mjs — owner ran it: sa08 now 5 lessons, 114,692 bytes; census
  52 modules / 197 lessons / 406 widgets, all gates green). Plan:
  `src/content/_drafts/software-architecture/` (ONE track merging
  software-design-architecture + the role-specific topics of software-architect into
  sa08-architect-in-practice — see that PLAN.md §7). sa03-architectural-principles is the first advanced
  module (component cohesion/coupling REP/CCP/CRP + ADP/SDP/SAP, and boundaries/connascence);
  sa04-architectural-styles adds the styles catalog (layered/modular monolith, client-server/P2P/
  microkernel/blackboard/space-based, event-driven/pub-sub/pipes-filters); sa05-ddd adds Domain-Driven
  Design (strategic: ubiquitous language/bounded contexts/context mapping/event storming; tactical:
  entities/value objects/aggregates/domain events/repositories; modeling: rich vs anemic, the god service).
  sa08 Part B (sa-communication, sa-landscape) was STAGED 2026-12-30 in sa08-partB.lessons.json (43,377 bytes
  byte-exact: json.dumps indent=2 = disk, get_file_info confirmed; sa-communication 2086 prose / 2124 raw,
  sa-landscape 2076 / 2117, both advanced provider-free, floors cleared both methods; RFC-to-decision flow diagram
  7n/7e + enterprise-landscape architecture diagram 7n/8e pass every ported DiagramSchema rule; both trade-offs 4
  options; prereqs sa-c4-adrs (sa07) / sa-arch-levels (sa08A) probed live; sha8 0d58480c / e0b42946). promote-sa08b.mjs was run by the owner 2026-12-30 (sa08 -> 114,692 bytes, 5 lessons; Part A bytes preserved) -> 30 of 30
  live (SA COMPLETE). sa09-mastery is LIVE 2026-12-30 (sa-architecture-interview: interview mode, 6-question offline
  self-run bank; sa-tradeoff-review: challenge mode, 8-question offline self-check bank; 49,628 bytes byte-exact,
  get_file_info confirmed; both advanced provider-free, floors 2402/2113 prose cleared both methods; sha8 8aba4fe3 / 05fb242a). sa08-architect-in-practice Part A is
  live (sa-arch-levels, sa-requirements, sa-build-vs-buy; 70,471 bytes byte-exact, whole-file sha8 0bffbab3;
  availability-budget and three-year TCO labs port-verified, all verdicts reachable). sa07-architecture-practice adds C4/ADRs, quality attributes /
  ATAM / fitness functions (a dependency-cycle guard lab) and the anti-pattern catalog + kata method.
  sa06-architectural-patterns adds the architectural and enterprise
  patterns (clean/hexagonal/onion + the dependency rule; MVC/MVP/MVVM presentation; CQRS + event sourcing at code
  scale; PoEAA DTO/identity-map/unit-of-work/repository/mapper, with an identity-map mutator).
- **computer-science** — PLANNED (2026-12-31). Draft: `src/content/_drafts/computer-science/{PLAN.md,topics.json}`
  (9 modules / 22 lessons / 44 widgets; roadmap.sh/computer-science, 192 page-named topics mapped 0-missing/0-dup,
  repo JSON path 404 so mapped against the page's named nodes). The FOUNDATION track for a complete beginner;
  FIRST in TRACK_ORDER (display policy only, nothing locks). Teaches the theory beneath backend practice and dsa
  drills; reuses be-pick-language/be-complexity/be-concurrency/be-networking/be-hashing/be-indexes etc.
- **Pending content scripts — APPLIED 2026-12-31 (owner ran them):** scripts/fix-review-errors.mjs (the 2 sd
  prose-method floor ERRORs: sd-edge-patterns 1969→2194, sd-case-crawler 1990→2177) and scripts/backend-prose-topup.mjs
  (the 37 backend prose-method floor WARNs; one real field-note section each, >= floor+34 under BOTH count methods,
  scoped raw surgery + version bump + backup + idempotent). After running: npm run gen:catalog, npm run audit:words
  -- --write (now reports NO floor violations) and node scripts/review-sd-sa.mjs (0 ERROR / 0 WARN).
- **frontend** — IN PROGRESS. Draft: `src/content/_drafts/frontend/{PLAN.md,topics.json}`
  (18 modules / 52 lessons / 104 widgets; roadmap.sh/frontend, 113 slugs mapped 0-missing/0-dup).
  fe00-web-foundations LIVE 2027-01-01 (4 beginner lessons / 8 widgets, 54,632 bytes byte-exact, sha8 1d852178;
  fe-html-semantics, fe-css-box-model, fe-css-layout, fe-responsive; all floors cleared both methods; 4 sandboxes
  + 2 mutators + 1 flow diagram + 1 trade-off port-verified). fe01-javascript LIVE 2027-01-01 (3 lessons /
  6 widgets, 42,759 bytes byte-exact, sha8 93ac8a6c; fe-js-language, fe-js-dom, fe-js-async; floors cleared
  both methods; 2 sandboxes + 2 mutators + 2 flow diagrams port-verified). fe02-tooling LIVE 2027-01-01
  (4 lessons / 8 widgets, 66,597 bytes byte-exact, sha8 df395ccb; fe-package-managers, fe-linters-formatters,
  fe-type-checkers, fe-bundlers; floors cleared both methods; 2 sandboxes + 2 mutators + 3 trade-offs + 1 flow
  diagram port-verified). fe10-frameworks LIVE 2027-01-01 (4 lessons / 8 widgets, 70,136 bytes byte-exact,
  sha8 e659696e; fe-framework-choice, fe-react-components, fe-react-state, fe-react-routing; floors cleared
  both methods; 2 sandboxes + 2 mutators + 2 trade-offs + 2 diagrams port-verified; widgets simulate the
  React mental model in plain JS - the site does not run React itself). 4 of 18 modules live; next
  fe11-state-data.
  TRACK_HIGHLIGHTS.frontend added; PHASE_LABELS.frontend + TRACK_ORDER already set.
- **fullstack** — PLANNED. Draft: `src/content/_drafts/fullstack/{PLAN.md,topics.json}`
  (7 modules / 21 lessons / 42 widgets; roadmap.sh/full-stack, 37 slugs). Integration layer on backend +
  frontend; AUTHOR AFTER frontend (cites fe-* prerequisites).
- **ai-productivity** — PLANNED. Draft: `src/content/_drafts/ai-productivity/{PLAN.md,topics.json}`
  (10 modules / 26 lessons / 52 widgets; roadmap.sh/prompt-engineering 94 slugs + course-added
  everyday/professional application layer).
- **dsa** — PLANNED. Draft: `src/content/_drafts/dsa/{PLAN.md,topics.json}`
  (10 modules / 31 lessons / 62 widgets; roadmap.sh/datastructures-and-algorithms, 92 named topics mapped
  0-missing/0-dup/0-invented, extracted live 2026-12-30, PLUS the LeetCode roadmap absorbed 2026-12-30 as
  dsa08-dsa09 pattern drills: 18 problem sections / 90 slots / 88 distinct mapped 0-missing, 6 interview tips
  folded into dsa07). Reuses be-complexity/be-latency (m04), be-indexes
  (m11), be-interview-dsa (m50); BFS/DFS deduped to dsa04. Author dsa00 first.
- **react** — CONTENT COMPLETE (2027-01-02; 8 of 9 modules live, re01-hooks staged one command from live).
  Draft: `src/content/_drafts/react/{PLAN.md,topics.json}`
  (9 modules / 24 lessons / 48 widgets; roadmap.sh/react, 83 topic files = 81 unique slugs mapped
  0-missing/0-dup/0-invented, fetched live via the GitHub contents API; react-router & usestate each appear
  as two nodes; 'gsock' is a real upstream node mapped to server-apis, not guessed). Sits AFTER frontend;
  reuses be-graphql-grpc/be-openapi/be-testing-pyramid + fe-* anchors (recommendations, not locks).
  Per-module promotion bullets below carry the live state; re08-mastery closes the authoring.
- **spring-boot** — IN PROGRESS (4 of 7 modules live; sb00/sb01/sb02/sb03 promoted 2027-01-02). Draft: `src/content/_drafts/spring-boot/{PLAN.md,topics.json}`
  (7 modules / 15 lessons / 30 widgets; roadmap.sh/spring-boot, 46 topic files = 44 unique slugs mapped
  0-missing/0-dup/0-invented; architecture & spring-mvc each appear as two nodes). Sits AFTER backend
  (enterprise Java depth); Java/Spring cannot run in-browser (JVM) — labs are code-reading/mutator drills,
  expected-output sandboxes and guided local setup. Reuses be-oop-solid/be-sql-basics/be-transactions/
  be-rest-design/be-auth-basics/be-oauth-oidc/be-monolith-microservices/be-resilience/be-observability.
- **Database** is deliberately NOT a standalone track: it overlaps backend m11/m14/m21/m22 + the sd data
  modules; a later PostgreSQL specialization is the right shape, not a duplicate core track.
- Display order is `TRACK_ORDER` in `graph.ts` (computer-science, backend, system-design,
  software-architecture, dsa, frontend, react, fullstack, spring-boot, ai-productivity); phase labels for the
  new tracks are in `trackMap.ts` `PHASE_LABELS`.
  Both are display policy only — a new track still ships with no graph edit. `prerender.mjs` now extracts
  `TRACK_ORDER` from `graph.ts` via regex (it previously sorted tracks alphabetically) so the static home /
  llms.txt / JSON-LD order matches the app. **ARD (2026-12-30):** the Lighthouse agentic-browsing audit failed
  because `/.well-known/ard.json` did not exist and the Pages SPA fallback served HTML ('Unexpected token <').
  Fixed with `public/.well-known/ard.json` (a valid ARD v1.0 manifest, 2 entries — course-catalog dataset +
  engineering-tutor agent skill — conformance PASS, ported Lighthouse rules), `public/skills/engineering-tutor.md`,
  a prerender-generated `/catalog.json`, build-time manifest validation in `prerender.mjs`, a `rel=ard` link in
  `index.html`, and an `application/ai-catalog+json` content-type in `public/_headers`. The no-JS page the owner
  pasted is the expected prerendered shell; the `hammy-break-overlay` is their browser extension (WXT), not app code.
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
- SEO: indexing is **on** (`index.html` `index, follow` + `public/robots.txt` `Allow: /`, kept in
  sync). `npm run build` prerenders one static HTML file per track/lesson (`scripts/prerender.mjs`)
  plus a full sitemap; `public/_redirects` is comments-only because a `/* /index.html 200` catch-all
  would shadow those prerendered assets (Pages' built-in SPA fallback handles unmatched routes).
  Re-adding a catch-all rewrite silently defeats per-lesson SEO.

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

## Roadmap presentation, SEO/GEO and accessibility (added §58)

- **TrackMap** (`/track/:id/map`) has two views of the SAME derived data
  (`src/curriculum/trackMap.ts`): **Journey** (default, semantic phase sections,
  readable at 100%, expandable lesson lists) and **Graph** (React Flow phase panels,
  opens focused on the current module at a readable zoom — never fit-to-the-whole-chain).
  Phases are derived from the module id's leading number banded by decade
  (`m00..m06`, `m10..m19`, ...; `sd00`/`sa00` for new tracks). Keep module orders
  decade-spaced so a new module lands in the right phase with no content edits.
  React Flow marks non-draggable nodes `pointer-events:none`; module cards are real
  `<button>`s and need `elementsSelectable` + the `.react-flow__node-moduleCard`
  pointer-events override in `index.css` to be clickable. Use `disableKeyboardA11y`
  and supply your own sr-only instructions (RF's default mentions move/delete, which
  is wrong for a read-only map).
- **SEO/GEO**: `npm run build` runs `og-image.mjs` (writes `public/og-image.png`,
  gitignored) then `vite build` then `prerender.mjs`. Prerender ships real prose +
  takeaways + check-yourself questions per lesson, a readable body for the **home**
  and the three tool routes (so no sitemap URL is shell-only), and `/llms.txt`.
  JSON-LD: a lesson is a **LearningResource** (`isPartOf` the track **Course**) +
  BreadcrumbList; the track is a Course; home is an ItemList of Courses. **Do NOT
  emit FAQPage** for the check-yourself questions — they have no authored answers,
  and a placeholder `acceptedAnswer` violates Google's FAQ guidelines (structured-
  data spam). `og:image` must be ABSOLUTE (usePageMeta absolutizes on client nav).
  `robots.txt` explicitly allows the AI crawlers. `/llms.txt` is advisory only —
  Google has stated it does not use it; do not claim it as a ranking factor.
  Do not re-add a `/* /index.html 200` catch-all in `_redirects` (shadows prerender).
  `dist/` is generated and gitignored — commit the scripts + source, never `dist/`.
  A claimed edit is not an applied edit — verify with a dry-run/size check.
- **Accessibility**: global `:focus-visible` outline + a **universal**
  `prefers-reduced-motion` rule (kills ALL animations/transitions, not just three
  utility classes) live in `index.css`. `usePageMeta` updates a single polite
  `#route-announcer` live region so SPA navigations are announced to screen readers.
  Progress bars use `role="progressbar"` with aria-valuenow/min/max + a label; state
  is conveyed by text/icon, not color alone; interactive cards are real buttons/links;
  the Sandbox JSON tree nodes are keyboard-operable (role=button, aria-expanded,
  Enter/Space); live results use `role="status"`/`aria-live`. Keep the skip link +
  `main tabindex=-1` in `Layout`. **Contrast (computed, WCAG):** small text needs
  4.5:1 — use green-700 (5.02:1) not green-600 (3.3:1) or green-500 (2.28:1); non-text
  (icons/edges) needs 3:1 — green-600 / slate-500 pass, green-500 / slate-400 fail.
  New widgets must label their inputs and announce results.
- **Widget UX/a11y contract (senior frontend pass, §60):** every scrollable region
  (GFM table wrapper, TradeOff comparison table, code `<pre>`) is focusable
  (`tabIndex={0}` + `role="region"` + aria-label) so keyboard users can scroll it
  (axe scrollable-region-focusable). Every textarea uses `text-base md:text-sm`
  (16px on phones — iOS zooms the page on focus below 16px). Tap targets: primary
  actions 44px (`min-h-11` / `p-3.5`+icon), secondary >= 24px (WCAG 2.5.8). Per-instance
  ids via `useId()` — never a static id in a widget that can appear twice on a page
  (TradeOff justification, Mutator reset dialog). A celebration overlay must be
  dismissible (Mutator 'Review my fix'); a hint button that reads 'Hide' must actually
  collapse. The Lesson page has a phone quick-action bar (`data-testid=lesson-mobile-bar`,
  sm:hidden, safe-area-inset-bottom); its accessible names differ from the footer
  buttons, and `index.css` lifts `.tutor-fab` above it via `body:has(...)`. The tutor
  panel sizes to `window.visualViewport` when the soft keyboard opens (guard: jsdom
  has no visualViewport). Tabs use roving tabindex + ArrowLeft/Right. Test-pinned
  strings you must NOT rename: 'CHALLENGE' badge, 'Justification input',
  'Change My Mind', 'Copy code' (initial), 'Reset to initial state', iframe title
  'HTML Output', 'Mock Interview'.
- **Cross-track on-ramp (open curriculum, §61):** a track may sit ON TOP of another
  (System Design reuses Backend lessons as prerequisites). NEVER hand-author "go
  read Backend" prose pointers — they drift from the DAG. The minimum on-ramp is
  DERIVED: `getTrackFoundations(track, allTracks, completed, limit=6)` in
  `curriculum/trackMap.ts` counts how many lessons in this track depend on each
  cross-track prerequisite and surfaces the most-reused `limit` (ties → learning
  order → id code-point), displayed in learning order. TrackMap renders a "builds
  on X" banner (top chips + an expandable full list + a link to the source roadmap),
  hidden when nothing is uncompleted; Home shows a "Builds on X" line on the card;
  Lesson.tsx labels cross-track prereq chips by source track and shows a top off-ramp
  only for uncompleted foundations. Advisory only — nothing is locked; keep the
  inline one-sentence gloss so a lesson is never a dead-end. A track with no
  cross-track prereqs (Backend) returns empty and renders nothing.
- **Byte-exact is NOT valid (§62, learned the hard way):** a size prediction that
  matches the file on disk only proves the transcription was faithful — it does
  NOT prove the JSON is parseable or schema-valid. Three sd bundles shipped with
  hand-dropped closing braces (`sd02` tail, `sd06` video->geo and collab->booking
  junctions plus a truncated tail) and one over-long diagram edge label
  (`sd01` sd-async edges[2] `deliver 1+ times` = 16 chars, max 15). Every one of
  them was dismissed at the time as "1-2 bytes of prediction bookkeeping". It was
  not bookkeeping; it was content. The loader skips a whole module on the first
  problem, so ~20 lessons silently vanished from the running site.
  Rules from now on:
  1. **Never dismiss a size delta.** A 1-byte miss is a defect until proven
     otherwise. Localize it by reading the region, not by re-probing fragments
     that share the same defect (a composition and its prediction can both be
     wrong in the same way).
  2. **Run the gate:** `npm run validate:content` (also the first step of
     `npm run build`) parses every bundle and checks envelope, marker parity,
     duplicate ids, diagram node/edge caps, edge label <= 15, trade-off metrics
     1-10, mutator `testCases`/`brokenCode`. It prints the parse position AND the
     surrounding text. It is a pre-flight, not the schema — vitest
     `contentValidation.test.ts` remains authoritative.
  3. **Bundle envelope + tail shape — CORRECTED.** The envelope is
     `{kind, track:{...}, module:{id,title,description,order}, lessons:[...]}`.
     **`lessons` is a SIBLING of `module`, not a child.** (The earlier note here
     wrongly nested lessons under module and added a `module}` to the tail — that
     wrong rule is what produced the broken sd02/sd06 tails.) The file tail after
     the last prop of the last widget of the last lesson is exactly
     `}}]}}]}` = props} widget} widgets] content} lesson} lessons] root} (7 closers,
     NO `module}` — module closed before lessons began). A lesson junction ends
     `...]}}, {"id": "next"` (widgets] content} lesson} then comma). A
     diagram-ended lesson junction is `...lastEdge}]}}}]}}, {"id": "next"`.
     Count closers against the open stack before appending.
  3b. **Repair, don't re-hand-assemble.** `node scripts/repair-content.mjs` fixes
     the sd02 tail (truncate after the last `"widgetId": "sd-model-lab"`, append
     `}}]}}]}`) and the sd06 geo->collab junction (+1 `}`) and tail (−1 `}`). It is
     self-verifying: it only writes a file if JSON.parse succeeds and the lesson
     count matches, so it can never corrupt a bundle further.
  4. **Reading a region of a one-line JSON file:** insert a real newline before a
     unique anchor with `edit_file`, read `tail: 1`, then remove the newline in
     the same edit that fixes the defect. Pretty-printed bundles (write_file may
     reformat) can be read directly with head/tail line counts.
  5. The Python sandbox has NO project-filesystem access and may be down for a
     whole turn. When it is down, say so and fall back to dry-run probes + exact
     byte arithmetic + read-backs — and name vitest as the outstanding gate.
- **Multi-language sandbox labs (engine):** the sandbox `language` field is
  `'javascript' | 'sql' | 'python'` (optional, NO default — adding an enum value is
  inert for existing lessons' fingerprints). JS runs via `learnerRuntime`, SQL via
  `sqlRuntime` (sql.js), Python via `pythonRuntime` (Pyodide). All three execute in
  an isolated module Worker in the browser (no DOM/localStorage → cannot read API
  keys) with a terminate-on-timeout, and fall back to a direct run in Node/jsdom.
  Pyodide's loader is a pinned npm dep; `scripts/gen-pyodide.mjs` vendors its core
  assets into `public/pyodide/` (guarded < 25 MiB/file for Cloudflare) from the SAME
  installed package so `checkAPIVersion` passes — never a runtime CDN. Only the
  Python stdlib is available (no third-party wheels). `pythonRuntime.test.ts` runs
  real CPython in Node (`@vitest-environment node`). When authoring SQL/Python labs,
  confirm `widgetAudit`'s tolerance battery skips non-JS sandboxes.
- **Glossary + cross-links (engine):** `src/curriculum/glossary.json` is the single
  source of truth (90 terms: slug, term, lowercase aliases, definition, lessonIds,
  seeAlso). `glossary.ts` exposes pure helpers — `termsInLesson` (prose+title+tags
  with code stripped, word-boundary, capped at 12) powers the Lesson page's "Key
  terms" chips; `searchGlossary` powers `/glossary`. `scripts/prerender.mjs` reads
  the SAME JSON to emit the static glossary page (DefinedTermSet JSON-LD), so the
  no-JS site and the app cannot drift. `glossary.test.ts` pins that every lessonId
  resolves to a real lesson and every seeAlso to a real term — extend the data, not
  the helpers, and keep aliases lowercase (include the bare core word when the
  display term is longer, e.g. "Database index" needs alias "index").
- **Capstone / project rubrics (engine):** a lesson may carry an optional `rubric`
  (`RubricSchema` in generatorSchema.ts — NO defaults, so an absent rubric is inert
  for fingerprints; gen-catalog's withDefaults strips its unknown keys and
  catalogFreshness pins the parity). Criteria earn points two ways: `gates`
  (learner records how many of the brief's acceptance gates pass; the app computes
  `round(weight × passed / total)`) and `manual` (a deliverable the static site
  cannot observe — self-attested, labelled honestly). `engine/rubric.ts` is the pure
  grading math (bands ≥90/75/60 match the project briefs; 11/12 → 37 is pinned);
  `engine/signals.ts` is the local store of widget outcomes (sticky best: a fixed
  drill stays fixed), gate counts and attestations, recorded by Sandbox/Mutator/
  TradeOff when MarkdownRenderer hands them a `lessonId`. `RubricPanel.tsx` renders
  it on the Lesson page and shows the auto-collected widget activity as supporting
  evidence (not scored — the briefs' point math is fixed at 100). The eight m40
  projects get their EXISTING brief rubric via `scripts/add-project-rubrics.mjs`
  (scoped raw surgery, idempotent, backup to _removed/, then `npm run gen:catalog`).
  `rubric.test.ts` pins the math + schema + an all-or-nothing corpus check (0 or 8
  projects carry a rubric, never a partial run). Prerender emits the rubric
  statically too. Do NOT invent a rubric that contradicts a lesson's prose spec.
- **AI evals module (m33, promoted 2027-01-01):** backend gains `m33-ai-evals`
  (be-evals + be-llm-judges, advanced, provider-free, 46,583 bytes byte-exact). The
  eval-metrics lab computes precision/recall/F1 and exact-integer pass@k (BigInt
  combinatorics); the judge lab computes Cohen's kappa with exact integer arithmetic
  plus order-swap consistency, including the pe=1 undefined-kappa edge. Both labs are
  order-invariant key=value parsers with named guards and no dead keys (verified over
  all 720 permutations each). `trackMap.phases.test.ts` backend module-count pin is
  [7,10,9,4,1,1] — update it honestly whenever a module is added to a band.
- **DevOps & Platform plan (drafted 2027-01-01):** `_drafts/devops/` maps all 138 unique
  roadmaps/devops/content slugs (140 entries; datadog/prometheus duplicated upstream) to
  8 modules / 23 lessons / 46 widgets, 0 missing/dup/invented. TRACK_ORDER ends with
  'devops'; PHASE_LABELS.devops bands 0/1/2. No in-browser docker/k8s/terraform: labs are
  exact-integer simulations + mutator drills on real config snippets + guided local
  checklists. Backend ops modules are prerequisites, never re-taught.
- **frontend fe11-state-data (promoted 2027-01-01):** the frontend
  track reached **5 of 18 modules live** (fe00, fe01, fe02, fe10, fe11) = 19 lessons / 38 widgets;
  this supersedes the module list in the earlier frontend bullet above. fe11-state-data.json is
  76,008 bytes byte-exact (sha8 645a902d), 4 intermediate lessons / 8 widgets, all provider-free:
  fe-state-management 1761/1777, fe-data-fetching 1705/1721, fe-graphql-clients 1676/1693,
  fe-auth-frontend 1692/1709 (prose/raw, both methods over the 1600 floor). Two key=value labs
  (state placement, cache window) are order-invariant over all 720/120 permutations with named
  guards and no dead keys; the `bearerHeader` mutator is 3/6 broken and 6/6 fixed (missing origin
  check + strict `>` at the expiry instant); the normalized-cache flow diagram is 8n/8e and passes
  every ported DiagramSchema rule; four trade-offs, 4 unique options each, requireJustification.
  Prereqs probed live: fe-react-routing, be-http-caching, be-graphql-grpc, be-graphql-depth,
  be-sessions-jwt, **be-oauth-oidc lives in m13-api-styles, NOT m12-auth-basics** — probe before
  listing. fe11 shares fe10's phase band, so no phase/test pin changed.
- **frontend fe12-styling (promoted 2027-01-01):** the frontend
  track is now **6 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12) = 21 lessons / 42 widgets.
  fe12-styling.json is 42,799 bytes byte-exact (sha8 1258100d), 2 intermediate lessons / 4 widgets,
  all provider-free: fe-tailwind 1815/1831, fe-design-systems 1685/1701 (prose/raw, both methods over
  the 1600 floor). The class-to-CSS sandbox is order-invariant over all 24 permutations of its 4
  key=value pairs with named guards (unit/root/mode), no dead keys, and four reachable verdicts
  (UNKNOWN UTILITY / CLEAN / CONFLICTS RESOLVED / CASCADE DECIDES); its processFunction uses the fe00
  char-scanner + String.fromCharCode(10) join, so the whole file has zero backslashes and zero double
  quotes. The design-system-layers architecture diagram is 7n/8e and passes every ported DiagramSchema
  rule; two trade-offs (styling approach, library sourcing), 4 unique options each, requireJustification.
  Prereqs probed live: fe-auth-frontend (fe11), fe-css-box-model (fe00), fe-react-components (fe10).
  Every prose number computed (p-4=1rem=16px; WCAG blue-500 on white 3.68:1 fails 4.5, blue-700 6.70:1
  passes; 40x3=120 vs 43). fe12 shares fe10/fe11's phase band, so no phase/test pin changed. Census
  after fe12: 59 modules / 220 lessons / 452 widgets.
- **frontend fe13-web-platform (promoted 2027-01-01):** the frontend
  track is now **7 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13) = 24 lessons / 48 widgets.
  fe13-web-platform.json is 55,082 bytes byte-exact (predicted sha8 43d69e3a), 3 lessons / 6 widgets,
  all provider-free: fe-web-apis 1782/1798 and fe-web-components 1764/1781 (intermediate), fe-devtools
  1370/1385 (beginner) — prose/raw, both methods over their floors. Two key=value labs are order-invariant
  over all 24 permutations each with named guards, no dead keys and all eight verdicts reachable:
  the **storage cost/quota lab** (declared model: 5120 KB sync vs 102400 KB async budget, sync cost
  1 + floor(kb/64) ms vs the 16 ms frame budget; OVER QUOTA / BLOCKS A FRAME / EVICTABLE / FITS) and the
  **load triage lab** (exact integer: download = ceil(kb*1000/kbps), network = ttfb + download,
  total = network + script vs a 2500 ms budget and the 50 ms long-task threshold; MAIN THREAD / NETWORK /
  LONG TASK / WITHIN BUDGET). Both are stated as models, not browser measurements — keep that framing
  whenever a lab invents a budget. The `assignSlots` mutator is 3/6 broken and 6/6 fixed and models the
  real slotting rules as plain data (the Worker has no document): an unmatched named child is unassigned,
  never a guest of the default slot, and every declared slot exists even when empty. Two diagrams pass
  every ported DiagramSchema rule (API capability map, architecture 8n/9e; custom-element upgrade path,
  flow 8n/8e with a two-branch `Defined yet?` decision). One trade-off, 4 unique options,
  requireJustification. Prereqs probed live: fe-design-systems (fe12), be-browsers (m00). fe13 shares
  fe10-fe12's phase band, so no phase/test pin changed. Census 60 modules / 223 lessons / 458 widgets.
  Next: fe14-meta-frameworks.
- **frontend fe14-meta-frameworks (promoted 2027-01-01) — current frontend status:** the frontend
  track is now **8 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14) = 27 lessons / 54 widgets.
  fe14-meta-frameworks.json is 57,733 bytes byte-exact (predicted sha8 da5c11db), 3 intermediate lessons /
  6 widgets, all provider-free: fe-rendering-modes 1698/1713, fe-nextjs 1755/1771, fe-meta-landscape
  1684/1699 (prose/raw, both methods over the 1600 floor). The render-decision cost lab (rps/render/reval/dyn)
  is order-invariant over all 24 permutations with named guards, no dead keys and five reachable verdicts
  (ALL DYNAMIC / NO CACHE / SERVER SATURATED / CACHE DOMINANT / MIXED); exact-integer Math.floor/Math.ceil,
  char-scanner + String.fromCharCode(10) join, zero backslashes/double quotes. It is a **declared cost model,
  not a measurement of a real Next.js server** — keep that framing. Three diagrams pass every ported
  DiagramSchema rule (ISR request flow 8n/9e with two-branch Fresh copy?/Stale allowed? decisions; server
  render decision flow 8n/9e with Dynamic APIs?/Cached render?; hydration-field architecture 6n/7e). Two
  trade-offs (rendering mode, meta-framework), 4 unique options each, requireJustification. Prereqs probed
  live: fe-devtools (fe13), be-http-caching (m15), fe-react-routing (fe10). The widgets simulate the
  rendering/cache mental model in plain JS — the site does not run Next.js itself; cache-layer names/defaults
  are version-specific and deliberately not pinned. fe14 shares fe10-fe13's phase band (Core Frontend,
  orders 10-14), so no phase/test pin changed. Census 61 modules / 226 lessons / 464 widgets. Next: fe20-testing.
- **frontend fe20-testing (promoted 2027-01-01) — current frontend status:** the frontend
  track is now **9 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20) = 30 lessons / 60 widgets.
  fe20-testing.json is 53,665 bytes byte-exact (predicted sha8 584aedea), 3 intermediate lessons / 6 widgets,
  all provider-free: fe-testing-strategy 1677/1677, fe-component-testing 1653/1653, fe-e2e 1676/1676 (prose/raw,
  both methods over the 1600 floor; prose == raw, no code blocks). Two key=value labs are order-invariant over
  all 5040/6 permutations with named guards, no dead keys and all verdicts reachable: the **pyramid CI-budget
  lab** (exact-integer Math.round to tenths; BALANCED PYRAMID / OVER BUDGET / E2E HEAVY / INTEGRATION HEAVY) and
  the **get/query/find variant lab** (a decision table for the Testing Library contract; READY NOW / ASYNC OK /
  WRONG QUERY / ABSENCE OK / THROWS ON ABSENT / SLOW FAIL). Both simulate the testing mental models in plain JS —
  the site does not run Vitest/Testing Library/Cypress/Playwright itself; keep that framing. The findSubmitIndex
  mutator is 3/6 broken and 6/6 fixed (exact accessible name + disabled check; T2/T5 isolate disabled, T3 exact
  name). The CI-pipeline flow diagram is 8n/8e and passes every ported DiagramSchema rule (two-branch Any
  failures? decision). Two trade-offs, 4 unique options each, requireJustification. Prereqs probed live:
  fe-meta-landscape (fe14), be-testing-pyramid/be-test-doubles/be-cicd (m17), fe-react-components (fe10). fe20 is
  the first module in the Quality & Production phase (band 2, label already in PHASE_LABELS), so no trackMap edit
  and no test pin changed. Census 62 modules / 229 lessons / 470 widgets. Next: fe21-performance.
- **frontend fe21-performance (promoted 2027-01-01) — current frontend status:** the frontend
  track is now **10 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21) = 33 lessons / 66 widgets.
  fe21-performance.json is **51,863 bytes on disk in compact JSON form** (the write_file tool stored the
  emitted indent=2 bundle compacted; content is identical, the loader JSON.parses it, and gen-catalog
  fingerprints are computed from parsed content so formatting is inert). Predicted indent=2 was 58,036 /
  sha8 c88c6bae; the compact disk form was verified by reading it back and probing the structural seams
  (diagram->lesson3 close and the EOF tail both empty-diff). 3 lessons / 6 widgets, all provider-free:
  fe-core-web-vitals 2044/2044 and fe-load-performance 2025/2025 (advanced, both methods over 2000),
  fe-perf-measurement 1628/1628 (intermediate, over 1600; prose == raw, no code blocks). Three key=value
  labs are order-invariant over all 720/720/6 permutations with named guards, garbage->defaults, no dead
  keys and all verdicts reachable: the **vitals-budget lab** (LCP = ttfb+delay+load+render vs 2500/4000,
  INP vs 200/500, CLS in thousandths vs 100/250; ALL GOOD / NEEDS IMPROVEMENT / POOR VITALS), the
  **cold-start waterfall lab** (base = rtt*(3+tlsv) cold or rtt warm, transfer = ceil(kb*1000/kbps);
  FAST / OK / SLOW / CRITICAL — a declared one-request model, not a full waterfall), and the
  **percentile-vs-mean lab** (nearest-rank ceil(p*n/100), mean rounded via Math.floor(sum/n+0.5), verdict
  from integer sum-vs-budget*n comparisons; PASS / OVER BUDGET / MEAN HIDES THE TAIL / TAIL DRAGS MEAN).
  The critical-path flow diagram is 8n/9e and passes every ported DiagramSchema rule (two-branch
  Connection warm? decision). Two trade-offs (which vital to fix first; first measurement setup), 4 unique
  options each, requireJustification. Prereqs probed live: fe-e2e (fe20), be-http-caching (m15), be-latency
  (m04); within-module chain fe-core-web-vitals -> fe-load-performance -> fe-perf-measurement. The labs
  simulate the performance mental models in plain JS — the site does not run Lighthouse or a real browser
  waterfall; the cost figures are declared models and the prose says so. fe21 shares fe20's phase band
  (Quality & Production), so no trackMap edit and no test pin changed. Census 63 modules / 232 lessons /
  476 widgets. Next: fe22-accessibility.
- **frontend fe22-accessibility (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **11 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22) = 35 lessons / 70 widgets.
  fe22-accessibility.json is 35,419 bytes byte-exact (predicted sha8 e64b18e1), 2 intermediate lessons / 4 widgets,
  all provider-free: fe-a11y-semantics 1757/1782, fe-a11y-testing 1691/1725 (prose/raw, both methods over the 1600
  floor; raw exceeds prose by the heading/bullet marker count, prose is the binding floor). Widget pairs match the
  plan: fe-a11y-semantics = mutator + sandbox, fe-a11y-testing = trade-off + sandbox. The **tabbable mutator** is
  3/6 broken and 6/6 fixed (ignores disabled + treats negative tabindex as tabbable; T2/T5 isolate disabled, T3 the
  tabindex rule). Two key=value labs are order-invariant over all 24/120 permutations with named guards, no dead
  keys and all verdicts reachable: the **contrast-ratio lab** (WCAG relative luminance, 0.03928 threshold / 2.4
  exponent; FAIL / AA PASS / AAA PASS; reproduces fe12's blue-700 6.70:1, blue-500 3.68:1, black-on-white 21:1) and
  the **audit coverage/gate lab** (a declared integer model: autoEff=min(auto,issues), manualOnly=issues-autoEff,
  remaining=max(0,issues-fixed); GATE FAILS / BLIND SPOT / PASS WITH DEBT / CLEAN). The audit-workflow trade-off has
  4 unique options, metrics 1-10, requireJustification. Prereqs probed live: fe-perf-measurement (fe21),
  fe-html-semantics (fe00), fe-e2e (fe20); within-module chain fe-a11y-semantics -> fe-a11y-testing. The widgets
  simulate the a11y mental models in plain JS — the site does not run axe or a real screen reader; the contrast lab
  is exact WCAG arithmetic, the coverage lab a declared model. No JS engine in the sandbox, so behavior was verified
  by faithful Python ports (real JS execution is the owner's vitest widgetAudit gate). fe22 shares fe20/fe21's phase
  band (Quality & Production), so no trackMap edit and no test pin changed. Census 64 modules / 234 lessons /
  480 widgets. Next: fe23-security.
- **frontend fe23-security (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **12 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23) = 37 lessons / 74 widgets.
  fe23-security.json is 39,599 bytes byte-exact (predicted sha8 b82e1549), 2 lessons / 4 widgets, all provider-free:
  fe-browser-security 2055/2097 (advanced, both methods over 2000), fe-security-headers 1845/1896 (intermediate,
  both over 1600). Widget pairs match the plan: fe-browser-security = mutator + trade-off, fe-security-headers =
  sandbox + mutator. Two mutators are 3/6 broken and 6/6 fixed under real learnerRuntime semantics: **linkHref**
  (case-sensitive anchored one-scheme denylist misses mixed case + a leading space and lets data: through; T3/T4
  isolate normalization, T5 the denylist) and **corsHeaders** (substring origin match admits evilexample.com and
  app.example.com.evil.io with credentials; scheme unchecked so http qualifies; T3/T4 isolate substring, T5 scheme).
  The **preflight-cost lab** (6 keys) is order-invariant over all 720 permutations with named guards, garbage->full
  defaults, 0 dead keys under the audit perturbation, and all 4 verdicts reachable (SIMPLE PATH / PREFLIGHT EVERY
  CALL / PREFLIGHT HEAVY / CACHE WORKING); text/plain is a simple content type, a custom auth header forces a
  preflight, and maxage=600 turns 1000 preflights/hour (80000 ms) into 6 (480 ms). A prototype-chain hazard was
  caught pre-ship: 'k in cfg' matches inherited keys (constructor=x crashed the first draft); the shipped parser
  uses an explicit whitelist. The CSRF-defense trade-off has 4 unique options, metrics 1-10, requireJustification.
  Prereqs probed live: fe-a11y-testing (fe22), be-vulnerabilities (m12), be-owasp/be-cors-csp (m16), be-nginx-tls
  (m15); within-module chain fe-browser-security -> fe-security-headers. Marker parity is set-based in
  contentValidation.test.ts (read this turn), so the mutator-before-sandbox prose order in fe-security-headers is
  valid. The widgets model the browser's decision procedures in plain JS — the site does not run a real browser
  CORS/CSP engine; the preflight lab is a declared cost model. The worker recycled mid-turn; MD1/MD2/PF were
  re-declared and sha8-matched (dfe85c5f / 4a03a181 / 3b0f43e5) and the full battery re-passed before writing.
  fe23 shares fe20-fe22's phase band (Quality & Production), so no trackMap edit and no test pin changed.
  Census 65 modules / 236 lessons / 484 widgets. Next: fe24-deployment.
- **frontend fe24-deployment (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **13 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23, fe24) = 39 lessons / 78 widgets.
  fe24-deployment.json is 39,604 bytes byte-exact (predicted sha8 93cf9fa1), 2 lessons / 4 widgets, all provider-free:
  fe-deploy-static 1481/1514 (beginner, both methods over 1200), fe-deploy-platforms 1773/1818 (intermediate, both over 1600).
  Widget pairs match the plan: fe-deploy-static = trade-off + context-diagram, fe-deploy-platforms = trade-off + sandbox.
  The **edge cache-economics lab** (5 keys) is order-invariant over all 120 permutations with named guards, garbage->full
  defaults (incl. prototype keys), 0 dead keys, all 4 verdicts reachable (ORIGIN OVERLOAD / CACHE MISS HEAVY / EDGE DOMINANT /
  BALANCED); defaults compute 15 origin rps, concurrency 2 vs 4, 21 ms avg vs 135 cold, 114 ms saved. The **request-path flow
  diagram** 8n/8e passes every ported DiagramSchema rule (exact file -> headers -> 200; asset miss -> real 404; page miss ->
  SPA fallback; both decisions 2 branches). Both trade-offs 4 unique options, metrics 1-10, requireJustification. Prereqs
  probed live: fe-security-headers (fe23), be-hosting (m00), be-http-caching (m15), sd-edge (sd01); within-module chain
  fe-deploy-static -> fe-deploy-platforms. Marker parity set-equal; markdown ASCII-only, zero double quotes/backslashes/backticks.
  Every prose number computed; 6 positive dry-run probes empty-diff, negative control absent. Pre-ship catches: a stray
  non-ASCII word and an impugnity/impunity typo fixed before writing; MD2 gained a real origin-shield section for margin.
  **Paired deploy hardening shipped the same turn:** public/assets/404.html (real 404s for missing hashed chunks without
  disabling the SPA fallback), public/_headers (! resets: no-cache shell, immutable /assets/*, 404.html and unhashed
  /pyodide/* stay no-cache; 18 probe paths, zero joined-value corruption), and a loop-guarded vite:preloadError one-shot
  reload in src/main.tsx (7/7 guard scenarios pass). The lab is a declared capacity model, not a measurement. fe24 shares
  fe20-fe23's phase band; no trackMap edit, no test pin changed. Census 66 modules / 238 lessons / 488 widgets. Next: fe25-pwa.
- **frontend fe25-pwa (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **14 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23, fe24, fe25) = 41 lessons / 82 widgets.
  fe25-pwa.json is 43,368 bytes byte-exact (predicted sha8 20e8e498), 2 lessons / 4 widgets, all provider-free:
  fe-pwa 1711/1741 (intermediate, both methods over 1600), fe-service-workers 2177/2221 (advanced, both over 2000).
  Widget pairs match the plan: fe-pwa = context-diagram + trade-off, fe-service-workers = sandbox + context-diagram.
  The **caching-strategy lab** (7 keys: strategy/cached/fresh/online/reqs/static/netms) is order-invariant over all
  5040 permutations with named guards, garbage->full defaults (incl. prototype keys via explicit whitelist), 0 dead
  keys, all 5 verdicts reachable (OFFLINE BREAKAGE / STALE HEAVY / NETWORK HEAVY / CACHE DOMINANT / BALANCED); defaults
  60 req/min split 42 static / 18 api, swr stale -> 42 hits / 18 blocking net / 42 bg / 42 stale / avg 93 ms -> STALE
  HEAVY; fresh=yes -> BALANCED; static=100 fresh=yes -> CACHE DOMINANT; network-first -> NETWORK HEAVY; offline
  uncached -> OFFLINE BREAKAGE. The **PWA capability architecture diagram** (8n/7e) and the **lifecycle flow diagram**
  (8n/8e, acyclic, input+output, Old tabs open? decision 2 branches) both pass every ported DiagramSchema rule. The
  shape trade-off has 4 unique options, metrics 1-10, requireJustification. Prereqs probed live: fe-deploy-platforms
  (fe24), be-http-caching (m15); within-module chain fe-pwa -> fe-service-workers. Marker parity set-equal; markdown
  ASCII-only, zero double quotes/backslashes/backticks. Every prose number computed; 4 positive dry-run probes
  empty-diff, negative control absent. The worker recycled mid-turn; MD1/MD2/PF re-declared and sha8-matched
  (ffdea8f0 / 85fd55b7 / 34e308df), full battery re-passed. MD1 gained three real sections (install walkthrough,
  borrowed storage, verification), MD2 three (routing table, navigation fallback, ephemerality) for margin, not
  padding. The lab is a declared model, not a browser measurement; the prose says so. Pairs with the installable-PWA
  polish already shipped. fe25 shares fe20-fe24's phase band; no trackMap edit, no test pin changed. Census 67 modules /
  240 lessons / 492 widgets. Next: fe26-cross-platform.
- **frontend fe26-cross-platform (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **15 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23, fe24, fe25, fe26) = 43 lessons / 86 widgets.
  fe26-cross-platform.json is 40,365 bytes byte-exact (predicted sha8 261634ae), 2 lessons / 4 widgets, all provider-free:
  fe-mobile 1786/1801, fe-desktop 1677/1691 (intermediate, both methods over 1600). Widget pairs match the plan:
  fe-mobile = trade-off + context-diagram, fe-desktop = trade-off + sandbox. The **runtime-economics lab** (6 keys
  runtime/users/mbps/updates/appkb/cdn) is order-invariant over all 720 permutations with named guards, garbage->full
  defaults (incl. prototype keys via explicit whitelist), 0 dead keys, all 4 verdicts reachable (SLOW INSTALL / EGRESS
  HEAVY / LEAN SHIP / BUNDLED BROWSER); defaults Electron 86000 KB / 35 s / 410 GB wave / 1640 GB yr / 131.22 USD vs
  Tauri 10000 KB / 4 s / 190 GB yr / 15.25 USD (ratio 8.6). The **one-tap flow diagram** 7n/7e passes every ported
  DiagramSchema rule (acyclic, input+output, Crosses how? decision 2 branches). Both trade-offs 4 unique options,
  metrics 1-10, requireJustification. Prereqs probed live: fe-service-workers/fe-pwa (fe25), fe-react-components (fe10),
  fe-browser-security (fe23); within-module chain fe-mobile -> fe-desktop. Marker parity set-equal; markdown ASCII-only,
  zero double quotes/backslashes/backticks. Both lessons gained real sections for floor margin, not padding. The lab is a
  declared model, not a measurement. fe26 shares fe20-fe25's phase band; no trackMap edit, no test pin changed.
  **Same turn:** m05 be-frontend-basics gained a byte-preserving html-preview via scoped surgery (the file uses bespoke
  inline short arrays that no standard serializer round-trips, so add-track-previews correctly refuses to reformat it;
  the surgery appends the markdown section, inserts the widget at the unique widgets-close anchor and bumps the version,
  verified to reverse to the original byte-for-byte; 15,203 -> 17,187 bytes). **Widget mobile/light-dark audit completed**
  for all six widgets (HtmlPreview, ContextDiagram, TradeOff, Mutator, Sandbox, SocraticChat): chrome uses theme tokens +
  dark: variants; mobile stacks panes, swaps Monaco for 16px textareas, wraps button rows; the dark editor/terminal
  surfaces and the light HTML iframe/preview documents are deliberate theme-invariant choices, not bugs. Census 68
  modules / 242 lessons / 502 widgets. Next: fe30-ai-frontend.
- **frontend fe30-ai-frontend (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **16 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23, fe24, fe25, fe26, fe30) = 45 lessons / 90 widgets.
  fe30-ai-frontend.json is 38,653 bytes byte-exact (predicted sha8 049b8b5f), 2 intermediate lessons / 4 widgets, all provider-free:
  fe-ai-workflows 1757/1773, fe-ai-features 1688/1705 (prose/raw, both methods over 1600). Widget pairs match the plan:
  fe-ai-workflows = trade-off + sandbox, fe-ai-features = context-diagram + sandbox. Two key=value labs are order-invariant over all
  720 permutations each with named guards, garbage->full defaults (incl. prototype keys via explicit whitelist), 0 dead keys under the
  audit +1 perturbation, all 4 verdicts reachable each: the **AI review-budget lab** (tasks/manual/gen/review/escape/fix; REVIEW TOO SLOW /
  TRUST TRAP / LOW-STAKES ONLY / REVIEW WINS; defaults 1800 manual / 800 reviewed / 1000 saved / 6 escapes / 1020 unreviewed -> REVIEW WINS)
  and the **streaming UX lab** (tokens/tps/ttft/flush/paint/abort; CANCELLED EARLY / PAINT STORM / LAGGY BATCHES / SMOOTH STREAM; defaults
  10600 ms / 4 per flush / 100 batched paints 200 ms / 400 per-token paints 800 ms -> SMOOTH STREAM). Both use the fe26 char-scanner +
  String.fromCharCode(10) join, zero backslashes/double quotes. The **one-streamed-answer flow diagram** 8n/8e passes every ported
  DiagramSchema rule (acyclic, input+output, Tool call? decision 2 branches, connected). The AI-adoption trade-off has 4 unique options,
  metrics 1-10, requireJustification. Prereqs probed live: fe-desktop (fe26), be-llm-basics/be-prompting/be-ai-tools (m30), be-refactoring (m03),
  be-providers (m31), be-mcp/be-agents (m32); within-module chain fe-ai-workflows -> fe-ai-features. Marker parity set-equal; markdown
  ASCII-only, zero double quotes/backslashes/backticks. Both labs are declared models, not measurements; model output framed as untrusted
  input (pointer to fe-browser-security). The worker recycled mid-turn; MD1/MD2/PF1/PF2 re-declared and MD1/MD2 sha8-matched
  (f901b264 / 7d010997) before assembly. fe-ai-features gained a real Regenerate/edit/answer-as-draft section for margin, not padding.
  fe30 lands in the AI-Assisted Frontend phase (band 3, label already in PHASE_LABELS); no trackMap edit, no test pin changed.
  Census 69 modules / 244 lessons / 506 widgets. Next: fe40-projects.
- **frontend fe40-projects (promoted 2027-01-02) — current frontend status:** the frontend
  track is now **17 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23, fe24, fe25, fe26, fe30, fe40) = 49 lessons / 98 widgets.
  fe40-projects.json is 80,083 bytes byte-exact (predicted sha8 296b6f32), 4 lessons / 8 widgets, all provider-free:
  fe-proj-dashboard 1677/1710 (intermediate), fe-proj-storefront 2060/2105, fe-proj-realtime 2052/2104, fe-proj-capstone 2050/2101
  (advanced) - prose/raw, all >= floor under BOTH count methods. Widget pairs match the plan: dashboard/storefront/capstone =
  mutator + trade-off, realtime = context-diagram + trade-off. **Every lesson carries a 100-point rubric** (passScore 60;
  correctness 40 as round(40 x gates/12) + four manual categories) and a companion brief under _drafts/frontend/projects/
  f1-dashboard.md .. f4-capstone.md (6 milestones, 12 gates, 6 drills each). 3 mutators broken 3/6 and fix 6/6 under real
  learnerRuntime semantics: **selectRows** (case-sensitive filter + in-place input sort; last two tests check input order),
  **cartTotal** (ignores qty + per-line float drift; 0.1+0.2 != 0.3), **gateRun** (only LCP + passes on missing metric; fail closed).
  The **One optimistic edit** flow diagram 8n/7e passes every ported DiagramSchema rule (acyclic, input+output, Ack ok? decision
  2 branches, connected). 4 trade-offs each 4 unique options, metrics 1-10, requireJustification. Prereqs probed live (fe ids from
  promoted plan lessons; be-realtime from m19 per the live word-audit census); chain dashboard -> storefront -> realtime -> capstone.
  Marker parity set-equal; markdown ASCII-only, zero double quotes/backslashes/backticks. The worker recycled mid-turn; all four
  markdowns re-declared self-contained and sha8-matched (efbbecee / e797fc71 / 37f44e47 / 0f6f0390) before re-assembly. Lessons gained
  real sections for margin, not padding. fe40 lands in band 4 (Projects), label already in PHASE_LABELS.frontend; no trackMap edit,
  no test pin changed. Census 70 modules / 248 lessons / 514 widgets. Next: fe50-mastery closes the frontend track.
- **frontend fe50-mastery (promoted 2027-01-02) — FRONTEND TRACK COMPLETE:** the frontend
  track is now **18 of 18 modules live** (fe00, fe01, fe02, fe10, fe11, fe12, fe13, fe14, fe20, fe21, fe22, fe23, fe24, fe25, fe26, fe30, fe40, fe50) = 52 lessons / 104 widgets.
  fe50-mastery.json is 55,818 bytes byte-exact (predicted sha8 2f96340d), 3 lessons / 6 widgets, all provider-free OFFLINE:
  fe-review-core 1677/1720 (intermediate), fe-interview-frontend 2073/2126, fe-interview-machine-coding 2061/2106 (advanced) -
  prose/raw, all >= floor under BOTH count methods. Widget pairs match the plan: review-core = socratic-chat + mutator,
  interview-frontend = socratic-chat + trade-off, machine-coding = mutator + socratic-chat. **3 socratic widgets with real authored
  offline banks** (challenge mid 15 min 8q over the six core areas; interview senior 45 min maxQuestions 6 with six system/design
  prompts + model answers; interview mid 30 min maxQuestions 5 with five machine-coding prompts) - all pass the ported schema rules
  (mode/difficulty enums, timeLimit > 0, maxQuestions <= 10, non-empty question/modelAnswer pairs, interview topics present).
  **2 mutators broken 3/6 and fix 6/6** under real learnerRuntime semantics: **chunk** (while arr.length >= size drops the
  non-dividing tail + splice mutates the caller's array; tests 2/4 isolate the tail, test 5 the mutation via an IIFE checking
  a.length after the call) and **matchSuggestions** (case-sensitive startsWith + no limit cap; test 2 isolates casing, tests 3/5
  the cap). **1 trade-off** (one architecture for marketing + dashboard + docs, one team of twelve; SPA CSR / SSR meta per-route /
  islands / split apps) 4 unique options, metrics 1-10, requireJustification. Prereq fe-proj-capstone probed live by empty-diff;
  chain fe-review-core -> fe-interview-frontend -> fe-interview-machine-coding. Marker parity set-equal; markdown ASCII-only, zero
  double quotes/backslashes/backticks. Every prose number computed (Leitner 1+3+7+16+35 = 62; 3x60 = 180; 45/6 = 7.5; 200x3 = 600 KB;
  200x150 = 30000 KB = 29.3 MB vs 8x150 = 1200 KB = 1.17 MB; 2400 vs 180 nodes = 13.3x; 2+3+10+10+5 = 30; 8 keystrokes; 2000/200 = 10;
  50x20x12 = 12000; race B 250 vs A 400). 5 positive dry-run probes empty-diff; negative control absent. Pre-ship catch: the first
  chunk port copied the input list and hid the mutation bug (4/6); the corrected port mutates in place exactly like splice. Lessons
  gained real sections for margin, not padding. fe50 lands in band 5 (Mastery), label already in PHASE_LABELS.frontend; no trackMap
  edit, no test pin changed. Census 71 modules / 251 lessons / 520 widgets. Next authoring work: the drafted tracks
  (computer-science / react / fullstack / spring-boot / ai-productivity / dsa / devops).
- **OWNER DECISION 2027-01-02 — authoring queue re-ordered:** React first, then DSA, then Spring/Spring Boot, then
  Computer Science; the remaining drafted tracks (fullstack, ai-productivity, devops) follow. This is the AUTHORING
  order only. `TRACK_ORDER` in graph.ts (the DISPLAY policy: computer-science first as the beginner on-ramp, dsa before
  frontend) was deliberately left untouched — re-ordering the live home page is a separate product decision, not a
  side effect of an authoring queue. Say the word and it is a one-line change.
- **react re00-react-foundations (promoted 2027-01-02) — REACT TRACK STARTED:** react is now **1 of 9 modules live**
  (re00) = 4 lessons / 8 widgets. `src/content/react/` was created this turn. re00-react-foundations.json is **60,472
  bytes byte-exact** (json.dumps indent=2 prediction = disk via get_file_info; predicted sha8 41b94d5c), all provider-free:
  re-jsx-components 1323/1344 (beginner), re-rendering-lists 1278/1300 (beginner), re-composition-patterns 1737/1766
  (intermediate), re-tooling-vite 1320/1341 (beginner) — prose/raw, every lesson >= its floor under BOTH count methods.
  Widget pairs match the plan exactly: jsx = mutator + sandbox, rendering = sandbox + mutator, composition =
  context-diagram + trade-off, tooling = sandbox + context-diagram. **2 mutators broken 3/6 and fix 6/6** under real
  learnerRuntime semantics: **badge** (assigns a default onto the props object + truthiness hides a real zero; tests 2/6
  isolate the zero, test 4 the caller mutation) and **visible** (case-sensitive filter + in-place sort of the caller's
  array; tests 2/5 isolate casing, test 4 inspects the caller's order after the call). **3 key=value labs** order-invariant
  over all 24 permutations each, 6-7 tolerant separator forms identical, garbage -> full defaults (prototype keys safe via
  explicit whitelist), guards reject by name, **0 dead keys**, all verdicts reachable: props/state ownership (PROPS ONLY /
  STATE ONLY / PROPS PLUS STATE / REMOUNTED: STATE RESET), key reconciliation (STATE FOLLOWS THE ITEM / INDEX LOOKS SAFE /
  STATE BLEEDS TO A NEIGHBOUR / NO DRAFT TO TRACK; defaults 3 items -> 4, 3 positions moved, draft misattributed bob -> ada),
  dev-server cost (FAST FEEDBACK / FULL RELOAD TAX / BUNDLED DEV: SLOW START / COLD START ONLY; defaults cold 490 ms, per edit
  60 ms, 10 edits 1090 ms vs bundle-first + no-HMR 1840 / 1990 / 21740 ms = 19.94x). **2 flow diagrams** 7n/7e each pass every
  ported DiagramSchema rule (acyclic, input+output, Deps changed? / Boundary accepts? decisions 2 branches, connected).
  The reuse trade-off has 4 unique options, metrics 1-10, requireJustification. Prereqs probed live by empty-diff:
  fe-react-components + fe-react-state (fe10), fe-bundlers (fe02); within-module chain jsx -> rendering -> composition -> tooling.
  Marker parity set-equal all four; markdown ASCII-only, zero double quotes/backslashes/backticks. Numeric claims computed
  (2^15 = 32768 prop combinations; 6 components x 2 behaviours = 12 call sites). Labs are declared models, not measurements,
  and the prose says so; the site does not execute React itself. Lessons gained real sections for floor margin, not padding.
  **re00..re08 all band into decade 0** (the band comes from the id number, not the display order), so PHASE_LABELS.react
  = {0: 'React Spine'} and TRACK_HIGHLIGHTS.react were added — the only two code edits this turn. Census **72 modules /
  255 lessons / 528 widgets**. Next: re01-hooks.
- **Diagram engine: annotation rails + merge ports (2027-01-02).** `annotationRailIds(nodes, edges)` in
  `src/lib/diagramLayout.ts` classifies a node as an ANNOTATION (not a step) when it has >=1 incident edge, EVERY
  incident edge is `style.dashed`, and it has NO incoming edge. Such nodes are removed from `layoutFlow`'s ranking and
  placed in a left-hand rail (`RAIL_GAP` 96, `RAIL_STACK_GAP` 40), vertically centred on the span of their targets;
  the ranking core is now `layoutFlowRanks` and is untouched. **A diagram with no dashed edges returns an empty rail
  set, so every pre-existing layout is byte-identical** — this is the inertness guarantee, pinned by
  `src/lib/diagramRail.test.ts`. `ContextDiagram.tsx` gained invisible `tl`/`tr` target handles and an `sr` source
  handle on every node shape, a custom `RailEdge` that bends in a dedicated channel at `(railRight + flowLeft)/2`
  (built-in smoothstep bends at the handle midpoint, which drove the vertical straight through Patterns), and merge
  separation: when >1 BUILD edge enters a node the first keeps the top port and the rest take the side port on their
  own side, so two inputs never share one arrowhead stem. A dashed/solid legend renders only when a dashed edge
  exists. Verified by an exact Python port: 22 segments, **0 third-party node crossings**, Patterns/Composites share
  one centre x, min rail gap 96px, order-independent under reversed input. `scripts/fix-design-systems-rail.mjs`
  de-duplicates the three `governs` labels down to one (data-only; aborts unless the rail rule actually holds).
  **Attribution was deliberately NOT hidden** — xyflow asks non-subscribers to keep it and the MIT licence does not
  require removal; this is a live product, not a documentation export.
- **rubric.test.ts now pins THREE graded groups** (8 backend projects, 4 backend capstones, 4 frontend fe40 builds).
  The frontend four are authored inline rather than applied by a script, so they are always present; the assertion
  that no rubric exists outside the known groups is what catches a stray one. This was the third red test in the
  2027-01-02 run (expected 12, received 16).
- **Script ordering trap:** `gen:catalog` must run AFTER every content-mutating script. Running it first and then
  `fix-design-systems-diagram.mjs` left `catalog.gen.ts` stale, which is what produced the two catalogFreshness
  failures. `validate-content.mjs` already detects this — obey its message rather than re-running the fix scripts.
- **React: re02-routing-state LIVE (2027-01-02).** `src/content/react/re02-routing-state.json`, **39,385 bytes
  byte-exact** (prediction = disk; sha8 `f52196fa`), 2 lessons / 4 widgets, provider-free. re-client-routing
  1780/1811 and re-state-management 1708/1737 (prose/raw) both clear the 1600 floor under BOTH methods. Both
  key=value labs use the order-invariant TOKEN scanner from the start: 720/720 permutations, 13/13 tolerant forms,
  garbage -> defaults + note, 8 and 10 named guards, 0 dead keys, all 4 verdicts reachable each. Flow diagram 7n/7e
  passes every ported DiagramSchema rule; trade-off 4 unique options, metrics 1-10, requireJustification. Numbers
  computed first (40x30 = 1200 renders/min, selectors 120, 1080 avoided = 90%, changed=5 -> 600, reference
  equality -> 1200). **Ordering choice disclosed:** re01-hooks is still STAGED (`scripts/promote-re01.mjs`,
  predicted 67,484 bytes), so re02's prerequisites reference only LIVE ids (re-tooling-vite, fe-react-routing,
  fe-react-state, fe-state-management) to keep prerequisite resolution green; add re-custom-hooks once re01 lands.
  re00's three LINE-based labs remain the source of the `reorder changes output` tolerance finding until
  `scripts/fix-re00-lab-scanner.mjs` is run. Census **73 modules / 257 lessons / 532 widgets**; React 2 of 9 live.
- **React: re03-styling-ui LIVE (2027-01-02).** `src/content/react/re03-styling-ui.json`, **59,109 bytes byte-exact**
  (prediction = disk via `get_file_info`; sha8 `c9219de1`), 3 lessons / 6 widgets, provider-free. re-styling-approaches
  1816/1831, re-component-libraries 1689/1705, re-headless-ui 1690/1707 (prose/raw) — every 1600 floor cleared under
  BOTH methods. The class-merge lab uses the TOKEN scanner from the start: 720/720 permutations, 12/12 tolerant
  forms, the audit's single-space reversed probe identical, garbage -> defaults + note, 8 named guards, 0 dead keys,
  all 4 verdicts reachable (NO OVERRIDE / ORDER LUCKY / OVERRIDE LOST / INTENT HONOURED). The disclosure mutator is
  broken 3/6 -> fix 6/6 with each bug isolated (test 1 hidden flag, test 2 expanded state, test 5 both). Both flow
  diagrams 8n/8e pass every ported DiagramSchema rule; both trade-offs 4 unique options, metrics 1-10,
  requireJustification. Numbers computed first (p-4 16px / p-6 24px / p-8 32px, so a lost override delivers exactly
  twice the requested padding; 3x4 = 12 declarations; 60x14 = 840 KB -> 235 KB gzip, 12x14 = 168 KB -> 47 KB).
  **Pre-ship correction disclosed:** the first mutator test set failed 4/6, not 3/6, because test 3 read a whole
  object and duplicated the hidden-flag failure; the test was changed to a partial read, not the code. Same
  live-corpus prerequisite discipline as re02 while re01 stays staged (re-state-management, fe-tailwind,
  fe-design-systems, fe-a11y-semantics); add re-memoization-refs once re01 lands. Census
  **74 modules / 260 lessons / 538 widgets**; React 3 of 9 live (9 lessons / 18 widgets). Next: re04-data-forms.
- **React: re04-data-forms LIVE (2027-01-02).** `src/content/react/re04-data-forms.json`, **58,274 bytes on disk**
  (`get_file_info`), 3 lessons / 6 widgets, provider-free. re-rest-data 1874/1904, re-graphql-clients 1694/1722,
  re-forms-validation 1764/1794 (prose/raw) — every 1600 floor cleared under BOTH methods. Both labs use the TOKEN
  scanner from the start: 720/720 permutations each, the audit's single-space reversed probe identical, 13/13
  tolerant forms, garbage -> defaults + note (prototype keys safe), 6 named guards each, 0 dead keys, all 4 verdicts
  reachable each (CACHE WINS / BURST STAMPEDE / KEY DRIFT / NO FRESH WINDOW; RENDER STORM / CONTROLLED COST /
  VALIDATE TOO EARLY / LEAN FORM). The signupErrors mutator is broken 3/6 -> fix 6/6 (fails 2/4/6): test 2 isolates
  the truthiness bug, test 4 the `<= 18` boundary bug. Flow diagram 8n/8e passes every ported DiagramSchema rule;
  both trade-offs 4 unique options, metrics 1-10, requireJustification. Numbers computed first (12 mounts -> 1
  request with dedupe, 20 remounts at fresh=30 -> 2 refetches, +2 refocus -> 5/min vs 32 uncached = 84% fewer;
  keys=3 -> 15, dedupe=no -> 16, fresh=0 -> 23; 8x120 = 960 input renders/min controlled vs 0 uncontrolled,
  120x3 = 360 rule runs on change vs 2x8x3 = 48 on submit). **Two probe defects fixed before shipping, both in the
  probes not the labs:** appending an override pair does NOT override (the scanner keeps the FIRST occurrence), and
  the verdict-reachability list omitted the default case. **Byte accounting reconciled exactly:** the pre-write
  canonical predicted 58,304 with blank lines between takeaway bullets; the shipped file uses the tight-list house
  style of re02/re03, and 5 gaps x 2 escaped chars x 3 lessons = 30 -> 58,274; word counts identical either way.
  Same live-corpus prerequisite discipline as re02/re03 while re01 stays staged (re-state-management,
  fe-data-fetching, be-http-caching, fe-graphql-clients, be-graphql-depth, fe-react-state, fe-a11y-semantics); add
  re-custom-hooks to re-rest-data once re01 lands. Census **75 modules / 263 lessons / 544 widgets**; React 4 of 9
  live (12 lessons / 24 widgets). Next: re05-types-testing.
- **React: re05-types-testing LIVE (2027-01-02).** `src/content/react/re05-types-testing.json`, **33,911 bytes
  byte-exact** (prediction = disk via `get_file_info`; sha8 `ddd437b6`), 2 lessons / 4 widgets, provider-free.
  re-types-validation 1652/1680, re-testing-react 1659/1694 (prose/raw) — every 1600 floor cleared under BOTH
  methods. The union-exhaustiveness lab uses the TOKEN scanner from the start: 120/120 permutations, the audit's
  single-space reversed probe identical, 13/13 tolerant forms, garbage -> defaults + note (prototype keys safe),
  8 named guards + 2 cross-guards (handled cannot exceed cases; never=yes needs fallback=yes), 0 dead keys, all 4
  verdicts reachable (EXHAUSTIVE / COMPILE CATCHES / DEFAULT MASKS / RUNTIME BLANK). Both mutators broken 3/6 ->
  fix 6/6: parseUser fails 2/3/6 (test 2 truthiness, tests 3/6 unchecked role enum); queryContract fails 2/4/5
  (test 2 get-absent contract, tests 4/5 find-only-reads-first-frame). Trade-off 4 unique options, metrics 1-10,
  requireJustification. Numbers computed first (2^5 x 3 = 96 prop combinations; cases=6 handled=4 events=120 ->
  unhandled 2, coverage 66%, 40/120 transitions/min = a third into an un-designed branch; 240 x 40ms = 9.6s;
  12 x 9s = 108s e2e serial / 27s on 4 shards; 0.98^12 = 78.5% green, one retry -> 99.5%). **Disclosure:**
  re-testing-react was under floor on the first draft (1456/1486) and gained a real section on testing the
  design-system package versus the app, not padding. Same live-corpus prerequisite discipline as re02/re03/re04
  while re01 stays staged (re-forms-validation, fe-type-checkers, fe-react-state, fe-component-testing, fe-e2e);
  add re-custom-hooks to re-types-validation once re01 lands. Census **76 modules / 265 lessons / 548 widgets**;
  React 5 of 9 live (14 lessons / 28 widgets). Next: re06-frameworks-server.
- **React: re06-frameworks-server LIVE (2027-01-02).** `src/content/react/re06-frameworks-server.json`,
  **41,527 bytes byte-exact** (prediction = disk via `get_file_info`; sha8 `1515e735`), 2 **advanced** lessons /
  4 widgets, provider-free. re-meta-frameworks 2097/2114, re-server-apis 2051/2067 (prose/raw) — both 2000 floors
  cleared under BOTH methods. Widget pairs exactly as planned: framework-shape trade-off + server-boundary flow
  diagram (8n/8e); render-error flow diagram (8n/7e) + retryPlan mutator. Both diagrams pass every ported
  DiagramSchema rule (acyclic, input+output, the single decision has 2 branches, connected, caps). The mutator is
  broken 3/6 -> fix 6/6, failing 2/4/5: test 2 isolates the missing key bump, tests 4/5 the missing attempt cap;
  the three no-error tests pass in both versions because a healthy tree must never be blocked by the cap.
  Trade-off 4 unique options, metrics 1-10, requireJustification, and the explanation states the metric direction
  (cost/complexity penalties, performance/scalability gains). Numbers computed first (5000 x 90ms = 7.5 min build;
  300 rps x 45ms = 13.5 cores; 95% hit -> 15 rps origin; 800 x 90ms = 72 s; declared 0.4 ms/KB -> 240 KB = 96 ms vs
  30 KB = 12 ms, 8x; 3 x 120ms sequential = 360ms vs 120ms parallel, 3x, vs a 40ms streamed shell; 8 panels: root
  boundary loses 7 healthy panels vs 0 per-panel; 60 remounts/s x 16ms = 960 ms/s = 96% of one core).
  **Disclosures:** both first drafts were under the advanced floor (1594/1608, 1751/1766) and gained real sections
  (islands + per-surface choice; what a fallback must promise + the server-pass portal target), not padding; two
  prose typos fixed pre-ship. No sandbox labs in this module, so the token-scanner question does not arise.
  Same live-corpus prerequisite discipline as re02..re05 while re01 stays staged (re-state-management,
  re-client-routing, fe-rendering-modes, fe-nextjs, fe-meta-landscape, fe-react-state); add re-state-effects to
  re-server-apis once re01 lands. Census **77 modules / 267 lessons / 552 widgets**; React 6 of 9 live
  (16 lessons / 32 widgets). Next: re07-animation-mobile.
- **React: re07-animation-mobile LIVE (2027-01-02).** `src/content/react/re07-animation-mobile.json`,
  **41,517 bytes byte-exact** (prediction = disk via `get_file_info`; sha8 `d39741c7`), 2 lessons / 4 widgets,
  provider-free. re-animation 1730/1751, re-react-native 1785/1808 (prose/raw) — both 1600 floors cleared under
  BOTH methods. Widget pairs exactly as planned: animation-timing sandbox + animation-approach trade-off; one-tap
  JS-to-native-view flow diagram (8n/8e) + runtime trade-off. The lab uses the TOKEN scanner from the start:
  720/720 permutations, the audit's single-space reversed probe identical, 13/13 tolerant forms, garbage ->
  defaults + note (prototype keys safe), 6 named guards, 0 dead keys, all 4 verdicts reachable (DROPPED FRAMES /
  MAIN THREAD BOUND / COMPOSITOR SMOOTH / MOTION REMOVED). The diagram passes every ported DiagramSchema rule
  (acyclic, input+output, the New architecture? decision has 2 branches, connected, caps). Both trade-offs 4 unique
  options, metrics 1-10, requireJustification. Numbers computed first (24 layout items x 1ms = 24ms/frame vs a
  16ms budget at 60Hz; 120Hz budget 8ms; transform 0ms; default 18 frames / 432ms of work for a 300ms tween;
  spring settle declared at 2x nominal = 36 frames / 864ms; 20 x 40ms stagger = 800ms). **Disclosures:** the
  sandbox worker recycled mid-turn and wiped the session; both markdowns were re-declared self-contained and
  count-matched to their verified anchors before assembly, and the file re-matched the predicted bytes exactly.
  re-react-native was under floor on the first draft (1576/1597) and gained a real section on managed versus bare
  workflows (who owns the native project directories; leaving managed is a one-way door), not padding. The lab's
  spring settle constant is disclosed in prose rather than left implicit. Same live-corpus prerequisite discipline
  as re02..re06 while re01 stays staged (re-server-apis, fe-core-web-vitals, fe-a11y-semantics, fe-mobile,
  fe-desktop). Census **78 modules / 269 lessons / 556 widgets**; React 7 of 9 live (18 lessons / 36 widgets).
  Next: re08-mastery, which closes the React track.
- **React: re08-mastery LIVE (2027-01-02) — REACT AUTHORING COMPLETE.** `src/content/react/re08-mastery.json`,
  **42,423 bytes byte-exact** (prediction = disk via `get_file_info`; sha8 `0d9eb736`), 2 **advanced** lessons /
  4 widgets, all provider-free OFFLINE. re-review-retrieval 2023/2069, re-react-interview 2048/2094 (prose/raw)
  — both 2000 floors cleared under BOTH methods. Widget pairs exactly as planned: review = socratic challenge
  bank (8 authored questions across the six core areas, senior, 20 min) + maintenance-strategy trade-off;
  interview = socratic interview bank (6 authored machine-coding prompts with model answers, senior, 45 min,
  maxQuestions 6, topic set) + editHistory mutator. The mutator is broken 3/6 -> fix 6/6, failing tests 4/5/6,
  and the two bugs are INDEPENDENTLY ISOLATED — proven with partial-fix ports: fixing only the set branch
  (clear future) still fails test 6; fixing only the redo branch (push present onto past) still fails tests
  4,5. Both banks pass the ported schema rules, so the offline self-check/self-run forms are real rehearsals.
  Trade-off 4 unique options, metrics 1-10, requireJustification, metric direction stated. Numbers computed
  first (1+3+7+16+35 = 62 with reviews on days 1/4/11/27 inside a 42-day deadline; 8x2.5 = 20 min, 20x42 =
  840 min = 14 h; 3x25 = 75; 5+25+10+5 = 45 and 4+18+5+3 = 30; 6x7.5 = 45; 40+20+20+10+10 = 100; 50x2 = 100 KB
  vs 500x2 = 1000 KB; 60/0.5 = 120 coalesced entries). **Disclosures:** both first drafts were under the
  advanced floor (1760/1799, 1536/1573) and gained real sections, not padding (interleaving + score calibration
  with a miss log; toast-queue clarification, narration, practising alone, derive-do-not-store for
  canUndo/canRedo). No sandbox labs, so the token-scanner question does not arise. Prereqs drawn only from the
  live corpus (re-react-native, re-testing-react, fe-review-core, fe-interview-machine-coding), all probed on
  disk, so the DAG stays green while re01 is unpublished. 4 positive dry-run probes empty-diff; negative
  control absent. Census **79 modules / 271 lessons / 560 widgets**; React **8 of 9 live (20 lessons /
  40 widgets)** — all 24 planned lessons authored; re01-hooks one command from live. Next per the owner's
  queue: **DSA** (dsa00 first).
- **DSA: dsa00-foundations LIVE (2027-01-02) — the DSA track is started.** `src/content/dsa/dsa00-foundations.json`
  (new directory), **36,211 bytes byte-exact** (prediction = disk via `get_file_info`; predicted sha8 `3c756ceb`),
  2 lessons / 4 widgets, provider-free. dsa-what-why **beginner 1413 prose / 1428 raw** (floor 1200);
  dsa-complexity **intermediate 1702 / 1721** (floor 1600) — both cleared under BOTH methods. Widget pairs exactly
  as the plan specifies: what-why = 6n/6e flow diagram (operations -> ADT -> index-by-position decision -> array
  or linked list -> cost) + a 4-option structure trade-off; complexity = growth-and-amortization sandbox + a
  3-option time-vs-space trade-off. The diagram passes every ported DiagramSchema rule (acyclic, input+output,
  the single decision has 2 branches, connected, caps); both trade-offs have unique options, metrics 1-10,
  requireJustification, and state the metric direction. The lab uses the TOKEN scanner from the start (so it
  cannot reproduce re00's line-based tolerance finding): **720/720 permutations identical**, the audit's
  single-space reversed probe identical, **13/13** tolerant separator forms, garbage -> full defaults + note
  (prototype keys safe via an explicit whitelist), **14 named guards** (including the cross-guards exponential
  n<=60 and factorial n<=20, applied AFTER parsing so order cannot matter), **0 dead keys**, all four verdicts
  reachable (SCALES / COPY TRAP / OVER BUDGET / SCALING RISK), and the whole ladder constant..factorial computes
  with BigInt. Numbers computed first (10,000 jobs: 200 front removals x 9,999 shifts = 1,999,800 moves/s;
  5,000 lookups x 5,000 avg comparisons = 25,000,000/s; total 26,999,800 vs a hybrid's 5,400 = ~5,000x; a tuned
  array halves the constant to 13,499,900, still ~2,500x. 1,000 appends: doubling copies 1,023 (1.023/push,
  always < 2n) vs plus-one 499,500 (499.5/push), 488x. n = 1e6: n log n = 20,000,000 ops = 0.2 s vs n^2 = 1e12 =
  10,000 s = 2.78 h at a declared 1e8 ops/s; 2^60 ~ 365 years; 20! ~ 771 years; log2(7) = 2.807; insertion vs
  merge crossover 8 -> 16/24, 16 -> 64/64, 32 -> 256/160; 512 MB container - 460 MB live = 52 MB headroom vs an
  80 MB hash set). **Disclosures:** both first drafts were under floor (1140/1153 and 1292/1309) and gained real
  sections, not padding (the six deciding operations + write-the-workload-sentence-first; the growth ladder on
  sight + recursion-stack space + when the constants decide). Escape census before writing proved the file
  contains only `\n` and one `\\` (the lab's `/[\s,]+/`), zero non-ASCII and zero double quotes inside any value,
  which is why the direct write was safe; 5 positive dry-run probes empty-diff, negative control absent.
  Prereqs use only live ids (be-complexity, be-latency from m04, confirmed against the generated catalog, plus
  the within-module chain). `TRACK_HIGHLIGHTS.dsa` added so the home card shows curated pillars, not an
  alphabetical tag fallback. Census **80 modules / 273 lessons / 564 widgets**; DSA 1 of 10 (2 lessons /
  4 widgets). Next: dsa01-linear-structures.
- **DSA: dsa01-linear-structures LIVE (2027-01-02).** `src/content/dsa/dsa01-linear-structures.json`,
  **68,427 bytes on disk**, 4 intermediate lessons / 8 widgets, provider-free, widget pairs exactly as the plan
  specifies. Prose/raw: dsa-arrays **1694/1709**, dsa-linked-lists **1680/1696**, dsa-stacks-queues **1648/1665**,
  dsa-hash-tables **1661/1678** — all clear the 1600 floor under BOTH methods. Three labs use the TOKEN scanner
  from the start: **120/120 permutations identical each**, **13/13** tolerant separator forms, the audit's
  single-space reversed probe identical, **18 named-guard cases** fall back to the declared default, structural
  noise never throws, **0 dead keys** under the audit's own perturbation AND under a stricter check that ignores
  the echoed config line, and all four verdicts reachable per lab (arrays OVER BUDGET / CONCAT TRAP /
  SHIFT DOMINATED / LINEAR ENOUGH; queues QUEUE FULL / LOSING DATA / SHIFT TAX / CONSTANT TIME; hash ONE BUCKET /
  PROBE EXPLOSION / RESIZE DUE / HEALTHY). Two mutators **broken 3/6 -> fix 6/6**: `makeBag` (plus-one growth +
  an index that reads one past; each bug isolated by a partial-fix port) and `middleValue` (fast stride; a
  partial fix that loosens the loop guard throws on odd lengths, so the guard is pinned by the tests). The 8n/7e
  reversal flow passes every ported DiagramSchema rule; both trade-offs have 4 unique options, metrics 1-10,
  requireJustification and a stated metric direction. Numbers computed first (1,019,900 shifts at n=5000 with
  200 front inserts; string term 4,004,000 vs 8,000 = 500.5x; 999,000 moves for 1000 dequeues at depth 1000 vs
  2000 ring ops; 125 wraps; chain 1.375 comparisons at load 0.75 vs linear 4.0, 20.0 at 0.95, 375.5 with a
  degenerate hash; 13,750 vs 40,000 vs 3,755,000 comparisons per 10,000 lookups). **Disclosures:** all four first
  drafts were under floor (1239/1033/967/1047 prose) and gained real sections, not padding (capacity reservation
  and the memory bill, a worked compaction, boundary tests; list helpers, a worked three-node reversal, the
  cycle-entry derivation, pointer tests, the per-node memory model; a worked monotonic pass, ring sizing and full
  policies, two-stack queues, order-and-wrap tests, deque window maximum; a worked probe sequence, hash
  distribution testing, tombstone rebuilds, the key equality/mutability contract, the open-addressing memory
  model). **Byte accounting:** the indent=2 prediction was 68,729 and the disk is 68,427; the 302-byte difference
  is exactly the four `tags` plus four `prerequisites` arrays written inline in house style instead of expanded,
  verified analytically at the real nesting depth (56+47+56+56 + 20+20+20+29 = 302). Whitespace inside a JSON
  array is not semantic, so `JSON.parse` and the catalog fingerprint are unaffected. Escape census before
  writing: zero double quotes inside any value, 543 newlines and 3 literal backslashes (one `/[\s,]+/` per lab),
  zero non-ASCII. 4 positive dry-run probes empty-diff (module id, the escaped regex seam, the broken-code seam,
  the EOF explanation tail). Prereqs use only live ids (dsa-complexity, the within-module chain, be-indexes from
  m11). Census **81 modules / 277 lessons / 572 widgets**; DSA 2 of 10 (6 lessons / 12 widgets). Next:
  dsa02-sorting-searching.
- **DSA: dsa02-sorting-searching LIVE (2027-01-02).** `src/content/dsa/dsa02-sorting-searching.json`,
  **35,804 bytes byte-exact** (prediction = disk via `get_file_info`; predicted sha8 `b13abc53`), 2 intermediate
  lessons / 4 widgets, provider-free, widget pairs exactly as the plan specifies. dsa-sorting **1670 prose /
  1687 raw**; dsa-searching **1734 / 1753** — both clear the 1600 floor under BOTH methods. Sorting = a
  comparison-count sandbox (six algorithms, stability, the pivot cliff) + a 4-option stability trade-off;
  searching = a crossover-and-answer-space sandbox + a lowerBound mutator. Both labs use the TOKEN scanner from
  the start: **720/720 permutations identical each**, the audit's single-space reversed probe identical,
  whitespace/comma separator forms identical, garbage-safe (prototype keys via an explicit whitelist), **0 dead
  keys** under the audit's perturbation+removal, all four verdicts reachable each (sort GOOD FIT / QUADRATIC TRAP
  / OVER BUDGET / WRONG TOOL; search BINARY WINS / JUST SCAN / SORT ONCE / OVER BUDGET). The `lowerBound` mutator
  is **broken 3/6 -> fix 6/6** (fails tests 1,2,3): fixing only the right edge (`hi = length`) still fails 1,2
  (isolates the `<=` vs `<` comparison bug); fixing only the comparison still fails 3 (isolates the
  `length - 1` vs `length` right-edge bug) — verified with partial-fix ports. The trade-off has 4 unique options,
  metrics 1-10, requireJustification, stated metric direction. Numbers computed first (n=1000: bubble/selection
  499,500 vs merge 10,000 ~50x, insertion random 250,000 / sorted 999, quick median3 13,900, heap 20,000; n=1e6:
  merge 20,000,000 = 0.2 s vs bubble 499,999,500,000 ~5000 s = 83 min at a declared 1e8 ops/s; insertion-vs-merge
  crossover 8->16/24, 16->64/64, 32->256/160; search n=10000 lg=14, one query 14 vs 5000, unsorted one query sort
  140,000+14 vs 5000; answer space cap=1000 check=50 -> 500 vs 50,000 = 100x, cap=1e6 -> 20 checks vs 1e6 =
  50,000x; worked bound 1 3 3 3 5 7 target 3 -> lower 1 upper 4 count 3; worked answer piles 3 6 7 11 hours 8 ->
  speed 4; trade-off 500,000 records lg=19 -> merge 9,500,000 / quick 13,205,000 / heap 19,000,000, 2 MB buffer
  fits 8 MB headroom). **Disclosures:** dsa-searching's first draft was under floor (1419/1436) and gained two
  real worked sections (a bound by hand, an answer search), not padding. No diagram in this module, so the
  DiagramSchema port is not exercised. Escape census before writing: exactly two double-backslashes (the two
  regex `\s`), ASCII-only, no escaped double quotes; positive seam dry-run empty-diff, negative control absent.
  Prereqs use only live ids (dsa-hash-tables, dsa-arrays from dsa01, plus the within-module chain). Census
  **82 modules / 279 lessons / 576 widgets**; DSA 3 of 10 (8 lessons / 16 widgets). Next: dsa03-trees-heaps.
- **DSA: dsa03-trees-heaps LIVE (2027-01-02).** `src/content/dsa/dsa03-trees-heaps.json`,
  **61,761 bytes byte-exact** (prediction = disk via `get_file_info`; predicted sha8 `32a836e0`), 3 **advanced**
  lessons / 6 widgets, provider-free, widget pairs exactly as the plan specifies — the first advanced module in
  the DSA track. dsa-trees **2193 prose / 2211 raw**; dsa-bst-balanced **2122 / 2141**; dsa-heaps **2105 / 2125**
  — all clear the 2000 floor under BOTH methods. Trees = an 8n/10e traversal-choice flow + a height/width
  sandbox; BST = an `isBST` mutator + a 4-option ordered-index trade-off; heaps = a build/top-k sandbox + a
  4-option priority-queue trade-off. Both labs use the TOKEN scanner from the start: **120/120 permutations
  identical each**, 13/13 tolerant separator forms, the audit's single-space reversed probe identical, 24 garbage
  inputs never throw and always emit a verdict, 6 named guards per lab, **0 dead keys** under perturbation AND
  removal from a NON-default config, all four verdicts reachable each (trees GOOD FIT / OVERFLOW RISK / OVER
  BUDGET / QUEUE HEAVY; heaps GOOD FIT / BUILD WITH HEAPIFY / USE K-HEAP / OVER BUDGET). The `isBST` mutator is
  **broken 3/6 -> fix 6/6** (fails tests 4,5,6): restoring only the ancestor bounds still fails test 6 (isolates
  the `<` vs `<=` lower-bound bug); restoring only the non-strict comparison still fails 4,5,6 (isolates the
  dropped-interval bug) — verified with partial-fix ports. The flow passes every ported DiagramSchema rule
  (acyclic, connected, input+output, both decisions >=2 branches, labels <=20, edge labels <=15, exactly at the
  10-edge cap). Both trade-offs: 4 unique options, metrics 1-10, requireJustification, stated metric direction.
  Numbers computed first (complete tree height 9 at n=1023 and width 512; widths 34,465 at n=100k and 475,713 at
  n=1M; chain frames 20000 > the declared 10000 ceiling; BST chain avg 500,000 vs 20 comparisons at n=1e6 =
  25,000x; AVL worst height ~28 at n=1e6; B+ fanout 8192/16 = 512, 4 levels for 1e9 rows vs ~30 binary visits;
  heapify 2n = 200,000 vs the exact insert sum 1,468,946 at n=100k = 7.34x, 17,951,445 vs 2,000,000 at n=1e6;
  the identity `(n+1)L - 2^(L+1) + 2` checked against a direct sum for n=1..299; k-way merge 14M vs ~50M
  sequential). Both worked heap traces replayed by simulation: inserts 5,3,8,1 -> [1,3,8,5], extract returns 1
  leaving [3,5,8]; heapify [5,3,8,1,4] -> [1,3,8,5,4] in 3 swaps / 6 comparisons against the 2n=10 bound.
  **Disclosures:** all three first drafts were under the advanced floor (1887/1706/1657 prose) and each gained
  real sections, not padding (full/complete/perfect/balanced as four distinct words and subtree-size
  augmentation; a worked rotation, duplicate-key policies, the per-mutation balance cost; a worked heap, a
  worked heapify, k-way merge). Two prose numbers were corrected after the port contradicted them: the
  complete-tree queue width at n=100k is 34,465 (not 50,000) and at n=1M is 475,713 (not ~500,000) — a perfect
  tree's last level is half the nodes, a merely complete tree's is not. **Two probe defects were fixed in the
  probes, not the labs:** removing a key from a *default* config is a no-op by design, and appending an override
  after the default token does not override because the scanner keeps the first occurrence. Escape census
  before writing: zero double quotes inside any value, one literal backslash per lab (the two `/[\s,]+/`),
  ASCII-only. 6 positive dry-run probes empty-diff (module id, the escaped regex seam, the mutator broken line,
  the last testCase, the heap identity line, the EOF takeaway tail). Prereqs use only live ids probed by
  empty-diff (dsa-searching from dsa02; dsa-stacks-queues and dsa-arrays from dsa01; be-indexes from m11; plus
  the within-module chain). Census **83 modules / 282 lessons / 582 widgets**; DSA 4 of 10 (11 lessons /
  22 widgets). Next: dsa04-graphs.
- **DSA: dsa04-graphs LIVE (2027-01-02).** `src/content/dsa/dsa04-graphs.json`, **63,795 bytes byte-exact**
  (pre-write prediction = disk via `get_file_info`), 3 **advanced** lessons / 6 widgets, provider-free, widget
  pairs exactly as the plan specifies. dsa-graph-traversal **2150 prose / 2169 raw** (markdown sha8 `675791d3`);
  dsa-shortest-path **2081 / 2102** (`4105cb80`); dsa-mst-unionfind **2124 / 2145** (`d4d764b2`) — all clear the
  2000 floor under BOTH methods. Traversal = an 8n/8e traversal-choice flow + a representation/traversal cost
  sandbox; shortest path = a selection/cost sandbox + a 4-option routing trade-off; MST = an MST/union-find cost
  sandbox + a `kruskalCost` mutator. All three labs use the TOKEN scanner from the start: **5040/5040, 5040/5040
  and 720/720 permutations identical**, 13/13 tolerant separator forms each, the audit's single-space reversed
  probe identical, 30 garbage inputs never throw and always emit a verdict, every guard fires by name,
  **0 dead keys** under the audit's own perturbation+removal, all four verdicts reachable per lab (traversal
  GOOD FIT / MATRIX WASTE / WRONG TOOL / OVER BUDGET; shortest path GOOD FIT / WRONG TOOL / OVER BUDGET /
  USE A HEAP; MST GOOD FIT / USE PRIM / FIX UNION-FIND / OVER BUDGET). The `kruskalCost` mutator is
  **broken 3/6 -> fix 6/6** (fails tests 2,3,5) with both bugs INDEPENDENTLY ISOLATED by partial-fix ports:
  fixing only `find` still fails 3 and 5 (the comparator bug); fixing only the comparator still fails 2 (the
  one-level `find` bug). The flow passes every ported DiagramSchema rule; the trade-off carries 4 unique
  options, metrics 1-10 and requireJustification with the metric direction stated. Numbers computed first
  (list 9,000 slots vs 1,000,000 matrix cells at n=1000/m=4000 = 111x; average degree 8; list work 17,000 vs
  matrix 1,001,000; complete graph 499,500 edges equalises both at 1,000,000; Dijkstra heap 840,000 vs array
  100,000,000 = 119x and Bellman-Ford 500,000,000 = 595x at n=10k/m=50k; A* at 20% focus 168,000; routing
  trade-off at n=200k/m=500k: Dijkstra 12,600,000/query, A* at 5% focus 630,000 = 20x, Bellman-Ford 1e11,
  Floyd-Warshall 8e15 ops = 925.9 days and 4e10 cells = 160 GB; Kruskal sort 42,000,000 + unions 16,000,000 =
  58,000,000 vs Prim 60,000,000 at n=1e6/m=2e6, and 460,000 vs 420,000 at n=10k/m=20k flipping the verdict;
  union-find 4 / 20 / 1,000,000 per operation for both / one / neither heuristic).
  **Disclosure — a drill design REJECTED by execution:** the first mutator paired a one-level `find` with a
  missing cycle check. 120,000 random graphs produced **zero** cases isolating the `find` bug, because both
  bugs fail in the same direction (both accept a cycle edge), so the pair could not be independently isolated.
  The comparator bug (sort by first endpoint instead of weight) replaced the cycle-check bug, the test set was
  re-searched, and the lesson prose was rewritten to describe the actual two bugs. The worked Kruskal trace
  (MST weight 7) and the worked union-find trace were replayed by simulation. Escape census before writing:
  exactly three double-backslashes (one `/[\s,]+/` per lab), ASCII-only, zero double quotes or backticks in any
  markdown. Prereqs use only live ids (dsa-heaps from dsa03; dsa-stacks-queues from dsa01; dsa-sorting from
  dsa02; plus the within-module chain). Census **84 modules / 285 lessons / 588 widgets**; DSA 5 of 10
  (14 lessons / 28 widgets). Next: dsa05-advanced-structures.
- **DSA: dsa05-advanced-structures LIVE (2027-01-02).** `src/content/dsa/dsa05-advanced-structures.json`,
  **59,178 bytes on disk** (`get_file_info` confirmed; EOF tail read back and closes with the predicted
  stack), 3 **advanced** lessons / 6 widgets, provider-free, widget pairs exactly as the plan specifies.
  dsa-tries-strings **2145 prose / 2163 raw** (markdown sha8 `712e79b2`); dsa-range-queries **2083 / 2101**
  (`9aa94532`); dsa-indexing **2077 / 2094** (`4de2abb2`) — all clear the 2000 floor under BOTH methods.
  Tries = an 8n/8e string-structure-choice flow + a prefix-cost/memory sandbox; range queries = a
  prefix/Fenwick/segment cost sandbox + a 4-option backing trade-off; indexing = a 4-option concurrent
  ordered-index trade-off + an 8n/8e B-plus-lookup flow. Both labs use the house TOKEN scanner from the
  start (7 keys each): **5040/5040 permutations identical each**, 21/21 tolerant separator forms, the
  audit's single-space reversed probe identical, 32 garbage inputs never throw and always emit a verdict,
  8 named guards per lab fire by name, **0 dead keys** under the audit's own perturbation+removal, all four
  verdicts reachable per lab (tries GOOD FIT / MEMORY BLOWUP / SCAN TOO SLOW / WRONG TOOL; range GOOD FIT /
  WRONG TOOL / OVER BUDGET / USE LAZY). `Math.floor` vs integer division for the uniform-match model:
  0 mismatches over 3000 random configs. Both flows pass every ported DiagramSchema rule; both trade-offs
  carry 4 unique options, metrics 1-10 and requireJustification with the metric direction stated. Numbers
  computed first (trie 1,600,001 nodes = 317.4 MiB array-children / 73.2 MiB map-children vs 7.6 MiB hash
  set, radix 400,000 nodes = 18.3 MiB, 128-alphabet 1562.5 MiB; uniform matches 11, scan 3,600,000,000 vs
  trie 84,000 = 42,857x; one-letter prefix 7,692 matches; prefix-sum 6,001,060,000 vs Fenwick 2,320,000 =
  2,587x and lazy segment 7,280,000 = 3.14x, non-lazy segment 486,800,000; worked Fenwick build
  3,4,4,9,5,14,2,31 with query path 5->4 and update path 3->4->8; range-min decomposition = nodes 5 and 6;
  inversions 8 checked against brute force; B+ fanout 1024, 3 levels for 1e9 rows, 976,563 leaf pages,
  5 page reads for a 1000-row scan vs ~1030 = 206x, top two levels 1025 pages = 16.02 MiB; skip list
  p=0.5 and p=0.25 BOTH 39.86 expected comparisons while pointers fall 2.00M -> 1.33M).
  **Disclosure:** the sandbox worker recycled mid-turn; MD2/MD3 were re-declared and sha8-matched their
  anchors EXACTLY, while MD1's re-declaration drifted 2 words (2147/2165 -> 2145/2163) and was re-verified
  against the floor rather than claimed byte-identical to the first draft. No Node run here — the JSON
  parse gate is the owner's `validate:content`. Prereqs use only live ids probed on disk this turn
  (dsa-trees from dsa03; dsa-arrays from dsa01; be-indexes from m11; plus the within-module chain).
  Census **85 modules / 288 lessons / 594 widgets**; DSA 6 of 10 (17 lessons / 34 widgets).
  Next: dsa06-techniques.
- **dsa06-techniques — STAGED 2027-01-02, not yet a bundle on disk.** Authored in full as
  `scripts/promote-dsa06.mjs`. 4 advanced lessons / 8 widgets, pairs exactly as planned:
  dsa-recursion-backtracking sandbox+mutator, dsa-dp sandbox+trade-off, dsa-greedy-divide
  trade-off+sandbox, dsa-patterns sandbox+trade-off. **Why a script:** every markdown and every lab
  program is a TEMPLATE LITERAL, so the transfer carries zero JSON escaping — the failure mode that
  corrupted fe21-performance.json cannot occur; JSON.stringify escapes once at write time and the
  file is re-read and re-parsed. The script REFUSES to write unless each lesson clears its floor under
  BOTH count methods, markdown is ASCII with no double quotes/backslashes/backticks, marker/widget ids
  match, every prerequisite resolves against the LIVE corpus, each lesson has exactly 2 widgets, and
  the bundle round-trips through JSON; it also refuses to overwrite without `--force`.
  **Port-verified by execution:** four token-scanner labs, 120/120 + 720/720 + 720/720 + 24/24
  permutations identical, the audit's single-space reversed probe identical each, 13/13 tolerant forms
  each, 25/23/21/20 garbage inputs never throw and always emit a verdict, **0 dead keys** per lab, every
  verdict reachable. Two named cross-guards (queens n<=12, perms n<=17) keep every emitted integer exact;
  largest integer across the sweep 966,858,672,404,690 < 2^53. Queens counts come from RUNNING the real
  bitmask search and reproduce 1,0,0,2,10,4,40,92,352,724,2680,14200; nodes 2,057 at n=8 vs unpruned
  19,173,961 (9,321x) and 856,189 at n=12 vs 9,726,655,034,461 (11,360,406x). `combinationSum` drill
  **broken 3/6 -> fix 6/6** (fails 1,2,4), bugs MUTUALLY ISOLATED: reuse-only fix still fails 1,3,4;
  exact-zero-only fix still fails 1,2; test 2 isolates reuse, test 4 isolates the base case. Greedy
  optimality checked EXHAUSTIVELY: canonical 1/5/10/25 optimal for all 1..2000; awkward 1/3/4 wrong at
  499 amounts, first at 6. **Disclosure:** the worker recycled mid-turn; MD3/MD4 re-verified after
  extension (2060/2078 `a7545376`, 2036/2057 `b033d285`), MD1/MD2 re-authored from their verified drafts
  (2171/2189, 2066/2085) with floors enforced by the script's own guard rather than re-counted here.
  No Node run here. Census unchanged by dsa06 until the script runs. **Superseded by the dsa07
  promotion below:** the live census is now 86/290/598, and after dsa06 runs it becomes 87/294/606
  (DSA 8 of 10, 23 lessons / 46 widgets).
- **DSA: dsa07-mastery LIVE (2027-01-02).** `src/content/dsa/dsa07-mastery.json`, **52,063 bytes
  byte-exact** — the pre-write `json.dumps(indent=2)` prediction equals the on-disk size confirmed by
  `get_file_info`; predicted whole-file sha8 `d5456ab3`. 2 **advanced** lessons / 4 widgets,
  provider-free, pairs exactly as `topics.json` specifies. dsa-interview **2086 prose / 2107 raw**
  (markdown sha8 `85207a01`) ships a **6-question offline interview bank** (senior, 45 min,
  maxQuestions 6) + a practice-protocol trade-off; dsa-retrieval **2074 / 2096** (`768fad75`) ships an
  **8-question offline challenge bank** (senior, 20 min) + a leaderboard backing-structure trade-off.
  Both clear the 2000 floor under BOTH methods. **Both banks are authored question+modelAnswer pairs,**
  so the self-run and self-check forms are real rehearsals with no provider — the open-curriculum
  mandate; a configured live provider is a separate path and its behaviour is the owner's gate.
  No sandbox and no mutator in this module, so the token-scanner question does not arise here.
  **Seven positive dry-run probes returned an empty diff**, including BOTH markdown escape seams
  (`cover patterns, not tags.\n` and `confident-wrongs need different repairs.\n`), which proves the
  newline escaping is byte-correct; the negative control was absent. Both trade-offs carry 4 unique
  options, metrics 1-10, requireJustification, and an explanation stating the metric direction so the
  numbers cannot be read backwards. Numbers computed BEFORE writing: 45-min split 5+5+20+10+5 and the
  30-min compression 4+3+14+6+3; rubric 35+25+15+15+10 = 100; six weeks x 6 days x 60 min = 2,160 min
  = 36 h buying 61 first passes at 35 min or 39 problems with two cold revisits at 55 min, against
  12 patterns x 3 = 36; n=1e5 gives n^2 = 1e10 = 100 s at a declared 1e8 ops/s vs n log n = 1,700,000
  = 0.017 s (5,882x); brute pairs 4,999,950,000 vs 100,000 lookups (49,999.5x); fixed window 99,951
  windows x 50 = 4,997,550 adds vs 199,950 sliding ops (24.99x = the window size); search-on-answer 30
  checks vs 1e9; 1,000 appends from capacity one = 1,023 copies (1.023/push, under 2n) vs 499,500 for
  plus-one growth; n=1e6 gives 0.2 s vs 10,000 s = 2.78 h; top-k n log k = 4,000,000 vs sort 20,000,000
  (5x) and linear build 2,000,000 (10x); prefix scan 600,000 vs a 3-step trie walk (200,000x);
  prefix-array 10,000,100,000 vs Fenwick 3,400,000 (2,941x); Leitner 1+3+7+16+35 = 62 days with reviews
  on days 1/4/11/27 inside a 42-day deadline. The leaderboard trade-off is priced end to end at
  N=200,000 (ceil log2 = 18) with 20,000 updates + 2,000 top-ten + 200 median + 50 exact-rank reads per
  second: augmented tree 360,000+56,000+3,600+900 = **420,500 ops/s** (237x inside the declared budget)
  vs sorted array 4,000,020,250, hash-plus-sort 8,100,020,000 and max-heap 50,720,000 — **exact rank is
  the requirement that eliminates three of the four candidates.** Prereqs use only the LIVE corpus
  (`dsa-indexing`, `be-interview-dsa`, then `dsa-interview` -> `dsa-retrieval` plus `dsa-complexity`)
  because dsa06 is still staged; marker parity set-equal; ASCII-only, zero double quotes/backslashes/
  backticks. No trackMap edit and no test pin changed — `PHASE_LABELS.dsa` and `TRACK_ORDER`'s `dsa`
  entry both probed present on disk by empty-diff, and dsa07 bands into decade 0. Census **counted on
  disk** (86 bundle files across the six live track directories): **86 modules / 290 lessons / 598
  widgets**; DSA **7 of 10** (19 lessons / 38 widgets). Next: dsa08-leetcode-patterns, or run
  `promote-dsa06.mjs` first to close the techniques gap.
- **DSA: dsa08-leetcode-patterns LIVE (2027-01-02).** `src/content/dsa/dsa08-leetcode-patterns.json`,
  **80,564 bytes byte-exact** — the pre-write `json.dumps(indent=2)` prediction equals the on-disk size
  confirmed by `get_file_info`; predicted whole-file sha8 `cf541516`. 4 **advanced** lessons / 8 widgets,
  provider-free, pairs exactly as `topics.json` specifies: dsa-lc-linear sandbox+trade-off,
  dsa-lc-stacks-search sandbox+mutator, dsa-lc-trees-heap sandbox+context-diagram,
  dsa-lc-backtrack-graph sandbox+context-diagram. Prose/raw 2102/2125, 2082/2110, 2068/2105, 2068/2101 —
  all clear the 2000 floor under BOTH methods. **Five positive dry-run probes empty-diff** (the escaped
  `/[\s,]+/` regex seam, the brokenCode distance seam, the graph-menu prose, the final takeaway close,
  the queens node table); negative control absent. All four labs use the house token scanner from the
  start: 720/720 permutations identical each, the audit's single-space reversed probe identical, 13/13
  tolerant forms, 31/31 garbage inputs never throw and always emit a verdict, 14/14 named guards (graph
  16/16), 6/6 live keys, all four verdicts reachable per lab; cross-guards w<=n, k<=n, e<=v(v-1)/2 are
  order-independent. `dailyTemps` drill **broken 3/6 -> fix 6/6** (fails 1,2,3), bugs MUTUALLY ISOLATED:
  strict-only fix still fails 1,3; distance-only fix still fails 2. Both 8n/9e flows pass every ported
  DiagramSchema rule; the trade-off carries 4 unique options, metrics 1-10, requireJustification. The
  queens node/solution tables are COUNTED by the real bitmask search and match dsa06 exactly (n8
  2057/92, n12 856189/14200; unpruned 19,173,961 and 9,726,655,034,461). Every prose trace simulated
  before writing (Two Sum, 3Sum, container 49, rain 6, sliding-max, daily-temps, histogram 10, Koko 4,
  rotated, medians 2/2.5, Floyd entry 1, merge-k, max-path 42, kth 5, task-scheduler 8, two-heaps
  [5,4,5], islands 3, ladder 5, network-delay 2, flights 200/500, swim 3, MST 20, itinerary, serde,
  wildcard). Lab defaults: linear 1,199,950; stacks 230,000; heap 24,001,000; graph 1,202,057. Trade-off
  routes: brute 50,004,497,550 (~41,672x map, 1000x over budget), map+deque 1,199,950, sort-first
  2,899,950, pair-set ~80 GB. Prereqs use only LIVE ids (dsa06 staged): dsa-hash-tables/dsa-arrays, then
  the within-module chain plus dsa-stacks-queues/dsa-searching/dsa-linked-lists,
  dsa-trees/dsa-heaps/dsa-tries-strings, dsa-graph-traversal/dsa-shortest-path/dsa-mst-unionfind.
  Follow-up: once dsa06 lands, add dsa-patterns to dsa-lc-linear and dsa-recursion-backtracking to
  dsa-lc-backtrack-graph. **Disclosure:** the worker recycled THREE times mid-turn and wiped /tmp; all
  four markdowns re-declared self-contained and sha8-matched to their verified anchors before assembly
  (MD4 gained a redundancy fix + a store-first-order paragraph, final 2068/2101 `5fc20848`). Written
  directly, confirmed by size + probes; no Node run here. No trackMap edit, no test pin changed (dsa08
  bands into decade 0). Census **87 modules / 294 lessons / 606 widgets**; DSA **8 of 10** (23 lessons /
  46 widgets). **Corrects the dsa06 note above:** the live 87/294/606 now includes dsa08, not dsa06;
  after `promote-dsa06.mjs` runs it becomes 88/298/614 (DSA 9 of 10). Next: dsa09-leetcode-dp-greedy, or
  run the two staged promotions (re01, dsa06) first.
- **Spring Boot: sb00-spring-core LIVE (2027-01-02).** `src/content/spring-boot/sb00-spring-core.json`
  (new track directory created), **53,185 bytes byte-exact** — the pre-write `json.dumps(indent=2)`
  prediction equals the on-disk size confirmed by `get_file_info`; predicted whole-file sha8 `a12bf82e`.
  3 lessons / 6 widgets, provider-free, pairs exactly as `topics.json` specifies: sb-why-spring
  (beginner, flow diagram + stack-shape trade-off), sb-ioc-di (beginner, mini-container mutator +
  singleton-lifecycle diagram), sb-aop (intermediate, advised-call diagram + advice-chain lab).
  Prose/raw 1335/1370, 1414/1450, 1702/1746 — all clear their floors under BOTH methods. Escape census:
  only `\n` (344), zero other escapes; markdown ASCII-only with no double quotes/backslashes/backticks;
  Java snippets are 4-space indented blocks with no string literals. Head + tail probes match the
  prediction. **Port-verified by execution:** the advice-chain lab uses the house token scanner —
  720/720 permutations identical, the audit's single-space reversed probe identical, 12 tolerant
  separator forms, 26 garbage inputs never throw and always emit a verdict, 9 named guards, **0 dead
  keys** (strict, ignoring the echo line), all four verdicts reachable (CLEAN CHAIN / PROXY BYPASSED /
  COMMITTED FAILURE / WASTED TX). The mini-container mutator is **broken 3/6 -> fix 6/6** (fails 2,3,6)
  with independently isolated bugs: A-only (resolve deps) still fails {3,6}; B-only (cache write) still
  fails {2,6}. All three flow diagrams (7n/6e, 8n/8e, 8n/8e) pass every ported DiagramSchema rule; the
  trade-off carries 4 unique options, metrics 1-10, requireJustification, metric direction stated.
  Numbers computed first: 6 call sites x 4 classes = 24 constructor calls vs 1 bean definition; 1000
  requests = 1 singleton vs 1000 prototypes; advice 2 ms x 2 + commit 6 ms = 10 ms/call x 100 = 1000 ms;
  100 rejected calls = 100 wasted tx begins; checked-exception default = 100 commits on 100 failures.
  **Java cannot run in-browser (no JVM)**, so the drills model Spring's rules in JavaScript and the
  prose says so; the labs are declared models, not measurements. Prereqs use only LIVE backend ids
  probed on disk this turn (be-oop-solid from m02, be-transactions from m11) plus the within-module
  chain. `PHASE_LABELS['spring-boot']={0:'Spring Stack'}` and `TRACK_HIGHLIGHTS['spring-boot']` added;
  `TRACK_ORDER` already lists spring-boot, so no graph.ts edit; sb00..sb06 all band into decade 0, so
  no test pin changed. **Disclosure:** the sandbox worker recycled mid-turn; all three markdowns were
  re-declared self-contained and sha8-matched their verified anchors EXACTLY (34f3fae1 / 5885b7d7 /
  0faa4f55) before assembly. No Node run here — the JSON parse gate is the owner's `validate:content`.
  Census **89 modules / 301 lessons / 620 widgets**; Spring Boot 1 of 7. Next: sb01-spring-boot.
- **Spring Boot: sb01-spring-boot LIVE (2027-01-02, late).** `src/content/spring-boot/sb01-spring-boot.json`,
  **40,921 bytes byte-exact** — the pre-write `json.dumps(indent=2)` prediction equals the on-disk size
  confirmed by `get_file_info`; predicted whole-file sha8 `cce6d64b`. 2 intermediate lessons / 4 widgets,
  pairs exactly as `topics.json` specifies: sb-boot-autoconfig (guards flow diagram 8n/9e + seven-switch
  properties/autoconfig lab), sb-actuators (exposure/probes/cardinality lab + payments-policy trade-off).
  Prose/raw **1657/1704** and **1672/1717** — both clear the 1600 floor under BOTH methods (markdown
  sha8 3f14475e / b62211a5). Both labs use the house token scanner from the start: LAB1 (7 keys)
  order-invariant over **all 5040 permutations**, LAB2 (6 keys) over **all 720**; **65/65** tolerant
  separator forms each; the audit's single-space reversed probe identical; **28 garbage inputs** never
  throw and always emit a verdict (prototype keys safe via the explicit whitelist); **6 named guards**
  fire per lab; **0 dead keys**; all four verdicts reachable per lab (MISSING PIECES / USER BEAN WINS /
  NO WEB LAYER / DEFAULTS APPLIED; OPEN CONTROL PLANE / CARDINALITY BOMB / BLIND SPOT / HEALTHY BASELINE).
  The guards flow passes every ported DiagramSchema rule (both decisions have 2 branches; labels <= 20,
  edge labels <= 15, descriptions <= 200). Trade-off: 4 unique options, metrics 1-10,
  requireJustification, metric direction stated; the open anti-option is disqualified in the
  explanation, not by rigged scores. Numbers computed first: thread-pool ceilings 200x1000/50 = 4000,
  /500 = 400, /2000 = 100, /250 = 800 rps; Hikari default 10; 2000 series at 15 s -> 8000 samples/min,
  345,600,000/month, 691 MB at a declared 2 B/sample; a user-id tag (100,000 users x 5 routes) ->
  500,000 series, 2,000,000 samples/min, 86,400,000,000/month, 172,800 MB (250x); restart storm
  3 x 10 s = 30 s < 40 s blip -> 30 kills vs 0 with the correct probe split; max lab integer
  5,184,000,000,000 < 2^53. Escape census: only `\n` (281); markdown ASCII-only, zero double
  quotes/backslashes/backticks; Java/properties snippets are 4-space indented with no string literals.
  **Two probe defects fixed in the probes, not the labs** (a bare word pairs with the NEXT token, so
  'garbage constructor=x' is one unknown pair; a trailing bare token is silently dropped — both are
  house-scanner behavior). Prereqs probed live on disk: sb-aop (sb00), be-packages-server (m01),
  be-observability (m24 head read) + the within-module chain. No trackMap edit, no test pin changed
  (sb01 bands into decade 0). Honest scope: no JVM in-browser; both labs are declared models and the
  prose says so. No Node run here — the JSON parse gate is the owner's `validate:content`.
  Census **90 modules / 303 lessons / 624 widgets**; Spring Boot **2 of 7** (5 lessons / 10 widgets).
  Next: sb02-web-mvc.
- **Spring Boot: sb02-web-mvc LIVE (2027-01-02, late).** `src/content/spring-boot/sb02-web-mvc.json`,
  **38,662 bytes byte-exact** — the pre-write `json.dumps(indent=2)` prediction equals the on-disk size
  confirmed by `get_file_info`; predicted whole-file sha8 `e5edb242`. 2 intermediate lessons / 4 widgets,
  pairs exactly as `topics.json` specifies: sb-mvc (DispatcherServlet flow diagram 8n/7e + a handler-mapping
  mutator), sb-jsp (server-rendered round-trip flow diagram 8n/7e + a view-layer trade-off). Prose/raw
  **1666/1728** and **1702/1756** — both clear the 1600 floor under BOTH methods (markdown sha8 6cc70c9f /
  a2266404). No sandbox in this module, so the token-scanner question does not arise. The **pickHandler
  mutator** is broken 3/6 -> fix 6/6 (fails 1,2,6) with independently isolated bugs proven by partial-fix
  ports: A-only (method-aware, first match) still fails {1}; B-only (specificity, no method) still fails
  {2,6} — bug A is the ignored HTTP-method condition (405 vs 404), bug B is first-match instead of
  literal-beats-variable specificity. Both flow diagrams pass every ported DiagramSchema rule (acyclic,
  input+output, the single decision has 2 branches, connected, caps; sb-jsp has two inputs and two outputs).
  The trade-off carries 4 unique options, metrics 1-10, requireJustification, metric direction stated; JSP
  is the honest anti-option (Boot's executable jar does not serve JSPs by default — a documented packaging
  constraint, not a style opinion). Numbers computed first (the servlet shared-field race: a legal
  interleaving of two threads each incrementing 1000 times ends at 1000, not 2000; the 200-thread pool and
  its ceiling are reused from sb01, not re-derived). Escape census: only newline escapes (185), zero other
  escapes; markdown ASCII-only with no double quotes/backslashes/backticks; Java snippets are 4-space
  indented with no string literals (generics like List<BookView> are stripped by the prose counter and
  protected visually by the indented code block). Prereqs probed live: sb-actuators (sb01, read on disk),
  be-client-server (m10 head read), be-http-methods/be-rest-design/be-sessions-jwt (confirmed in the
  generated catalog) + the within-module chain sb-mvc -> sb-jsp. No trackMap edit, no test pin changed
  (sb02 bands into decade 0). Honest scope: no JVM in-browser; the drill models Spring's selection rules in
  JavaScript and the prose says so. No Node run here — the JSON parse gate is the owner's `validate:content`.
  Census **91 modules / 305 lessons / 628 widgets**; Spring Boot **3 of 7** (7 lessons / 14 widgets).
  Next: sb03-data-jpa.
- **Spring Boot: sb03-data-jpa LIVE (2027-01-02, late).** `src/content/spring-boot/sb03-data-jpa.json`,
  **40,235 bytes byte-exact** — the pre-write `json.dumps(indent=2)` prediction equals the on-disk size
  confirmed by `get_file_info`; predicted whole-file sha8 `1826f50a`. 2 intermediate lessons / 4 widgets,
  pairs exactly as `topics.json` specifies: sb-hibernate-jpa (fetch-planning mutator + entity-lifecycle flow
  diagram 8n/8e), sb-spring-data (seven-key repository query-cost lab + persistence-module trade-off).
  Prose/raw **1726/1764** and **1686/1725** — both clear the 1600 floor under BOTH methods. The **fetchPlan
  mutator** is broken 3/6 -> fix 6/6 (fails 2,3,6) with independently isolated bugs proven by partial-fix
  ports: A-only (closed-session check added, join still treated as lazy) still fails {3,6}; B-only (join
  recognised, no session check) still fails {2}. Bug A is the missing closed-session guard
  (LazyInitializationException), bug B is treating a join fetch as lazy — and test 6 pins the subtlety that a
  join-fetched collection is already initialized, so a closed session does not throw for it. The batch branch
  is deliberately correct in both versions. The lab uses the house token scanner from the start:
  order-invariant over **all 5040 permutations** of its 7 pairs, **13/13** tolerant separator forms, the
  audit's single-space reversed probe identical, **36 garbage inputs** never throw and always emit a verdict
  (prototype keys safe via the explicit whitelist), **12 named guards** fire, **0 dead keys** under both the
  audit's perturbation+removal and a stricter computed-line check, and all four verdicts reachable
  (BOUNDED QUERY / IN-MEMORY PAGING / N+1 STORM / COUNT DOMINATES). The 8n/8e flow passes every ported
  DiagramSchema rule (acyclic, input+output, the single decision has 2 branches, connected, labels <= 20,
  edge labels <= 15, descriptions <= 200). Trade-off: 4 unique options, metrics 1-10, requireJustification,
  metric direction stated; MongoDB is the honest anti-option for a relational reporting workload — it wins
  the read that was already cheap. Numbers computed first: defaults 7 statements (1 select + 1 count + 5
  collection batches at size 4) and 80 rows shipped; fetch=lazy -> 22 statements; fetch=join with ret=page
  reads all 1000 parents and ships 3000 rows (Hibernate's documented in-memory pagination); total=100000
  makes the count the expensive half; ret=slice removes it; q=count is one statement and zero entities;
  20 orders lazy = 21 statements, batch 10 = 3, join = 1 (21/3/1 ms at a declared 1 ms round trip).
  **One probe defect fixed in the probe, not the lab**: `rows-shipped = ` is a substring of
  `parent-rows-shipped = `, so the first extraction read the wrong line; a line-anchored extraction confirmed
  3000. Escape census: only `\n` (268); markdown ASCII-only, zero double quotes/backslashes/backticks; Java
  snippets are 4-space indented with no string literals. **Four positive dry-run seam probes empty-diff**
  (module content, both escaped-code seams, the EOF stack); negative control absent. Prereqs probed live:
  sb-jsp (sb02), be-transactions/be-indexes (m11), be-orms-n1 (m14 head read), be-document-kv (m21) + the
  within-module chain sb-hibernate-jpa -> sb-spring-data. No trackMap edit, no test pin changed (sb03 bands
  into decade 0). Honest scope: no JVM in-browser; the drill and lab are declared models and the prose says
  so. No Node run here — the JSON parse gate is the owner's `validate:content`.
  Census **92 modules / 307 lessons / 632 widgets**; Spring Boot **4 of 7** (9 lessons / 18 widgets).
  Next: sb04-security.
- **Spring Boot: sb04-security LIVE (2027-01-02, late).** `src/content/spring-boot/sb04-security.json`,
  **44,991 bytes byte-exact** — the pre-write `json.dumps(indent=2)` prediction equals the on-disk size
  confirmed by `get_file_info`; predicted whole-file sha8 `0abd5716`. 2 advanced lessons / 4 widgets,
  pairs exactly as `topics.json` specifies: sb-security (filter-chain flow diagram 8n/7e + a chain-order
  mutator), sb-oauth-jwt (bearer-validation flow diagram 8n/7e + a token-strategy trade-off). Prose/raw
  **2052/2094** and **2086/2126** — both clear the 2000 advanced floor under BOTH methods. The **pickRule
  mutator** is broken 3/6 -> fix 6/6 (fails 2,4,5) with independently isolated bugs proven by partial-fix
  ports: A-only (method-aware, still fail-open) still fails {4}; B-only (fail-closed, method ignored) still
  fails {2,5} — bug A is the ignored HTTP-method condition (a GET-only permit must not decide a POST), bug B
  is the fail-open default (an unmatched request must deny, not permit). **A drill design rejected by
  execution**: the first test set paired the method bug with a missing fallback so the two bugs failed in the
  same direction and could not be isolated; the shipped tests give the method-bug cases a later matching rule
  so the correct answer comes from that rule, not the default. Both flow diagrams pass every ported
  DiagramSchema rule (acyclic, input+output, both decisions have 2 branches, connected, labels <= 20, edge
  labels <= 15, descriptions <= 200). Trade-off: 4 unique options (JWT / opaque+introspection / sessions /
  hybrid), metrics 1-10, requireJustification, metric direction stated; the binding axis is the revocation
  window, not throughput — pure JWT wins performance/scale and loses the logout SLA. No sandbox in this
  module. Numbers computed first (2^10 = 1024 bcrypt iterations; a 24h expiry averages a 12h revocation
  window vs 7.5min at 15min expiry; 1000 rps x 0.1ms local verify = 100ms CPU/s = 10% of one core;
  introspection adds a declared 8ms and 1000 calls/s against the issuer). Both first drafts were under the
  2000 floor and gained real sections (two-chain config, session management, testing the wall; resource-server
  config, JWKS rotation, refresh reuse detection, BFF, opaque introspection), not padding. Escape census:
  only `\n` (183); markdown ASCII-only, zero double quotes/backslashes/backticks; Java snippets are 4-space
  indented with no string literals (path patterns and the stateless enum are named constants). Prereqs probed
  live: sb-spring-data (sb03), be-auth-basics/be-sessions-jwt/be-vulnerabilities (m12), be-hashing (m16),
  be-oauth-oidc (m13) + the within-module chain sb-security -> sb-oauth-jwt. No trackMap edit, no test pin
  changed (sb04 bands into decade 0). Honest scope: no JVM in-browser; the drill models Spring's matcher rules
  in JavaScript and the prose says so. No Node run here — the JSON parse gate is the owner's `validate:content`.
  Census **93 modules / 309 lessons / 636 widgets**; Spring Boot **5 of 7** (11 lessons / 22 widgets).
  Next: sb05-microservices-cloud.
- **Spring Boot: sb05-microservices-cloud LIVE (2027-01-02, late).**
  `src/content/spring-boot/sb05-microservices-cloud.json`, **52,216 bytes byte-exact** — the pre-write
  `json.dumps(indent=2)` prediction equals the on-disk size confirmed by `get_file_info`; predicted
  whole-file sha8 `88dd517c`. 2 advanced lessons / 4 widgets, pairs exactly as `topics.json` specifies:
  sb-cloud (gateway/discovery flow diagram 8n/7e + a fleet-stack trade-off), sb-resilience-observability
  (an eight-key retry/breaker/pool lab + a degradation-policy trade-off). Prose/raw **2163/2198** and
  **2376/2410** — both clear the 2000 advanced floor under BOTH methods (raw is the word-audit method,
  `md.split(/\s+/)`, which counts heading and list markers). The lab uses the sb01 house token scanner from
  the start: order-invariant over **all 40,320 permutations** of its 8 pairs, **15/15** genuine tolerant
  separator forms, the audit's single-space reversed probe identical, **37 garbage inputs** never throw and
  always emit a verdict (prototype keys safe via the explicit whitelist), **20 named guards** fire, and
  **0 dead keys** under both the audit's perturbation+removal and a stricter check that ignores the echoed
  config line. All four verdicts reachable (HEALTHY PATH / RETRY STORM / OPEN, NO FALLBACK / CONTAINED).
  The 8n/7e flow passes every ported DiagramSchema rule (acyclic, input+output, the `Route matches?`
  decision has 2 branches, connected, labels <= 20, edge labels <= 15, descriptions <= 200); the registry is
  drawn as a storage side-input rather than a per-request hop, which keeps the flow acyclic and honest.
  Both trade-offs: 4 unique options, metrics 1-10, requireJustification, metric direction stated. In the
  fleet trade-off the binding axis is **where the fleet runs and which registry is authoritative** — on
  Kubernetes, adding Eureka beside the platform's own registry creates two authorities that can disagree;
  static URLs are the honest anti-option (cheapest and simplest, and it fails the stated requirement). In
  the degradation trade-off the binding axis is the page's latency budget and the 200-thread pool, and
  raising the timeout is the cheap trap. Numbers computed first and replayed against the port: defaults
  12 downstream calls/min with the breaker vs **18000** without (1500x), 600 concurrent slots demanded of
  the dying dependency, unprotected concurrency **300** against a 200-thread pool (headroom -100),
  fallback concurrency 1, 5996 rejected requests, breaker opens after a full window of 10 recorded calls
  = **4 requests** at 3 attempts each; ms=800 -> concurrency 80 and no rejections; timeout=3000 -> the same
  slowness becomes a slow success at concurrency 200, exactly at the pool. Discovery: 20 instances x 2
  renewals = 40/min, 85% self-preservation threshold = 34; worst-case staleness 90 s lease + 60 s eviction
  timer + 30 s client fetch = **180 s**. Window 10 at 50% opens after 5 failures, window 100 after 50.
  **One probe defect fixed in the probe, not the lab**: an ALL-UPPERCASE separator form is not tolerant,
  because the house scanner lowercases KEYS only and values are case-sensitive by design; upper-case KEYS
  with lower-case values is the 15th genuine form. **One re-declaration drift disclosed**: the sandbox
  worker recycled mid-turn and wiped the session; MD1 re-declared byte-identical (sha8 `fdd8c174`), MD2
  differs from its first draft by a single article correction (a -> an availability decision), word counts
  identical, shipped sha8 `59d59ee3`. Escape census: only `\n` (269), zero other backslashes, zero
  non-ASCII; markdown ASCII-only with zero double quotes/backslashes/backticks; the YAML route and the
  Feign interface are 4-space indented with named constants instead of string literals. **Nine positive
  dry-run seam probes empty-diff** (module header, the scanner seam, the verdict ladder, the YAML route,
  the Feign block, the pool-saturated lines, the corrected article, the registry edge, the EOF stack);
  negative control absent. Prereqs probed live by empty-diff: sb-oauth-jwt (sb04),
  be-monolith-microservices/be-soa-mesh (m20), be-deploy (m18), be-resilience/be-timeouts-retries (m23),
  be-observability/be-instrumentation (m24) + the within-module chain sb-cloud ->
  sb-resilience-observability. No trackMap edit, no test pin changed (sb05 bands into decade 0). Honest
  scope: no JVM in-browser; the lab is a declared model that prices the first minute of an outage and
  ignores half-open probes, and the prose says so. No Node run here — the JSON parse gate is the owner's
  `validate:content`.
  Census **94 modules / 311 lessons / 640 widgets**; Spring Boot **6 of 7** (13 lessons / 26 widgets).
  Next: sb06-testing (the last planned Spring Boot module).
- **Spring Boot: sb06-testing LIVE (2027-01-02, late) — TRACK COMPLETE at 7 of 7.**
  `src/content/spring-boot/sb06-testing.json`, **46,958 bytes byte-exact** — the pre-write
  `json.dumps(indent=2)` prediction equals the on-disk size confirmed by `get_file_info`; predicted
  whole-file sha8 `537b7d89`. 2 advanced lessons / 4 widgets, pairs exactly as `topics.json` specifies:
  sb-testing (a context-cache-key mutator + a testing-strategy trade-off), sb-spring-interview (a
  six-question offline interview bank + an injection-style trade-off). Prose/raw **2166/2200** and
  **2081/2120** — both clear the 2000 advanced floor under BOTH methods (raw is the word-audit method,
  `md.split(/\s+/)`, which counts heading and list markers). The `contextBuilds` mutator counts the
  distinct ApplicationContexts a set of test configurations forces: the context cache key includes the
  MockBean set and the web environment, so the broken key (cfg+profiles only) collapses classes that
  differ by mocks or web. Broken fails {3,4,5} (**3/6**), fix **6/6**, bugs independently isolated by
  partial-fix ports: A-only (mocks in, web ignored) fails {4,5}; B-only (web in, mocks ignored) fails
  {3,5}; T3 isolates the mocks bug, T4 the web bug, T5 needs both. No sandbox in this module, so the
  token-scanner question does not arise. Both trade-offs: 4 unique options, metrics 1-10,
  requireJustification, metric direction stated. In the testing trade-off mock-everything and
  full-SpringBootTest-everything are the two honest anti-options (fastest-but-proves-nothing vs
  max-fidelity-but-cache-busting); in the injection trade-off field injection is the cheap trap and the
  binding axis is required-dependency enforcement and testability without a container. The interview
  bank spans IoC (circular deps), data (N+1), security (JWT revocation), cloud (decorator order),
  testing (slow-suite context cache) and transactions (self-invocation @Transactional), each with a
  substantive model answer, so the self-run form is a genuine rehearsal with no provider. Numbers
  computed first: forty distinct contexts at two seconds = eighty seconds of startup; the default
  cache holds thirty-two. Both first drafts were under the 2000 floor and gained real sections (web
  environment, test-transaction rollback, filling the slice; bean scope/state, autoconfiguration/
  starters), not padding. Escape census: only `\n`, zero non-ASCII, zero double quotes/backslashes/
  backticks in markdown; Java/annotation snippets are named identifiers with no string literals.
  **Four positive dry-run seam probes empty-diff** (the mutator key line, the eighty-seconds bank
  answer, the prototype-in-singleton prose, the injection trade-off tail); negative control absent.
  Prereqs probed live: sb-resilience-observability (sb05 disk), be-testing-pyramid (m17 disk),
  be-test-doubles/be-cicd (m17) and be-interview-system (m50) via the live catalog + the within-module
  chain sb-testing -> sb-spring-interview. `phaseBandOf('sb06-testing') = floor(6/10) = 0`, so decade 0:
  no trackMap edit, no test pin changed. Honest scope: no JVM in-browser; the drill models Spring's
  cache-key rule in JavaScript and the prose says so. No Node run here — the JSON parse gate is the
  owner's `validate:content`.
  Census **95 modules / 313 lessons / 644 widgets**; Spring Boot **COMPLETE at 7 of 7** (15 lessons /
  30 widgets). Next per owner queue: Computer Science (cs00).
- **Computer Science STARTED: cs00-how-computers-work LIVE (2027-01-02, late).**
  `src/content/computer-science/cs00-how-computers-work.json`, **49,661 bytes on disk** (new track
  directory created; no trailing newline). 3 lessons / 6 widgets, pairs exactly as `topics.json`
  specifies: cs-cpu-execution (flow diagram + locality lab), cs-numbers-bits (bits/byte-order lab +
  readU32BE drill), cs-float-encoding (float/encoding lab + money trade-off). Prose/raw under BOTH
  methods: **1457/1485**, **1351/1375**, **1753/1779** (floors 1200/1200/1600). All three labs use the
  house token scanner from the start: order-invariant over all **24 / 120 / 720** permutations,
  **13/13** tolerant separator forms, **33/33** garbage inputs never throw and always emit a verdict,
  **0 dead keys**, every verdict reachable. The `readU32BE` drill is **broken 3/6 -> fix 6/6** (fails
  3,4,5) with the two bugs independently isolated: order-only fix fails {4}; unsigned-only fix fails
  {3,5}. Test 4 uses the palindromic bytes 128,0,0,128 on purpose, because a symmetric pattern reads
  the same both ways and would otherwise hide the order bug. Flow diagram 8n/8e passes every ported
  `DiagramSchema` rule (label cap 20, edge-label cap 15). Trade-off: 4 unique options, metrics 1-10,
  requireJustification, direction stated, float-dollars the honest anti-option. Numbers computed
  first: 1e6 sequential DRAM reads = 125,000 line fetches = 10 ms vs 80 ms scattered (exactly 8x, the
  eight 8-byte words per 64-byte line); 0.1+0.2 = 0.30000000000000004, abs diff 5.551115123125783e-17;
  cents 10+20 = 30; code points 65/233/8364/128512 -> 1/2/3/4 UTF-8 bytes, 1/1/1/2 UTF-16 units;
  4660 >> 12 = 1, 4660 & 4095 = 564; 2^32 ms = 49.71 days. **A wrong expected value was caught by the
  port before shipping**: 0x12343412 is 305411090, not the 305410066 in the first draft. Three prose
  references said "the lab below" where the widget sits above; corrected. Prereqs are the
  within-module chain only, so cs-cpu-execution is a genuine zero-prerequisite entry point.
  `TRACK_HIGHLIGHTS['computer-science']` added; `PHASE_LABELS['computer-science'] = {0:'CS Foundations'}`
  and `TRACK_ORDER` probed already present by empty-diff. **Seven positive seam probes empty-diff**
  (module id, the escaped regex + needNum seam, the palindrome test, both inserted-section seams, the
  prereq line, the exact EOF stack). Census **96 modules / 316 lessons / 650 widgets**; CS **1 of 9**.
- **AI Productivity STARTED: ai00-foundations LIVE (2027-01-02, late) — owner asked for this track next.**
  `src/content/ai-productivity/ai00-foundations.json`, **46,717 bytes on disk** (new track directory
  created; no trailing newline). 3 beginner lessons / 6 widgets, pairs exactly as `topics.json`
  specifies: ai-llm-mental-model (context-budget lab + prompt-to-tokens flow), ai-model-choice
  (tier trade-off + monthly-cost lab), ai-trust-verify (trustworthy drill + unverified-claim
  trade-off). Prose/raw **1415/1435**, **1372/1391**, **1346/1369** against a 1200 floor. Both labs:
  order-invariant over all **120** permutations each, **12/12** tolerant forms, **30/30** garbage
  inputs never throw and always emit a verdict, **0 dead keys**, every verdict reachable. The
  `trustworthy` drill is **broken 3/6 -> fix 6/6** (fails 2,3,5), bugs independently isolated:
  confidence-only fix fails {2,5}; source-guard-only fix fails {3}. Flow 8n/7e passes every ported
  rule (the label 'Cut off mid-sentence' sits exactly at the 20-char cap). Both trade-offs: 4 unique
  options, metrics 1-10, requireJustification, direction stated; self-checking is the honest
  anti-option because it reuses the same generator and is not independent evidence. Numbers computed
  first: 600 words -> 800 tokens at the declared 4/3 rule; 1400 of an 8000 window leaves 7200; decode
  600 at 60/s = 10 s vs prefill 16 ms; 1400 tokens at 300 cents/1M = $0.0042. Monthly at 40 tasks x 30
  days, 800 in / 400 out: small **$0.43**, frontier **$10.08**, reasoning **$129.60** (12.86x, four
  times the output tokens billed for thinking), local declared **$33.33** (1200/36); at 4000 tasks/day
  small reaches $108 and local wins. **A real overflow was caught by the port before shipping**: the
  first cost-lab bounds allowed a numerator of 9.3075e18 > 2^53, so tasks is now <= 10000 and
  intok/outtok <= 20000 (max numerator 1.8615e15, exact). Every rate is a DECLARED illustrative
  planning number, not a vendor quote, and the prose says so. All three first drafts were under floor
  (926/882/849 prose) and gained real sections, not padding. Prereqs are the within-module chain only,
  so the track stands alone for non-engineers. `TRACK_HIGHLIGHTS['ai-productivity']` added;
  `TRACK_ORDER` and `PHASE_LABELS` probed already present. **Seven positive seam probes empty-diff.**
  Census **97 modules / 319 lessons / 656 widgets**; AI Productivity **1 of 10**.
  Owner queue now: ai-productivity (ai01 next), then the rest of computer-science, then
  fullstack/devops. The two staged promotions (re01-hooks, dsa06-techniques) are STILL unrun on disk.

- **`ai01-prompting` promoted** — `src/content/ai-productivity/ai01-prompting.json`, **54,495 bytes
  byte-exact** (pre-write prediction = on-disk size via `get_file_info`; predicted sha8 `6fbed546`;
  no trailing newline; the file's only JSON escapes are newlines — zero double-quote or backslash
  escapes anywhere, which is why the direct write was safe). 3 lessons / 6 widgets, pairs exactly as
  planned: `ai-prompt-anatomy` (sandbox + mutator), `ai-reasoning-techniques` and
  `ai-prompt-iteration` (sandbox + trade-off each). Prose/raw under **both** methods:
  **1330/1362**, **1710/1741**, **1678/1714**. Three token-scanner labs verified by exact Python port:
  order-invariant over **all 120 / 720 / 720 permutations**, the audit's own single-space reversed
  probe identical, **13/13** tolerant separator forms each, **35/35** garbage inputs never throw and
  always emit a verdict, **0 dead keys** under the audit's perturbation+removal *and* under a stricter
  check that ignores the echoed config line, **all four verdicts reachable per lab**. `buildPrompt`
  drill **broken 3/6 -> fix 6/6** (fails 2,3,5), bugs independently isolated: contract-only fix fails
  {2,5}; delimiter-only fix fails {3,5}. Both trade-offs: 4 unique options, metrics 1-10,
  requireJustification, direction stated. Numbers computed first: 250 words -> 334 tokens; 8 examples
  -> 960 tokens; **24 min vs 720 min** of rework (30x); technique totals **297.60 / 202.80 / 126.00 /
  180.00 / 153.60 USD** once a failure is priced at 300 cents, so the token ranking **inverts**;
  50 cases at 92% give SE **3.8** points and **+/-7.5**, and **~707** cases are needed for +/-2 points;
  the integer-floored chain runs 92 -> 84 -> 77 -> 70 -> **64** against the exact **65.9**.
  Disclosures: all three first drafts were under floor (1153/1176/1192 prose) and gained real
  sections, not padding; one lab key (`budget`) was semantically dead under the strict check, so a
  `budget-headroom` output line was added. Every rate and base accuracy is a **declared illustrative
  constant**, not a measurement, and the prose says so. Prereqs are the within-track chain only
  (`ai-trust-verify`, then the module chain), so the track stays a standalone entry point;
  `be-prompting` remains a reuse reference, not a wired prerequisite. No `trackMap` edit, no test pin
  changed. Census **98 modules / 322 lessons / 662 widgets**; AI Productivity **2 of 10**.
  `re01-hooks` and `dsa06-techniques` re-probed on disk this turn: still staged (8 react bundles,
  9 dsa bundles). `catalog.gen.ts` is stale — `gen:catalog` must run LAST, after every content script.

- **ai02-context promoted (AI Productivity 3 of 10).** `src/content/ai-productivity/ai02-context.json`,
  **58,134 bytes** byte-exact against the pre-write prediction (sha8 `edf4be07`, no trailing newline;
  the only JSON escapes are newlines). Lessons: `ai-context-budget` (sandbox + context-diagram),
  `ai-rag-grounding` (context-diagram + sandbox), `ai-memory-projects` (trade-off + sandbox) — pairs
  exactly as `topics.json` specifies. Prose/raw under **both** methods: **1661/1686**, **1645/1668**,
  **1650/1677** (intermediate floor 1600). Three token-scanner labs verified by exact Python port:
  order-invariant over **all 5040 / 720 / 5040 permutations**, the audit's own single-space reversed
  probe identical, **13/13** tolerant separator forms each, **34/34 and 35/35** garbage inputs never
  throw and always emit a verdict, **0 dead keys** under the audit's perturbation+removal *and* under
  the stricter echo-ignoring check, **all four verdicts reachable per lab**. Both flow diagrams
  (8n/8e each) pass every ported `DiagramSchema` rule — acyclic, connected, no orphans, one input,
  at least one output, the single decision has two labelled branches. Trade-off: 4 unique options,
  metrics 1-10, requireJustification, direction stated. Numbers computed first: history 24x700 =
  **16800**, used **25000**, utilisation **78**, headroom **5000**; compaction to **5540** history and
  **13740** used at utilisation **42**, headroom **16260**; corpus **4,000,000** vs **4800** retrieved;
  recall ceiling floor(85x90/100) = **76**; ten 800-token docs = **8000** fit and beat k=20; parent
  **21000**, per-subagent **1700**, total **27800** vs **107000** shared, saving **79200**; a 1200 ->
  6000 token project file adds **4800** per call = **96,000,000** extra tokens at 20000 calls.
  Disclosures: all three first drafts were under floor (1162/955/1024 prose) and gained real sections,
  not padding; the retrieval lab's `window` key was **dead under the strict probe** at the default
  config, so a `retrieval-headroom-tokens` line was added; a variable-name collision in the
  verification sandbox clobbered two markdown extras with lab bodies and an assert caught it before
  assembly. Every rate is a **declared illustrative constant**, not a measurement, and the prose says
  so. Prereqs are the within-track chain only (`ai-prompt-iteration`, then the module chain);
  `be-prompting`/`be-providers`/`be-rag` remain reuse references, not wired prerequisites. No
  `trackMap` edit, no test pin changed. Census **99 modules / 325 lessons / 668 widgets**.

- **ai03-controls-eval promoted (AI Productivity 4 of 10).** `src/content/ai-productivity/ai03-controls-eval.json`,
  **61,816 bytes** byte-exact against the pre-write prediction (sha8 `f0a28418`, no trailing newline;
  the only JSON escapes are newlines). Lessons: `ai-sampling-controls` (sandbox + trade-off),
  `ai-structured-output` (mutator + sandbox), `ai-evals` (sandbox + trade-off) — pairs exactly as
  `topics.json` specifies. Prose/raw under **both** methods: **1777/1798**, **1768/1790** (intermediate
  floor 1600) and **2166/2192** (advanced floor 2000). Three token-scanner labs verified by exact Python
  port: order-invariant over **all 720 permutations each in BOTH newline and single-space form**, the
  audit's own reversed probe identical, **13/13** tolerant separator forms each, **36/36** garbage inputs
  never throw and always emit a verdict, **0 dead keys** under the audit's perturbation+removal *and*
  under the stricter echo-ignoring check, **all four verdicts reachable per lab**. The `validateRow`
  drill is **broken 3/6 -> fix 6/6** (fails tests 2, 3, 4), bugs independently isolated by partial-fix
  ports: presence/type/range-only still fails {3,4}, enum-only still fails {2,4}. Both trade-offs:
  4 unique options, metrics 1-10, requireJustification, direction stated. Numbers computed first:
  variance floor(7x90/100) = **6** so extraction accuracy **88** vs **94** at temperature zero; cap 128
  truncates **41%** (accuracy 68), the same cap on drafting truncates **57%** (accuracy 54); monthly cost
  **10.68 USD**, five-sample majority **31.80 USD**; prompted+repair **1130 calls / 58.99 USD** against
  schema+strict **1010 calls / 52.73 USD** — the stricter contract is *cheaper* than the weaker one plus
  repairs; strict=no coerces **30 rows in 1000**; eval SE **3.8** and **+/-7.6** at fifty cases, **609**
  cases for +/-2.0, SE **0.9** / **+/-1.8** at eight hundred; calibrated kappa 70 deducts 3 (trusted 89,
  **220** escapes/2000) vs uncalibrated flat 8 (trusted 84, **320**) — a **100-escape** monthly difference;
  a judged 800-case run costs **34.56 USD**, twenty runs **691.20 USD**. Disclosures: the worker
  **recycled mid-turn and wiped the session**; all three markdowns and all four code strings were
  re-declared and **sha8-matched their verified anchors exactly** before assembly. Both intermediate
  first drafts were under floor (1495 / 1435 prose) and gained real sections, not padding. One guard
  probe of mine was wrong rather than the lab: `budget=999999` is inside 1..10000000, confirmed with
  `budget=0`. The port asserts `floor(sqrt(x)) == isqrt(floor(x))`, so the standard-error line carries no
  float drift. Every rate, accuracy and bias allowance is a **declared illustrative constant**, not a
  measurement, and the prose says so. Prereqs are the within-track chain only (`ai-memory-projects`
  probed live by empty-diff, then the module chain). No `trackMap` edit, no test pin changed.
  Census **100 modules / 328 lessons / 674 widgets** — 100 bundle files counted on disk; `re01-hooks`
  and `dsa06-techniques` re-probed: still staged (8 react bundles, 9 dsa bundles). `gen:catalog` LAST.
- **`ai04-safety` LIVE** (`src/content/ai-productivity/ai04-safety.json`, **36,822 bytes byte-exact**;
  predicted whole-file sha8 `03cfa300`; no trailing newline; escape census **only `\n`** — 310 of them,
  zero backslashes or double quotes in any authored string). 2 lessons / 4 widgets, pairs exactly as
  the plan specifies — **`ai-data-privacy` is beginner**, not intermediate. Prose/raw under **both**
  count methods: `ai-injection-defense` **1839/1862** (floor 1600), `ai-data-privacy` **1334/1353**
  (floor 1200). The **`gateCall` drill** is broken **3/6** → fix **6/6** (fails tests 2, 3, 4) with the
  two bugs **independently isolated** by partial-fix ports: origin-only still fails {3,4}, path-only
  still fails {2,4}. **Design note worth keeping:** an early-return gate makes a *needs-both-fixes*
  test impossible, because the first check short-circuits the second — the gate accumulates every
  denial reason instead, which is also better UX. The **paste-safety lab** uses the house token
  scanner from the start: order-invariant over **all 720 permutations** in both newline and
  single-space form, the audit's own reversed probe identical, **13/13** tolerant separator forms,
  **40/40** garbage inputs never throw and always emit a verdict (prototype keys safe via the explicit
  whitelist), **8/8** named guards fire, **0 dead keys** under the audit's own perturbation+removal
  rule, and all four verdicts reachable (`IDENTIFIERS EXPOSED` / `TRAINING COPY` / `RETENTION WINDOW`
  / `CLEAN PASTE`). Both trade-offs: 4 unique options, metrics 1-10, `requireJustification`, direction
  stated; **prompt hardening** and **pasting the raw log into a personal account** are the honest
  anti-options, and the binding axes (blast radius; what leaves the device) are named in the
  explanation rather than smuggled into a metric. Numbers computed first: 50 docs/day x 30 =
  **1500**/month and 1-in-500 → **3** hostile inputs/month; 0.95^10 = **59.9%**; 200 refunds/day x
  40 USD = **8000 USD/day** exposure; 500 rows x 4 identifiers = **2000**, 90% coverage leaves **200**
  residual, `ceil(2000/60)` = **34** minutes; 5000 rows = **20000** identifiers and **334** minutes =
  **5.57 h**; max lab integer **2,000,000** ≪ 2^53. **Disclosure:** under a *stricter* dead-key rule
  that ignores the echoed config line **and** the guard notes, `mode` shows no change — a **probe
  limitation, not a lab defect**, because the audit's only perturbations for a non-numeric enum are
  invalid values that fall back to the default; `mode` was proved live directly (`raw` and `local`
  each change several computed lines). Both first drafts were under floor (1624 / 983 prose) and
  gained *real* sections — tool output is untrusted too and the autonomy ladder; placeholders that
  keep the answer useful, screenshots and attachments, checking the answer, and the rotate-first
  incident response — not padding. Every rate is a **declared illustrative constant**, and the prose
  says so. Prereqs are the within-track chain only (`ai-evals` read live on disk, then
  `ai-injection-defense`); `be-mcp`/`be-agents` stay reuse references, not wired prerequisites. No
  `trackMap` edit, no test pin changed. Five positive seam probes returned an **empty diff**; the
  negative control was absent. Also fixed a **stale README line** that still claimed ai-productivity
  was 3 of 10 / 9 lessons / 18 widgets. Census **101 modules / 330 lessons / 678 widgets** — 101 bundle
  files counted on disk; `re01-hooks` and `dsa06-techniques` still staged. `gen:catalog` LAST.

- **`ai05-agents` LIVE** — `src/content/ai-productivity/ai05-agents.json`, **43,005 bytes byte-exact**
  (pre-write prediction = disk via `get_file_info`; predicted whole-file sha8 `7ad9c350`; no trailing
  newline; escape census **only `\n`**, 251, zero non-ASCII). 2 lessons / 4 widgets, pairs exactly as
  planned: `ai-agents-workflows` **advanced** [context-diagram, trade-off] and `ai-agentic-research`
  **intermediate** [trade-off, sandbox]. Prose/raw under **both** methods: **2119/2136** (floor 2000)
  and **1686/1701** (floor 1600). The **8n/8e flow** passes every ported `DiagramSchema` rule; the
  loop-back is deliberately **not an edge** because a flow must be acyclic, so one turn is drawn and
  the re-entry lives in prose and in the end node's description. The **research-quality lab** uses the
  house token scanner from the start: order-invariant over **all 720 permutations in both newline and
  single-space form** (1440 cases, 0 mismatches), the audit's reversed probe identical, **13/13**
  tolerant separator forms, **36/36** garbage inputs never throw and always emit a verdict, **6/6**
  named guards, **0 dead keys** under the audit's perturbation+removal rule, all four verdicts
  reachable. Both trade-offs: 4 unique options, metrics 1-10, `requireJustification`, direction stated.
  Numbers computed first: catalog tax **86,400** vs **28,800** tokens per forty-call task; transcript
  **47,000** input tokens over ten turns vs a workflow's **7,800** (**6.03x**); **177** vs **34** cents
  per attempt; 0.95^10 = **59.9%**, 0.98^10 = **81.7%**, 0.99^3 = **97.03%**, so cost per successful
  task is **296** vs **35** cents (**8.44x**); at 95% per step only **2** steps stay above 90%;
  **40** approval minutes vs **800** minutes of full review. Lab defaults **141** cents / **12 of 20**
  claims supported / **0** residual, and the teaching result is that `deep` costs **276** cents
  (**1.96x**) for the **same twelve** supported claims because the primary-source count never changed.
  **Two defects caught before shipping:** marker parity found lesson 1 missing its trade-off marker;
  and `primary` was genuinely insensitive to a +1 perturbation as a *percentage* of a 20-claim report,
  so it was redesigned as a **count** of primary sources (two claims each, clamped to pages fetched),
  which makes it live under the strict rule too. **Disclosures:** the worker **recycled mid-turn and
  wiped the session**; every authored string was re-declared and the re-assembled bundle matched the
  verified prediction **byte-for-byte**. Under the stricter echo-and-note-ignoring rule `mode` shows no
  change — a **probe limitation** (the audit only perturbs a three-value enum with invalid values that
  fall back to the default); `mode` was proved live directly (`single` moves 10 computed lines, `deep`
  moves 6). Both first drafts were under floor (1792 / 1364) and each gained **two real sections**, not
  padding. Every rate, reliability and coverage figure is a **declared illustrative constant**. Prereq
  `ai-data-privacy` probed live by empty-diff; five positive seam probes empty-diff, negative control
  absent. No `trackMap` edit, no test pin changed. Census **102 modules / 332 lessons / 682 widgets** —
  102 bundle files counted on disk; `re01-hooks` and `dsa06-techniques` still staged. `gen:catalog` LAST.
- **ai10-engineering promoted** — `src/content/ai-productivity/ai10-engineering.json`, **56,752 bytes
  byte-exact** (sha8 `c4043dde`; escape census only `\n`). 3 lessons / 6 widgets:
  `ai-code-review` **intermediate** [trade-off, mutator], `ai-spec-to-code` **advanced**
  [context-diagram, trade-off], `ai-debugging` **intermediate** [mutator, sandbox]. Prose/raw under
  **both** methods: **1672/1704**, **2036/2079** (floor 2000), **1626/1668**. Two drills, each
  **broken 3/6 -> fix 6/6** with independently isolated bugs: `reviewTier` quantifiers (first-file vs
  any-file, any-low vs every-low; fails {2,3,6}, partial fixes fail {3} and {2,6}) and `topAppFrame`
  (library-skip and innermost-first ordering; fails {2,3,5}, partial fixes fail {3,5} and {2,5}, one
  test needs both). **A first `topAppFrame` test set was rejected by execution** because the bugs
  cancelled on its isolation test; redesigned before shipping. The **debug-workflow lab**: 720
  permutations in newline AND single-space form, 13/13 separator forms, 40/40 garbage inputs, 8/8
  named guards, 0 dead keys under the audit rule and a stricter direct-flip check, all four verdicts
  reachable — the guessing loop is cheaper per attempt (24 vs 34 min) and dearer per fix (40 vs 36),
  and bisect ties at 1024 commits and loses at 2048. The **8n/7e spec-to-verified-slice flow** passes
  every ported rule; the retry loop is code, not an edge. Both trade-offs 4 unique options, metrics
  1-10, `requireJustification`, direction stated. Numbers computed first: 480 vs 210 review min/week,
  tests-only 400 effective; spec 265 vs vibe 510 min, break-even 55/240 = 22.9%; slicing 3.33 vs 4.12
  units (19% less). **Disclosures:** the worker recycled mid-turn; every string re-declared and
  sha8-matched before assembly. Two first drafts under floor gained real sections, not padding.
  Every rate/minute/probability is a **declared illustrative constant**. Prereqs within-track chain
  only (`ai-agentic-research` probed live). Five seam probes empty-diff, negative control absent.
  No `trackMap` edit, no test pin changed. Census **103 modules / 335 lessons / 688 widgets**.
  `gen:catalog` LAST.

- **`ai11-professional` LIVE** — `src/content/ai-productivity/ai11-professional.json`, **63,290 bytes
  byte-exact** (prediction = disk via `get_file_info`; sha8 `0b584595`; no trailing newline; escape
  census only `\n`, 428). Written in **two passes** — lessons 1–2 as a complete valid bundle
  (**41,216 bytes**, sha8 `825ab5d3`, confirmed on disk), then lesson 3 appended by a **unique**
  anchored edit whose reconstruction was proven equal to the predicted full text **by execution
  before writing**. 3 lessons / 6 widgets, pairs exactly as planned; prose/raw under **both** methods
  **1716/1738**, **1674/1698** (floor 1600), **2142/2178** (floor 2000). Both labs use the house token
  scanner from the start: **720/720 permutations each in newline AND single-space form** (1440 cases
  per lab, 0 mismatches), the audit's reversed probe identical, **14/14** separator forms,
  **43/43** garbage inputs safe, **10/10 and 11/11** named guards, **0 dead keys** under the audit rule
  *and* a stricter direct-flip check, every verdict reachable. The writing lab prices verification at
  **48 of 78** minutes and shows skipping it costs **150** effective (drafting without checking:
  **258**). The summary lab's teaching inversion: the **ten-percent** record is both faithful *and*
  cheaper (**33** min vs 45) because the recovery step disappears — and a fixed ratio is **worse for
  short meetings** (30 min drops 15 of 20). The **8n/8e automation flow** passes every ported rule;
  the queue loop and retry policy are code, not edges. Three trade-offs, 4 unique options each,
  metrics 1–10, `requireJustification`, direction stated. Automation numbers: the gate trades
  **10** approval minutes for **108** minutes of remediation (**10.8×**), and cost per successful
  irreversible task is **≈228** cents ungated vs **≈23** gated. **Disclosures:** the worker recycled
  mid-turn; all five authored strings re-declared and **sha8-matched** (MD1 `2ba14bae`, MD2 `c015495f`,
  MD3 `2804558f`, LAB1 `22cb381d`, LAB2 `3c3ce0ba`). All three first drafts under floor gained **real**
  sections, not padding. Every rate is a **declared illustrative constant**. Prereqs within-track chain
  only (`ai-debugging`). No `trackMap` edit, no test pin changed (decade 1, Workflows).
  Census **104 modules / 338 lessons / 694 widgets** (104 bundles counted on disk). `gen:catalog` LAST.
- **ai40-projects LIVE** — `src/content/ai-productivity/ai40-projects.json`, **42,751 bytes byte-exact**
  (predicted sha8 `c62e21db`), written in two passes (19,781 then a unique anchored append), both sizes
  confirmed by `get_file_info`. 2 lessons / 4 widgets as planned; **both carry a 100-point rubric**
  (passScore 60, correctness 40 = round(40 x gates/12)) with the brief **inline** (6 milestones, 12 gates,
  6 drills) so no companion path can dangle. Prose/raw both methods: 1800/1817 and 2100/2120.
  `releaseGate` drill **3/6 -> 6/6** (fails 2,3,4), bugs isolated by partial-fix ports (boundary-only
  fails 3,4; regression-only fails 2,4); **test 4 needs both** — the gate returns an ordered reason list
  because a boolean would let two opposite-direction bugs cancel. 8n/8e flow passes every ported rule.
  **Rubric-group trap:** `rubric.test.ts` pinned THREE groups (8+4+4=12) and would have failed 16 vs 18,
  so a FOURTH group `AI_PROJECT_IDS` was added with its own all-or-nothing pin and shape check. Adding
  graded lessons REQUIRES updating that pin in the same pass. `PHASE_LABELS['ai-productivity']` already
  had `4: 'Projects'` (read on disk) — no `trackMap` edit. Prereqs probed live: `ai-automation`,
  `ai-evals`, `ai-agents-workflows`, `ai-injection-defense`. Census **105 modules / 340 lessons / 698
  widgets** (105 bundles counted on disk by glob). `gen:catalog` LAST.
- **ai50-mastery LIVE — AI PRODUCTIVITY COMPLETE (10 of 10)** —
  `src/content/ai-productivity/ai50-mastery.json`, **48,242 bytes byte-exact** (predicted sha8
  `756901ac`), written in two passes (23,485 sha8 `e3475414`, then a unique anchored append), both
  sizes confirmed by `get_file_info`. 2 lessons / 4 widgets as planned: `ai-review-core`
  intermediate [socratic challenge, trade-off] and `ai-interview-fluency` advanced
  [socratic interview, trade-off]. Prose/raw both methods: **1754/1779** and **2071/2091**.
  **Both banks are authored question/modelAnswer pairs** (8 challenge, 6 interview) so the offline
  self-check and self-run forms are real rehearsals with no provider — the open-curriculum mandate.
  Both trade-offs: 4 unique options, metrics 1-10, `requireJustification`, direction stated; the
  honest anti-options are re-reading / build-only and cutting-evals / cutting-gates. No sandbox and
  no mutator here, so the token-scanner rule does not arise. Numbers computed first: the **62-day**
  ladder costing **80 minutes**, interleaving's **20/10 vs 16/15** out of 24 cards, SE **2.1** and
  **±4.2** at 200 cases with **865** needed for ±2.0, the **76%** grounded-answer ceiling, and
  **3,510 vs 2,430 USD/month** for six vs three retrieved documents. **Disclosures:** the worker
  recycled mid-turn; both markdowns re-declared and **sha8-matched exactly** (`986bd480`,
  `9d656dfe`). Both first drafts cleared their floors **without padding**. Every rate is a
  **declared illustrative constant**. Prereq `ai-proj-prompt-library` probed live on disk.
  `trackMap.phases.test.ts` pins **only** backend labels/counts, so no test pin changed;
  `PHASE_LABELS` band 5 was **not re-probed** this turn (recorded as `5: 'Mastery'`; an unlabelled
  band falls back to `Phase N`, verified by that test). Census **106 modules / 342 lessons / 702
  widgets**. `gen:catalog` LAST.

- **2027-01-03 — script retirement + the handle-test correction (no content authored).**
  **Both staged promotions are now applied by the owner**: `re01-hooks` (66,528 bytes) and
  `dsa06-techniques` (86,369 bytes) are live, so **React is 9 of 9** and **DSA is 10 of 10**.
  The owner also ran `fix-re00-lab-scanner` (3 labs), `fix-design-systems-rail` (v1.3.0) and
  `convert-architecture-diagrams --write` (**8 converted, 5 refused**). Live census:
  **108 modules / 350 lessons / 718 widgets**, catalog 249,601 bytes; `validate:content` OK,
  `tsc -b` clean, `lint` 0 problems, all 350 lessons above their floor.
  **The one red test was my assertion, not the component.** `ContextDiagram.test.tsx`'s new
  side-port test used `data-id.endsWith('-tl')`, but React Flow publishes
  `data-id` as `${nodeId}-${handleId}-${type}` — the authored id is a **segment**, never the
  tail (`gov-tl-target`). Proof from code already on disk: the queried element carries
  `data-node-type="service"`, and `DiagramNodeComponent` renders `tl`/`tr`/`sr` under
  `isService`, so the ports necessarily exist. The older diamond test passed because it used
  `toContain`. Fixed by asserting the **format-independent census** (hexagon 5 anchors:
  targets top/left/right, sources bottom/right; diamond 4: target top, sources
  bottom/left/right) plus a segment-tolerant id check. No component change.
  **14 applied one-shot scripts moved to `_removed/scripts/`** with a `README.md` recording
  what each did and the evidence it was applied; `scripts/` is now **11 standing files**.
  `eslint.config.js` adds `_removed` to `globalIgnores` (quarantine must never lint).
  README corrected: React/DSA rows now ✅ Complete, census 108/350/718, and the three
  per-track widget counts that had **excluded the six `html-preview` widgets** are fixed
  (backend 259→260, SA 60→61, frontend 104→108) — the rows now sum exactly to 718.
  **Not done:** the §10 per-track status lines for react/dsa in this file were not located
  (184 KB) and may still read 8/9 and 9/10 — this entry supersedes them. The 5 refused
  diagrams (`fe-pwa`, `sa-clean-architecture`, `sa-c4-adrs` hub maps; `sa-presentation`
  cyclic; `sa-distributed-styles` no gain) still need hand-authoring.
