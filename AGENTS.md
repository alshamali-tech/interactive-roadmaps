# AGENTS.md — working notes for AI coding agents in this repository

Read this before changing code. Every claim below was verified against the tree; if you
find one that is no longer true, fix this file in the same commit.

## What this project is

**Interactive Roadmaps** — a zero-backend React 19 + Vite + TypeScript SPA that turns
articles/roadmaps into interactive engineering courses. No server, no database, no accounts:
settings and learner progress live in `localStorage`, generated courses in IndexedDB
(Dexie), and AI calls go straight from the browser to OpenAI / Groq / Ollama.

Design philosophy worth preserving: **no custom CLI scripts, no build complexity, works
offline.** Propose a Vitest-powered solution before proposing a new script.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` (port 5173) |
| Full test suite | `npx vitest run` — expect 56 files / 892 tests, 890 green, 2 skipped |
| Single file | `npx vitest run src/engine/stagePipeline.test.ts` |
| Typecheck | `npx tsc -b` (must be clean; **run it — Vitest strips types without checking**) |
| Build | `npm run build` (`tsc -b && vite build`) |
| Lint | `npx eslint <paths>` — see baseline warning below |
| Validate authored content | `npx vitest run src/engine/contentValidation.test.ts` |
| MCP server self-check | `node mcp-server/server.mjs --smoke` |

`vitest --reporter=basic` no longer exists in Vitest 5; it fails at startup. Use the default.

## Layout that matters

```
src/engine/     aiService, courseGenerator, stagePipeline (S1), stagePrompts (S2),
                stageContext (S3), stageValidators (S4), stageAssembler (S5),
                modelCapability (S6), generationHistory + generationSession + retry (S8),
                lessonParser, extractor, prompts, diagramPrompts, diagramGenerator,
                generatorSchema (all Zod schemas), registry, contextManager (chat
                trimming, NOT the stage tracker), chatHistory, chatPersona,
                challengePrompts, localCourses (Dexie), backup, analytics, mcpBridge,
                webllm, settings, progress, studySession + studyStore,
                contentValidation.test.ts, liveAbCheck.test.ts (env-gated)
src/components/universal/   the 5 widgets
src/components/core/        SettingsModal, MarkdownRenderer, FloatingAITutor,
                            GenerationProgress + progressStages, ErrorBoundary,
                            DataBackupPanel, LearningStatsPanel, StudySessionBar,
                            McpDraftsPanel
src/components/layout/      Header, Sidebar, Layout, themeStore, sidebarStore,
                            navItems.ts (the one section list)
src/components/core/        ... + settingsGate.ts (openSettings(), so any component
                            can raise the Settings dialog)
src/pages/                  Home, Lesson, CourseGenerator, MyCourses, CustomCourse,
                            Study (/study — Prof. Stack)
src/lib/        utils (cn), diagramLayout + tokenCounter + tradeOffScenarios
                (widget internals), wordStats (the one countWords/stripMarkdown)
src/content/    authored curriculum modules (+ _drafts/)
src/curriculum/ graph.ts (tracks/modules/lessons), schema.ts — types DERIVED from
                generatorSchema's Zod via z.infer/z.input, not hand-written
mcp-server/     server.mjs (MCP stdio), bridge.mjs (loopback HTTP)
docs/           MCP_INSTRUCTIONS.md, MCP_SERVER_SETUP.md, OLLAMA_SETUP.md,
                ARCHITECTURE.md, EVALUATION.md — tracked, but only via `!docs/...`
                negations (see invariant 4)
```

## Non-obvious invariants (violating these causes silent breakage)

1. **Widget type keys are hyphenated**: `sandbox`, `mutator`, `trade-off`,
   `context-diagram`, `socratic-chat`. Specs and docs repeatedly write `context_diagram`,
   `trade_off`, `node_graph`. Underscore forms match **no** schema literal or registry
   entry, so the widget silently never renders — and neither `tsc` nor the validators catch
   it. `lessonParser` normalizes underscores on *input* only. If a spec says underscores,
   implement hyphens and note it.
2. **`src/engine/contextManager.ts` is not the staged-pipeline context.** It trims chat
   history for `aiService`. The S3 stage tracker is `src/engine/stageContext.ts` (the spec's
   filename was taken). Do not "fix" this by overwriting it.
3. **There is no `lessonLength` field** anywhere. Lesson size is
   `metadata.estimatedMinutes` (1–60); word budgets derive from it at 130 words/minute.
4. **`docs/` is ignored by `docs/*`, with each tracked file re-included by its own
   `!docs/NAME.md` negation.** A bare `docs` rule could never be negated per-file (the
   excluded parent directory is not re-entered), so the rule was changed to `docs/*`.
   A new doc is therefore **untracked unless you add a matching negation line** —
   `git add -f` alone leaves it invisible to the next clone.
5. **Validation entry point is a test, not a script.** `npm run validate:lesson` does not
   exist and cannot: plain Node cannot resolve this project's extensionless TS imports or
   the `@` alias. Use `src/engine/contentValidation.test.ts`.
6. **Staged generation is opt-in** (`settings.useStagedGeneration`, off by default). With it
   off, generation is the original single-call path; tier-based widget gating only applies
   inside the staged pipeline.
7. **Widget ids are generated by the parser** as `${lessonId}-widget-${n}`, and markdown
   must reference them (`<widget id="..." />` for static content, `:::widget <type>` blocks
   for AI-authored). A marker with no matching widget renders as dead text; a widget with no
   marker is never shown. `contentValidation.test.ts` checks both directions.
8. **`:::widget` syntax is whitespace-delimited** — `:::widget context-diagram`, never
   `:::widget{type="..."}`. The braced form matches no regex and is dropped in silence.
9. **Progress keys are shared.** Generated courses also use ids like `lesson-1`, so
   `CustomCourse` namespaces them as `custom:${courseId}:${lessonId}`; reusing raw ids would
   cross-mark static curriculum lessons complete.
10. **AI must always be mocked** in tests (`vi.mock('@/engine/aiService', ...)`), and every
    generation entry point takes `settings` as a parameter — nothing in `src/engine` should
    read `useSettingsStore` except `diagramGenerator`, which falls back to it deliberately.
11. **The bundle is split on purpose.** `App.tsx` lazily loads every route but `Home`, and
    `registry.ts` registers `mutator` + `context-diagram` lazily (they carry Monaco and
    @xyflow/react). That took first paint from 1,461 kB to ~490 kB. Two consequences: a new
    render site for a widget needs a `Suspense` boundary (`MarkdownRenderer` has one), and
    `vite.config.ts`'s `manualChunks` must stay limited to the eager react runtime — naming a
    lazy-only package there merges it back into the entry chunk.
12. **`src/lib/wordStats.ts` owns `countWords`/`stripMarkdown`.** Both the staged word budget
    and the study-chunk cap read it; a third local definition would silently disagree about
    whether a code block costs words.
13. **Study weak spots come from a `WEAK:` line the model writes.** `studySession.ts` instructs
    it in rule 2, `studyStore.appendTurn` parses it via `extractWeakSpots`, and
    `buildStudyMemory` feeds it back into the next prompt. Rename the marker in only one of
    those places and the loop goes quiet without failing.
14. **Analytics never leaves the device.** `analytics.ts` is a localStorage journal with no
    endpoint, no `fetch` and no timer; the earlier `setEndpoint`/`flush`/`startAutoFlush`
    trio was deleted rather than wired because a stored URL that study telemetry posts to
    needs human review, not an agent cleanup.
15. **A feature is not finished until something links to it.** Prof. Stack shipped with a
    prompt builder, a store and a bar and was still unreachable, because its only entry was
    a control inside a floating panel on one route. `src/components/layout/navItems.ts` is
    the single section list (header + drawer both render it) — add a route there, and
    `src/components/layout/navigation.test.tsx` will fail if a section loses its link.
    `src/engine/analytics.ts`'s event union is likewise a promise: a name in it with no
    emitter shows up as a dead row in `LearningStatsPanel`.

## House conventions

- Match the surrounding file; the codebase is consistent about typed functional components,
  `cn()` for classes, semantic Tailwind tokens (`bg-muted`, `text-foreground`) over raw
  palette colors.
- Comments: explain *why*, not what. Several files document deliberate spec departures at the
  top — keep that habit.
- Never mutate caller data (`fixCommonDiagramErrors`, `calculateDiagramLayout` return copies).
- Determinism matters in layout code: use code-point comparison, not `localeCompare`, which
  is locale/ICU dependent.
- React 19 supports `inert` as a prop — used for the closed mobile drawer.
- Child effects run before parent effects: `Layout` deliberately sets **no** `document.title`,
  each page owns its head via `usePageMeta`.

## Testing notes

- `environment: 'jsdom'` for all tests, setup in `src/test/setup.ts`, include
  `src/**/*.{test,spec}.{ts,tsx}`.
- jsdom has **no IndexedDB** — mock `./localCourses` (see `generationHistory.test.ts`) rather
  than relying on a real DB.
- React Flow renders nodes inside a `visibility: hidden` measured container in jsdom, so
  `getByRole` cannot see them; query by the published `data-node-type` / `data-icon`
  attributes instead (see `ContextDiagram.test.tsx`).
- Mock `window.matchMedia` per test and reset it in `beforeEach`; a leaked mobile mock makes
  desktop assertions depend on file order.
- Guard every async state write against unmount (`aliveRef` pattern in the pages).
- Rendering a **lazy route** needs a raised wait: RTL's `findBy*` defaults to 1 s, which
  passes for a single file and times out once the whole suite runs in parallel. Pass
  `{ timeout: 8000 }` (see `src/App.test.tsx`).

## Known-broken baseline (do not blame your change, but do not extend)

- `npx eslint src` is red repo-wide (51 errors, 3 warnings): mostly `no-explicit-any` in
  older tests and `react-hooks/set-state-in-effect` in `SettingsModal`, `Sandbox` and
  elsewhere. Lint **your** files individually and compare against that baseline instead of
  claiming lint is clean. `no-new-func` is on (error) and every intentional `new Function`
  carries a directive that says why — do not add one without that comment.
- `tsc -b` is incremental and has reported a stale clean result right after an edit. Trust
  the exit code of the run that follows a change, and re-run `npm run build` before
  concluding a file typechecks.
- `index.html` still ships `noindex, nofollow`; `public/robots.txt` matches it. Flipping to
  public indexing is a human decision, not an agent cleanup.
- Per-route SEO is limited by client-only rendering; real indexing needs build-time
  prerendering (see `docs/ARCHITECTURE.md`).

## Working tree hazards

- The user runs **more than one agent session against this same worktree**, and another
  session can commit or move files mid-task. Immediately before committing, re-check
  `git status --short` and `git log --oneline -3`, and confirm your edits survived by
  grepping for a signature identifier rather than trusting a diffstat.
- Commit locally. "Commit your changes" does **not** authorize pushing to `origin`.
- Do not revert or restage work you did not author; surface it instead.
- File writes report LF→CRLF warnings; harmless here.

## Where the authoritative rules live

| Concern | Source of truth |
|---|---|
| Content shapes / widget props | `src/engine/generatorSchema.ts` (Zod) |
| What agents may author | `docs/MCP_INSTRUCTIONS.md` |
| Rendered widget set | `src/engine/registry.ts` |
| Static curriculum | `src/curriculum/graph.ts` + `src/content/**` |
| Tier behaviour | `src/engine/modelCapability.ts` |
| Stage plan | `src/engine/stagePipeline.ts` + `stageContext.ts` |
| Diagram constraints | `DiagramSchema` superRefine in `generatorSchema.ts` |
