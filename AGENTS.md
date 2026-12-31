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
script.** Propose a Vitest-powered solution before proposing a new script. The two existing
scripts are build/audit *transforms*, not validation: `scripts/word-audit.mjs` (measured word
audit) and `scripts/prerender.mjs` (per-lesson SEO HTML, run by `npm run build`).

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
src/components/universal/   the 5 widgets (Sandbox, Mutator, TradeOff, ContextDiagram, SocraticChat)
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
- **Pending content scripts (2026-12-31, staged, owner to run):** scripts/fix-review-errors.mjs (the 2 sd
  prose-method floor ERRORs: sd-edge-patterns 1969, sd-case-crawler 1990) and scripts/backend-prose-topup.mjs
  (the 37 backend prose-method floor WARNs; one real field-note section each, pre-verified >= floor+34 under BOTH
  count methods, scoped raw surgery + version bump + backup + idempotent). After running: npm run gen:catalog,
  then npm run audit:words -- --write and node scripts/review-sd-sa.mjs (expect 0 ERROR / 0 backend prose WARN).
- **frontend** — PLANNED. Draft: `src/content/_drafts/frontend/{PLAN.md,topics.json}`
  (18 modules / 52 lessons / 104 widgets; roadmap.sh/frontend, 113 slugs mapped 0-missing/0-dup).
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
- Display order is `TRACK_ORDER` in `graph.ts` (backend, system-design, software-architecture, dsa, frontend,
  fullstack, ai-productivity); phase labels for the new tracks are in `trackMap.ts` `PHASE_LABELS`.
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
