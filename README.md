# 🚧 Interactive Roadmaps

> **An open-source, interactive, zero-backend learning platform for Software Engineering, AI, and System Design — with AI-powered, staged course generation.**

### 🌐 [→ Try the Live Demo](https://interactive-roadmaps.pages.dev/)
Experience the platform in your browser — no installation required. Connect your own Ollama or API key in Settings to unlock the AI Tutor and Course Generator.

---

## 💡 Why This Project?

Traditional learning platforms treat you like a passive consumer. Watch a video. Read a tutorial. Copy code.

**We believe you learn by doing.** That's why every lesson is interactive. Every concept has a sandbox. Every question gets a Socratic tutor that guides you — never gives you the answer.

And because we use your own compute (local Ollama or your API keys), **no data is sent to us; you control your provider.** Content, progress and generated courses stay in your browser, and the provider you pick is the only service that ever sees a prompt.

One exception worth knowing: **"From URL" sends the URL to `r.jina.ai`**, a third-party reader, to fetch clean text past CORS and paywalls. It sees the URL and the page, not your prompts or keys. Use "From Text" to keep everything local. Only the first 15,000 characters of a source are used, and the generator tells you when it dropped the rest.

---

## ✨ Key Features

### 🏗️ Core Engine
- **Zero-Backend Architecture** — Hosted entirely on Cloudflare Pages. All state managed locally via Zustand and IndexedDB.
- **Bring Your Own Compute (BYOK)** — Connect your own OpenAI, Groq, or local Ollama instance. No API keys stored on our servers.
- **Offline-First Design** — Authored content, progress, generated courses and widgets all work
  with no network. A service worker caches the app shell, so a reload works offline too. **No
  lesson is ever blocked by an AI provider:** challenge and interview widgets fall back to an
  honest self-check mode (reveal the model answer, score yourself), and only the optional chat
  tutor and AI generation need a model (local Ollama keeps that fully offline).
- **Open curriculum** — no lesson locks. Prerequisites are shown as *Recommended first*, never
  as gates, so an experienced engineer can jump straight to any lesson. The sidebar shows one
  track at a time with a filter box, per-track progress and expand/collapse-all controls, and a
  **Track map** link opens the whole track as a visual React Flow map at `/track/:id/map`
  (modules as cards, edges derived from the lesson prerequisites, click to jump in).
- **Real code execution** — sandbox labs run JavaScript, SQL (SQLite via `sql.js`) and Python
  (CPython via Pyodide) entirely in your browser, each in an isolated Web Worker with no access to
  your API keys. The runtimes are bundled/vendored locally — never fetched from a CDN at runtime.
- **Find & retain** — `Ctrl+K` opens cross-lesson search over the whole catalog; completing a lesson
  enrolls it in a spaced-repetition queue at `/review` (Leitner boxes, self-graded). A **glossary**
  (`/glossary`, 90 terms) defines the shared vocabulary in plain language and cross-links both ways:
  every term links to the lessons that teach it, and each lesson shows "Key terms" chips back to it.
- **Graded capstones** — the eight guided projects carry their brief's 100-point rubric as an
  interactive panel: correctness auto-computes from the acceptance-gate count you record
  (`round(40 × gates/12)`), the repo/deploy/drill categories are honestly self-attested, and the
  widget activity you do in the lesson (drill fixed, lab run, trade-off justified) is collected
  automatically as supporting evidence. Bands: ≥90 distinction · 75–89 solid · 60–74 pass · <60 redo.

### 🧩 Universal Widget Engine
Instead of building 100 domain-specific UIs, we built **6 universal interaction primitives** that work across ANY roadmap:

| Widget | What It Does | Example Use Cases |
| :--- | :--- | :--- |
| **Sandbox** | Input → Process → Output — real **JavaScript / SQL / Python** execution in isolated workers | Prompt A/B testing, HTML rendering, live SQLite queries, CPython programs |
| **Mutator** | Fix broken code with hidden tests & progressive hints | Debugging Python, fixing SQL, correcting YAML |
| **Context Diagram** | AI-generated flow/architecture visualizer | RAG pipelines, System Design flows, Sequence diagrams |
| **TradeOff** | Decision matrix with scenario consequences & justification | SQL vs NoSQL, latency vs cost, architecture choices |
| **SocraticChat** | AI tutor with **Tutor / Interview / Challenge** modes — Interview & Challenge also run **offline** via self-check | Guided learning, mock interviews (self-run without a model), quick knowledge checks |
| **HtmlPreview** | A tiny live HTML/CSS/JS page the learner edits and runs in a **sandboxed iframe** (opaque origin + network-blocking CSP — it cannot read your keys or phone home) | Semantic structure, box model, flex-vs-grid, container queries, utility declarations, two-way binding by hand |

### 🧠 AI-Powered Learning
- **Socratic Tutor** — Built-in chat with an "Anti-Cheat" system prompt. The AI *guides* you to answers, never gives them away. On any lesson: the chat bubble bottom-right, or `Ctrl+J` (`Ctrl+K` is cross-lesson search).
- **Interview Mode** — Turns the chat into a progressive technical interview with scoring, a timer and a downloadable report. Start one from a study session's **Interview** button, or let a generated lesson place one with `mode: interview`.
- **Prompt Library** — 16 pre-built prompt starters to eliminate blank-canvas paralysis.
- **Study Sessions (Prof. Stack)** — a second teaching shape: instead of answering a question about
  the page, the tutor runs a chunked session where you **commit to a prediction before hearing the
  answer**, one case is carried across every chunk, and each chunk ends on a cliffhanger and stops.
  Reach it at **`/study`** (header, sidebar, or the landing page) to pick topic / domain / level and
  see what a session remembers; or from inside the AI Tutor panel's **Prof. Stack** tab while
  reading a lesson, which is the same store and the same loop.
  Sessions are **stored in your browser** (`studyStore.ts`): chunk position, transcript and weak
  spots survive a reload, a new session opens with recall questions from previous ones, and known
  weak spots get re-tested without warning — the model marks them with a `WEAK:` line when your bet
  was wrong, and the page shows the list as one-click follow-up topics. Reopening a topic continues
  it rather than starting over.
- **Export / import your data** — Settings → Your Data writes one JSON file containing generated
  courses, progress, study sessions and settings, so you can move to another device. **API keys are
  never exported — there is no opt-in.** An exported file is an emailed or synced file, and a key
  inside one is a leaked key. Keys are stripped on import too, so an older file cannot introduce one.

### 🎓 AI Course Generator (Staged Pipeline)
Turn any article, documentation page, or roadmap into a personalized interactive course — directly in your browser.

- **Two-Phase Generation** — Interactive Plan Review (user edits the syllabus) → Staged Lesson Generation.
- **Staged Lesson Generation** — Lessons can be generated in atomic stages (Introduction → Motivation → Explanation → Example → Widgets → Quiz → Summary → Review) with per-stage validation and one retry, so quality holds up even on weak local models. Stage count adapts to the detected model tier (S6). **Status:** implemented and integrated, but opt-in — enable it under Settings → Lesson Generation Pipeline (`useStagedGeneration`); it is off by default and any lesson whose staged run fails falls back automatically to the single-pass generator.
- **Concept Registry & Anti-Repetition** — `src/engine/stageContext.ts` tracks concepts introduced per stage and per course, word budgets, established terminology and an anti-repetition list; `stageValidators.ts` flags text that re-defines something already taught. **Status:** enforced inside the staged pipeline (opt-in). With the flag off, cross-lesson coherence is still prompt-level instruction only.
- **Model-Aware Adaptation** — Automatically adjusts stage complexity and widget availability based on whether you are using a weak local model (7B) or a strong cloud model (GPT-4/Claude).
- **Coherent Context Passing** — Each stage receives a structured context summary of previous stages to ensure narrative flow.

### 🏭 Content Authoring (For Maintainers)
- **JSON-first curriculum** — Authored lessons ship as pure-data `track-module` JSON bundles under `src/content/<track>/`, auto-merged by `src/curriculum/jsonTracks.ts` with no `graph.ts` edit. New tracks (System Design, Software Design & Architecture) are added the same way.
- **Agent playbook** — `AGENTS.md` is the single working contract for AI coding agents: the depth floors, lesson rubric, widget catalog, prerequisite-honesty rule, and the execute-to-verify protocol.
- **Validation is a test, not a script** — `npx vitest run src/engine/contentValidation.test.ts` parses every authored lesson with the full Zod schema and checks widget/marker parity. No custom CLI scripts to maintain.

### 🛡️ Production Hardening
- **Crash isolation** — A shared `ErrorBoundary` wraps every route (keyed by pathname) in addition to the per-widget boundaries, so a broken widget cannot blank a lesson.
- **Print / Save as PDF** — Each lesson has a PDF button using the browser's own print pipeline (`src/print.css`): real selectable text, no PDF dependency, app chrome and controls removed.
- **Split on first paint** — only the landing page loads eagerly; the lesson and generator routes, the markdown pipeline and the two heavy widgets (Monaco code drills, React Flow diagrams) arrive as separate chunks when a page actually renders them. The curriculum is a synchronous metadata spine (`catalog.gen.ts`) with lesson bodies lazy-loaded per bundle, so the entry chunk is ≈475 kB (≈144 kB gzipped) in the current build instead of carrying the whole ~1.2 MB content corpus — which matters most on the phone-with-no-signal case this project targets.
- **Offline support** — A service worker (`public/sw.js`) caches the app shell and hashed assets so a reload works without a network; AI calls are never cached. An offline banner explains what still works.
- **Deploy-safe chunk loading** — missing hashed assets return real 404s (`public/assets/404.html`, which keeps the SPA fallback intact), content-hashed `/assets/*` cache immutably for a year while HTML/shell revalidate (`public/_headers` with `!` resets so values never join), and a loop-guarded one-shot `vite:preloadError` reload in `src/main.tsx` recovers tabs that outlived a deploy.
- **Local-first analytics, with a reader** — `src/engine/analytics.ts` journals learning events in `localStorage` only, and `LearningStatsPanel` (on the My Courses page) renders them: lessons done vs authored, study chunks, and per-event counts as CSS bars. There is no endpoint to configure and no network call in the module — the journal can only ever be read on this device, and no prompt or typed content is ever collected. Clearing the journal is one button.
- **Resume interrupted generation** — `src/engine/generationSession.ts` persists the plan, source text and finished lessons as you go, so reloading mid-run no longer discards everything. The generator offers "Resume — N of M lessons done", regenerates only the unfinished slice, and clears the session on save or discard.
- **In-browser model (experimental)** — an optional WebGPU provider backed by the pinned
  `@mlc-ai/web-llm` npm dependency, code-split into a lazy chunk that loads only when selected.
  The runtime is bundled (no runtime CDN fetch); model weights still download on first use. It is
  hard-capped at the weak tier, so heavy widgets (diagrams, code drills) are never requested from it.
- **Accessibility** — Skip link, labelled icon buttons, `aria-live` generation status, focus traps in both dialogs, and a mobile drawer that is `inert` (not just off-screen) when closed. A full WCAG 2.1 AA audit has **not** been done.
- **Findable lessons (build-time prerendering)** — `npm run build` runs `scripts/prerender.mjs`
  after Vite: it writes one static HTML file per track and per lesson into `dist/` with the real
  title, description, canonical, OpenGraph tags, schema.org `Course` + `BreadcrumbList` JSON-LD
  and a readable no-JavaScript summary, plus a full `sitemap.xml`. Cloudflare Pages serves
  `lesson/<id>.html` at the clean URL `/lesson/<id>`, so crawlers and link previews get real
  per-lesson content; React replaces the summary on mount and `usePageMeta` keeps the head in
  sync during in-app navigation. Indexing is **on** (`index, follow` + `robots.txt` `Allow: /`,
  kept in sync). A branded `og:image` is generated at build (`scripts/og-image.mjs`), and the
  build also writes `catalog.json` + validates the ARD agent-discovery manifest
  (`public/.well-known/ard.json`). See [docs/EVALUATION.md](docs/EVALUATION.md)
  for what is measured versus asserted.

---

## 🗺️ Roadmaps

The **Backend Development** track ships complete (32 modules / 124 lessons / 260 widgets),
**System Design** is complete (11 modules / 45 lessons / 91 widgets, including the breadth expansion),
and **Software Design & Architecture** is complete (10 modules / 30 lessons / 61 widgets).
**Frontend** is complete (fe00-web-foundations + fe01-javascript + fe02-tooling + fe10-frameworks + fe11-state-data + fe12-styling + fe13-web-platform + fe14-meta-frameworks + fe20-testing + fe21-performance + fe22-accessibility + fe23-security + fe24-deployment + fe25-pwa + fe26-cross-platform + fe30-ai-frontend + fe40-projects + fe50-mastery live: HTML/CSS foundations, the JavaScript language core/DOM/async, package managers/linters/TypeScript/bundlers, the framework field and React components/state/routing, state ownership, query caches, GraphQL clients and browser auth, utility-first CSS/Tailwind and design systems, the web platform itself — storage costs and quotas, observers, workers and streams, custom elements with shadow DOM/templates/slots, and DevTools triage — then SSR/SSG/ISR and the meta-framework field: the four rendering modes and the hydration tax, the Next.js app router and its static-versus-dynamic decision, and choosing by the content-to-app ratio; then the testing discipline — the pyramid as a CI budget, component tests that query by role and wait honestly, and a thin Cypress/Playwright end-to-end cap run as a real pipeline; then performance — the three Core Web Vitals decomposed to their subparts, the load convoy priced in round trips and bytes, and lab-versus-field measurement with percentile budgets and CI gates; then accessibility — WCAG/POUR and semantic-first ARIA, the tab order and focus management, contrast as WCAG arithmetic, and a layered testing practice of axe-in-CI plus keyboard and screen-reader passes; then security — the same-origin policy as a read wall, XSS classes and per-sink escaping with URL allowlists, layered CSRF defenses, clickjacking/tabnabbing/third-party script risk, and the security-header contracts: exact-origin CORS allowlists, preflight cache economics, CSP rollout through report-only, HSTS, and COOP/COEP; then deployment — build outputs and content-hashed filenames, the SPA fallback with honest asset 404s and the stale-tab recovery, cache headers matched to filenames, build-time env vars, previews and atomic rollbacks, and the hosting-platform field: CDN hit-rate economics, s-maxage and stale windows, isolate-based edge functions, origin shields, and choosing a platform shape; then PWAs and service workers — the capability bar of HTTPS/manifest/service worker, installability and the offline shell with its borrowed storage, push and background sync as permission-gated engagement tools, the worker install-wait-activate-claim lifecycle and the mixed-version trap, the per-resource caching strategy menu with a strategy lab, versioned and atomically precached caches, idempotent replay, and the update discipline that composes with honest asset 404s and a guarded reload; then cross-platform delivery — the mobile spectrum from webview to bridge/JSI and the store rules, and the Electron/Tauri process model priced by a runtime-economics lab; then AI-assisted frontend — the three tool shapes and a generation-and-review loop priced by a review-budget lab, refactoring with green tests as referee, and building AI features into the UI with a streamed-answer state machine and a streaming UX lab, model output treated as untrusted input; and finally four graded projects — a URL-state dashboard, an integer-cent storefront with a perf budget and an accessible checkout, a realtime collaborative board graded by two-browser convergence gates, and an offline-first production PWA capstone with a fail-closed CI budget gate — each carrying its brief's 100-point rubric as an interactive panel). **Frontend is complete — all 18 modules live**, closing with mastery and interview rehearsal: an offline eight-question retrieval bank over the six core areas with a two-bug chunk drill and the Leitner spacing schedule, a timed senior system mock with a six-question offline bank and a commit-under-pushback architecture trade-off, and machine-coding drills (autocomplete, modal, star rating) under a thirty-minute protocol with a five-question offline interview bank.
**React** is complete — all 9 modules / 24 lessons / 48 widgets live — re00-react-foundations is live (components/JSX/props-vs-state, rendering/conditional UI/lists & keys/events, composition/effect-era lifecycle/refs/render-props/HOCs, and CLI tooling & Vite: 4 lessons / 8 provider-free widgets), and re02-routing-state is live (client routing as a pattern table + ranked matcher + outlet, nesting as a correctness tool, loaders that fetch before render, search params as shareable state and route-level code splitting; then the three homes of state, why context broadcasts, selector stores and the reference-equality trap that erases their advantage: 2 lessons / 4 provider-free widgets). re01-hooks is live (state and the effect cleanup contract, context versus reducer, memoization and refs, and custom hooks as the extraction rule: 4 lessons / 8 provider-free widgets). re03-styling-ui is live (utility-first versus scoped versus zero-runtime styles and the override contract — why a utility stylesheet is ordered by the framework rather than by your class attribute, so conflict groups rather than string order decide whether a caller wins; packaged versus copy-in component libraries, the token-theme-slot layers and a declared bundle-cost model; then headless primitives that own behaviour and accessibility while you own the look, with the disclosure attribute contract and the four behaviours that make a dialog more than a div with a backdrop: 3 lessons / 6 provider-free widgets). re04-data-forms is live (a query cache as subscriptions rather than a fetch wrapper — the four request states, cache keys as the whole design, separate fresh and stale windows, deduplication and the three mutation strategies, priced by a request-count lab; a normalized GraphQL cache where identity is the price of admission, fragments are a local data contract and one write reaches every view; then forms, where ownership of a value decides the render bill, validation timing decides the feel, and a two-bug drill fixes the truthiness and boundary defects that ship constantly: 3 lessons / 6 provider-free widgets). re05-types-testing is live (TypeScript as build-time proofs that are erased before the browser runs — discriminated unions and a never check inside the zone, a schema parse at every boundary where data enters, and a two-bug drill on the truthiness and unchecked-enum defects an as-cast can never catch, with a union-exhaustiveness lab; then the React test layers — the runner versus the query layer, role queries as a free accessibility audit, the get/query/find contract drilled as a two-bug fix, honest async and what to mock, and a thin real-browser cap priced against CI time and compounded flakiness: 2 lessons / 4 provider-free widgets). re06-frameworks-server is live (what a meta-framework actually owns — routing, render location, data plumbing and the deploy contract — the server boundary as a serialization boundary, so props must be serializable and behaviour belongs to client components; three routing models priced by build time versus cores versus cache hit rate, islands and the declared per-kilobyte hydration cost, server actions as public endpoints, and dynamism that is contagious upward through a shared layout; then the three declarative answers for unfinished work, markup that must escape its container and a subtree that breaks — interruptible renders and why purity became mandatory, Suspense as a region rather than a loading boolean, boundary placement priced in healthy panels lost, portals that move DOM position without moving React position, and an error-boundary scope drilled as a two-bug retry fix that bumps the subtree key and caps attempts: 2 advanced lessons / 4 provider-free widgets). re07-animation-mobile is live (motion as the explanation of a change — a tween is a schedule and a spring is a simulation, which is why only one survives interruption; transform and opacity are compositor work while geometry forces layout every frame, priced by a timing lab against the 16 ms budget at 60 Hz and 8 ms at 120 Hz; FLIP buys layout animation for one reflow, and reduced motion is a requirement rather than a preference; then React Native, where the tree describes real platform views rather than a web view, the old serialized bridge gives way to direct calls, navigation is a platform stack rather than a URL, business logic shares while the OS edge does not, and managed versus bare decides who owns the native project: 2 lessons / 4 provider-free widgets). re08-mastery is live and closes the track's authoring (the exit: spaced retrieval over the React spine — the testing effect, the 62-day Leitner ladder worked against a six-week deadline, second-layer questions across the six core areas, an offline eight-question challenge bank, honest self-scoring with a miss log and the weekly blank-file drill, plus a maintenance-strategy trade-off; then the machine-coding interview rehearsed on a clock — the five-axis rubric, the forty-five minute protocol, clarifying questions that change the state shape, a worked undo/redo contract whose two forgotten bookkeeping steps break the second-undo demo, narration as a scorable skill, and a six-question offline interview bank: 2 advanced lessons / 4 provider-free widgets).
Six more tracks — **Computer Science Foundations**, **Full-Stack**, **Spring Boot**, **AI Tools & Prompting**, **Data Structures & Algorithms**, and **DevOps & Platform Engineering** —
are planned, in progress, or complete; **Spring Boot is complete (7 of 7 live: sb00-spring-core, the IoC/DI/AOP core, and sb01-spring-boot — starters, the class/property/missing-bean autoconfiguration guards with a worked DataSource and a properties lab, the embedded server's thread-pool ceiling, and actuators with the liveness/readiness split, the cardinality bill and an exposure-policy trade-off — and sb02-web-mvc — the DispatcherServlet request pipeline from handler mapping to message converters, validation at the boundary and the 400/415/406/405 triage with a two-bug handler-mapping drill, then the servlet contract underneath, JSP as a compiled servlet with Boot's executable-jar constraint, POST/Redirect/GET, and the server-rendered versus REST-plus-SPA decision priced for a small team — and sb03-data-jpa — the JPA persistence context as a first-level cache and unit of work, the four entity states with the flush-order and owning-side rules, lazy associations and the N+1 arithmetic drilled as a fetch-planning fix, and where the @Transactional proxy boundary really lives; then Spring Data's generated repositories and derived-query grammar, projections that prune columns, List/Slice/Page as a cost decision with a query-cost lab, the documented join-fetch pagination trap, and the JPA/JDBC/MongoDB module choice — and sb04-security — Spring Security's three delegation layers and first-matching filter chain, authentication versus authorization with the 401/403 translators, first-match URL rules drilled as a chain-order fix, method security and the ROLE_ prefix, password encoding and the CSRF/session decision; then OAuth2 resource-server JWT validation, the claim-to-authority converter, refresh and revocation, and the sessions-versus-JWT choice priced by the revocation window — and sb05-microservices-cloud — Eureka's lease-and-cache discovery with a computed staleness budget, gateway predicates and filters in first-match order on a reactive stack, a worked lb route, and the config server's fail-fast and refresh-scope traps weighed against what the platform already provides; then the call path — Feign as a real network call, nested timeout budgets, Resilience4j's decorator order and why every attempt is a recorded call, the breaker's numbers plus the slow-call threshold priced by a retry-storm lab, and Micrometer meters with bounded tags, the Observation API and trace propagation; and sb06-testing — how Spring tests actually work: slices that load only what a question needs, the application-context cache whose key (the MockBean set and the web environment included) decides suite speed with a context-cache-key drill, MockMvc without a socket, DataJpaTest and the H2-versus-Postgres dialect trap, Testcontainers for the paths that earn it, and a testing-strategy trade-off; then a timed Spring architecture interview with a six-question offline bank across IoC/data/security/cloud/testing/transactions and an injection-style trade-off — 15 lessons / 30 provider-free widgets)** and **DSA is complete (10 of 10 live)** (dsa00-foundations live: what data structures are and why they matter, then asymptotic complexity and amortized analysis — 2 lessons / 4 provider-free widgets, a structure-selection flow diagram, a growth-and-amortization lab and two decision trade-offs; dsa01-linear-structures live: dynamic arrays and the amortized append contract with insert/erase priced by distance to the end and the string-concatenation trap, linked lists with sentinels, the four-statement reversal and fast/slow pointers, stacks and queues as contracts with monotonic stacks and a ring buffer that never copies, and hash tables where chaining, open addressing, load factor and the linear worst case are all priced — 4 lessons / 8 provider-free widgets, three order-invariant labs, two fix-the-bug drills, a reversal flow diagram and two decision trade-offs; dsa02-sorting-searching live: the six-algorithm sorting catalog as a decision procedure — two complexity families, the comparison-sort lower bound, stability as a correctness property and quicksort's pivot cliff, priced by a comparison-count lab and a stability trade-off — then binary search built from one half-open invariant, the linear-versus-binary crossover, lower and upper bound as a pair, search on a monotonic answer and rotated arrays, with a two-bug boundary drill: 2 lessons / 4 provider-free widgets, two order-invariant labs and one stability trade-off; dsa03-trees-heaps live, the first advanced module: tree anatomy and the four traversals with the height bill of depth-first against the width bill of level-order, an explicit-stack rewrite that turns a stack overflow into a memory budget, and rebuilding a tree from two sequences; then the binary search tree invariant and what it buys over a hash table, the three delete cases, the degenerate chain priced on sorted input, rotations and the four imbalance cases, AVL against red-black, and why wide B+ tree nodes win on block storage, with a two-bug validator drill that carries the ancestor bounds; then heaps as pointer-free arrays with sift-up and sift-down, the counting argument that makes bottom-up heapify linear rather than linearithmic, top-k and two-heaps patterns, heapsort and decrease-key: 3 lessons / 6 provider-free widgets, two order-invariant labs, one 3/6-to-6/6 validator drill, an 8-node traversal-choice flow and two decision trade-offs; dsa04-graphs live: adjacency lists versus matrices versus implicit grids priced by density, BFS and its ring-order distance guarantee, DFS and the three-colour cycle test, the mark-on-entry rule that keeps a traversal linear, components and grid islands, and the two topological sorts; then shortest paths chosen by three questions — Dijkstra's exchange proof and the three-vertex negative-edge counterexample, heap versus array and the duplicate-entry trick, Bellman-Ford and negative-cycle detection, A* admissibility and consistency, and linear-time DAG paths; then MST and union-find — the cut property's exchange proof, Kruskal as a sort with a connectivity filter versus Prim as a frontier heap, path compression and union by rank as the two heuristics that together give the near-constant bound, and a two-bug Kruskal drill: 3 lessons / 6 provider-free widgets, three order-invariant labs, one 3/6-to-6/6 drill, an 8-node traversal-choice flow and a four-option routing trade-off; dsa05-advanced-structures live: tries as shared prefixes priced by the query rather than the corpus — the node bill across child representations, radix compression, the alphabet decision and the enumeration cap that makes autocomplete fast — plus suffix arrays for substring search on static text; then range aggregates under interleaved change, where prefix sums break, the lowbit trick makes a Fenwick tree thirty lines, a segment tree buys arbitrary associative aggregates for a constant, and lazy propagation turns a thousand-element range update into one logarithmic path; then the indexing family chosen by medium and concurrency — skip lists and the p that costs the same searches for a third less memory, B plus trees where fanout 1024 turns a billion rows into three page reads, 2-3 trees and ISAM named honestly, and latch coupling versus lock-free splicing: 3 lessons / 6 provider-free widgets, two order-invariant labs, two 8-node flow diagrams and two four-option trade-offs; dsa07-mastery live, the track exit: a timed mock coding interview rehearsed as a process rather than a quiz — the five scored axes, the forty-five minute budget and its thirty-minute compression, clarifying questions that change the algorithm, brute force priced out loud at ten billion operations against one million seven hundred thousand, two worked reps (the complement map whose lookup must precede its insert, and fixed-window sums where sliding saves exactly the window size), search on a monotonic answer, the duplicates failure mode, and the five-rule practice protocol priced honestly against six weeks of hours — sixty-one first passes or thirty-nine reproducible problems, with a six-question offline interview bank and a practice-protocol trade-off; then the retrieval pass that turns the whole track into recall, with an eight-question offline challenge bank over complexity facts and selection rules, the doubling and bottom-up-heapify arguments reproduced from memory, four worked selection decisions, and a leaderboard profile where exact rank eliminates three of four candidate structures: 2 advanced lessons / 4 provider-free widgets, two offline question banks and two four-option trade-offs; dsa08-leetcode-patterns live, the first LeetCode drill module: fifteen problems per lesson drilled as patterns rather than memorised solutions — the complement map and frequency toolbox, sorted two-pointer squeezes with the 3Sum dedup rules, variable windows as grow/shrink invariants and the monotonic deque; monotonic stacks for next-warmer and histogram, min-stack discipline, binary search on the answer with bracket clauses, rotated arrays and in-place list mechanics with a two-bug off-by-one drill; two tree recursion shapes, gain versus answer in max path sum, preorder serialization with nulls, size-k heaps and two-heaps medians priced against re-sorting, k-way merge and trie drills; and the choose-constrain-recurse-unchoose template, bitmask N-queens with counted pruning, grid floods with mark-on-entry, topological order and BFS ladders, and the weighted-graph algorithm menu — 4 advanced lessons / 8 provider-free widgets, four order-invariant cost labs, one 3/6-to-6/6 drill, two 8-node flow diagrams and a four-option trade-off; dsa09-leetcode-dp-greedy live, the second LeetCode drill module and the last planned DSA module: linear DP state design across climbing stairs, house robber, coin change, LIS and word break — the three decisions that replace five memorised solutions, memo versus table, and the rolling that makes space constant; 2-D and interval tables — unique paths and the overflow of the answer itself, LCS and edit distance sharing one table, burst balloons and the choose-the-last state, regex matching, and the fill order and memory budget that decide which version can run; greedy and interval sweeps with the exchange argument that separates a proof from a guess, one-pass invariants for jump game and gas station, the sort-plus-sweep interval family and the offline query sweep, with a lab that proves two natural sorting rules incorrect against a brute-force optimum rather than merely slower; and the bit and math routines whose intended solution is a property of the representation — XOR cancellation, the counting-bits recurrence, width-bounded reverse and carry loops, binary exponentiation, in-place matrix geometry and Floyd cycle detection — each with the precondition that makes it correct: 4 advanced lessons / 8 provider-free widgets, four order-invariant cost labs and four four-option trade-offs; dsa06-techniques is live (recursion and backtracking, dynamic-programming state design, greedy and divide-and-conquer, and the pattern catalogue: 4 lessons / 8 provider-free widgets), closing the track). Authoring order (owner decision, 2027-01-02): **React → DSA → Spring Boot → Computer Science**, then the rest; on 2027-01-02 the owner asked for **AI Tools & Prompting** immediately after the first Computer Science module. **Computer Science Foundations is started (1 of 9 live)** — cs00-how-computers-work: the stored-program machine and fetch-decode-execute, the memory hierarchy with a locality lab where the same million reads cost exactly eight times more scattered than sequential, binary and two's complement and masks and fixed-width overflow, big versus little endian with a two-bug network-order drill, then IEEE 754 and why 0.1 plus 0.2 is 0.30000000000000004, tolerance versus integer cents versus a decimal type, and Unicode code points versus UTF-8 bytes versus UTF-16 code units (3 lessons / 6 provider-free widgets). **AI Tools & Prompting is complete (10 of 10 live)** — ai00-foundations: the LLM mental model with tokens, the shared context budget and prefill versus decode as two different waits, choosing a model tier by task and volume with a priced monthly bill across four tiers, and the verification habit that separates a checkable claim from a confident guess, with a two-bug trust-check drill (3 beginner lessons / 6 provider-free widgets; every rate is a declared planning number, not a vendor quote); and ai01-prompting: the five parts of a working prompt — task, inputs, constraints, output contract, examples — with roles and system slots, delimiters as structure rather than a security boundary, few-shot economics, and a two-bug prompt-builder drill that fixes the json-only output contract and the un-neutralised closing tag; then the four reasoning families (chain of thought, self-consistency, tree of thoughts, ReAct) priced by a comparison lab and ranked by **cost per accepted answer** rather than cost per call, where pricing a failure at six minutes of rework inverts the token ranking; then the iteration loop — cluster real failures, change one thing, a frozen eval set as referee, what fifty cases can and cannot resolve, chaining with integer-floored compounding error, retry caps, ensembling as a diagnostic, and spec-first prompts stored as prompt plus model plus score (3 lessons / 6 provider-free widgets; every rate and base accuracy is a declared illustrative constant, not a measurement); and ai02-context: the window as one shared budget for instructions, history, retrieval and the reply, with a budgeting-and-compaction lab, context rot and its four failure modes, a safe compaction algorithm and the prompt-caching reward for a stable prefix; then RAG and grounding — embeddings and what similarity is not, filter-before-rank hybrid retrieval, the recall ceiling as arithmetic (85 percent recall times 90 percent fidelity caps the answer at 76), retrieval versus stuffing priced on the same numbers, just-in-time lookups, verifiable citations and abstention, and the index as a stale tenant-scoped derived copy; then memory as a design decision — four kinds and three scopes, what belongs in a versioned project file and what its size costs on every call, why reviewability beats convenience, subagents as context isolation with a five-field briefing contract, and sharing artefacts rather than transcripts, priced by a lab where briefing four subagents costs 27800 tokens against 107000 for sharing the whole transcript (3 intermediate lessons / 6 provider-free widgets; every rate is a declared illustrative constant); and ai03-controls-eval: the decoder controls that change your error rate rather than your taste — temperature, top-k and top-p as one distribution, temperature zero as variance reduction rather than reproducibility, the truncation trap priced twice (a cap of 128 cuts 41 percent of an extraction and the same cap cuts 57 percent of a draft), stop sequences and repetition penalties as structured-output footguns, and effort levels versus calibration; then structured output as three levels of guarantee — freeform, prompted and constrained decoding — with the five-rung validation ladder, silent coercion as the failure that never reports, a two-bug row-validator drill, and a contract lab where the stricter schema is **cheaper** than the weaker one plus repairs (52.73 against 58.99 USD); then evaluation as engineering — eval sets from equivalence classes, the cheapest adequate checker, how much a pass rate is worth (fifty cases at 92 percent carry a plus-or-minus 7.6-point interval and 609 cases are needed for two points), LLM-as-judge bias and calibration priced in escapes (an uncalibrated judge costs 100 extra wrong answers a month at this volume), self-critique as a filter rather than a verdict, regression gates and prompt versioning (2 intermediate + 1 advanced lesson / 6 provider-free widgets; every rate, accuracy and bias allowance is a declared illustrative constant); and ai04-safety: the trust boundary that wording cannot create — instructions and data share one token stream, so a system prompt is a preference and not a mechanism; direct versus indirect injection, where the attack arrives through content your own automation fetches (fifty documents a day is fifteen hundred a month, and one in five hundred carrying a hostile line is three hostile inputs a month); a two-bug authorization-gate drill on origin equality and path normalisation, least privilege and narrow read-only tools, proposal-only with provenance for irreversible actions, the private-data plus untrusted-content plus outbound-channel combination, and an autonomy ladder you climb one gated rung at a time; then data hygiene — what actually leaves your device, the three categories to catch, retention and training as two separate switches, redaction that keeps the answer useful, screenshots and attachments as pastes too, and a paste-safety lab where ninety percent redaction of two thousand identifiers still leaves two hundred people identifiable, with rotate-first after an accidental leak (1 intermediate + 1 beginner lesson / 4 provider-free widgets; every rate is a declared illustrative constant); and ai05-agents: a workflow is a path you wrote and an agent is a loop where the model chooses the path, so the first decision is which shape the task deserves — the four-part tool contract with its description as part of the prompt, errors returned as data so the loop can react, one turn drawn as propose-validate-authorize-execute-observe with validation and authorization as two different decisions that reject a model mistake versus a security event, four exits and three separate budgets, MCP's discovery explicitly not authorization, the per-call catalog tax (twelve advertised tools cost 86,400 tokens across a forty-call task against 28,800 for four), and the two curves that decide the design — a quadratic transcript (47,000 input tokens over ten turns against a workflow's 7,800) and multiplicative success (95 percent per step is 59.9 percent over ten steps), which together make cost per **successful** task the honest metric at roughly eight times the workflow's; then agentic research priced by **cost per supported claim**, where the lab's teaching result is that deep mode doubles the bill to 276 cents for the same twelve supported claims because the primary-source count never changed, source allowlists and freshness filters belong in the fetcher rather than the prompt, and a citation is three checkable assertions — existence, agreement with the quoted span, and a read date — so citation laundering survives a link check and dies on a span check (1 advanced + 1 intermediate lesson / 4 provider-free widgets; every rate, reliability and coverage figure is a declared illustrative constant); and ai10-engineering: the applied engineering layer — AI-assisted code review priced per week (480 minutes of uniform deep review versus 210 risk-tiered, with tests-only costing 400 effective minutes once incident cleanup is counted), protected paths with segment matching and every-file quantifiers drilled as a two-bug triage fix, the verify-not-trust rule and why AI-reviews-AI shares blind spots, reading tests before code and behavior-preserving refactoring under pinned characterization tests; spec-driven development with the reviews placed before the expensive parts — 265 versus 510 minutes on a wrong-shape feature, the 22.9 percent break-even that decides when ceremony pays, plans as gate-mapped contracts, slicing that cuts expected rework by about nineteen percent, frozen gates the model cannot fake, and the three failure modes of spec drift, gate weakening and scope creep; then AI-assisted debugging as a disciplined loop — repro first, the stack read innermost-first with a two-bug triage drill, one hypothesis per round distinguished by the cheapest observation, bisect as hypothesis elimination at log cost, an elimination log that survives the session, and an evidence-first cost lab where the guessing loop is cheaper per attempt and dearer per fix and bisect ties at 1024 commits and loses beyond it (1 advanced + 2 intermediate lessons / 6 provider-free widgets; every rate, minute and probability is a declared illustrative constant); and ai11-professional: the applied professional layer — writing as three jobs with opposite risk profiles (drafting invents, rewriting drifts, line-editing quietly changes a term), the verification tax priced at forty-eight of seventy-eight minutes with a fact ledger that turns checking the world into checking a transcription, voice control by sample plus banned list plus negative example, four editing passes in the order that avoids polishing a paragraph you are about to delete, and the bilingual specifics — register, transliterated names, numeral conventions and rendered direction — that a monolingual reviewer cannot see; then summarisation as a word budget, where a five-percent target on a sixty-minute meeting carries ten of twenty items and the abstract ones (decisions and their conditions) are what disappear, checking costs forty-five minutes and loses nothing while skipping it costs ten and loses eight decisions for one hundred thirty effective minutes, and the lab's teaching inversion is that the ten-percent record is both faithful **and** cheaper at thirty-three minutes because the recovery step never happens — with the counterintuitive corollary that a fixed ratio is worse for a *short* meeting, plus map-then-reduce with a countable section list, translation kept separate from summarisation, and a claim ledger for cited research; then responsible automation — the four-question test (volume, rule shape, reversibility, verifiability), the gate placed by consequence rather than confidence, four autonomy policies priced where ten minutes of approval on thirty irreversible items removes one hundred eight minutes of remediation and cost per successful irreversible task is about two hundred twenty-eight cents ungated against twenty-three gated, one run drawn with a schema gate and a consequence gate feeding one hold queue, unknown versus failed outcomes with idempotency keys and classified retries, a dead-letter queue, a degraded ladder, a reachable kill switch, an append-only audit log, automation debt and a four-step staged rollout (2 intermediate + 1 advanced lesson / 6 provider-free widgets; every rate, minute and probability is a declared illustrative constant). The live app totals **108 modules / 350 lessons / 718 widgets** (108 bundle files counted on disk). The per-track widget counts below include the six `html-preview` widgets and reconcile exactly to this total.
Each track has a list view
(`/track/:id`) and a visual **map** (`/track/:id/map`). Anything else you can generate yourself
from an article or doc page (see the Course Generator).

| Roadmap | Status | Description |
| :--- | :--- | :--- |
| **Backend Development** | ✅ Complete | 32 modules · 124 lessons · 260 widgets — fundamentals through distributed systems, AI-assisted coding, evals & LLM judges, 8 guided projects and mastery interviews |
| **System Design** | ✅ Complete | 11 modules · 45 lessons · 91 widgets — estimation, distributed algorithms, cloud patterns, expanded case studies, data-in-motion (streams, Lambda/Kappa, ID generation), AI-era infra + mock interview |
| **Software Design & Architecture** | ✅ Complete | 10 modules · 30 lessons · 61 widgets — clean code, principles, GoF/PoSA patterns, styles, DDD, clean/hexagonal & enterprise patterns, C4/ADRs/fitness functions, architect-in-practice, and an offline mastery interview + trade-off review |
| **Computer Science Foundations** | 🚧 Started (1 of 9 live) | cs00-how-computers-work live (3 lessons · 6 widgets): the stored-program machine and fetch-decode-execute with a locality lab, binary/two's complement/masks/overflow and byte order with a two-bug network-order drill, IEEE 754 with money representations, and Unicode versus UTF-8 versus UTF-16. Remaining 8 modules / 19 lessons / 38 widgets drafted in `src/content/_drafts/computer-science/` — math & growth, structure/algorithm vocabulary, P vs NP, OS, networks/crypto, data modeling/UML, design primer. The foundation track for a complete beginner; first in display order |
| **Frontend** | ✅ Complete | 18 modules · 52 lessons · 108 widgets — semantic HTML/CSS, JS/DOM/async, tooling/TypeScript/bundlers, React + the framework field, state/data/auth, Tailwind & design systems, the web platform, SSR/SSG & meta-frameworks, testing, Core Web Vitals, accessibility, security, deployment & the edge, PWAs/service workers, cross-platform (RN/Flutter/Electron/Tauri), AI-assisted frontend, four graded projects with 100-point rubrics, and mastery: an offline retrieval bank, a timed senior system mock and machine-coding drills |
| **React** | ✅ Complete | re00-react-foundations, re01-hooks, re02-routing-state, re03-styling-ui, re04-data-forms, re05-types-testing, re06-frameworks-server, re07-animation-mobile and re08-mastery live (24 lessons · 48 widgets): JSX/components/props-vs-state, rendering/lists & keys/events, composition/refs/render-props/HOCs and Vite tooling; client routing and the three homes of state; styling approaches, component libraries and headless primitives; query caches, normalized GraphQL clients and forms with validation; TypeScript and schema validation at the runtime boundary, plus the React test layers with the get/query/find contract and a real-browser cap; meta-frameworks and the server boundary (serialization, server actions, contagious dynamism, islands) plus Suspense, portals and error-boundary scope with a retry-that-actually-remounts drill; animation as tweens versus springs with a frame-cost lab and reduced motion as a requirement, plus React Native's platform-view rendering, the bridge-to-direct-call boundary and managed-versus-bare ownership; and mastery — an offline eight-question retrieval bank on the Leitner schedule with a maintenance trade-off, plus the machine-coding round with an undo/redo history drill and a six-question offline interview bank. All 9 modules / 24 lessons are live in `src/content/react/`. Sits after Frontend; grounded in the live roadmap.sh/react slug list (0 missing/dup/invented) |
| **Full-Stack** | 📝 Planned | 7 modules / 21 lessons / 42 widgets drafted in `src/content/_drafts/fullstack/` — the integration layer on Backend + Frontend: API contracts, end-to-end auth, SSR data flow, monorepos, AWS deploy, CI/CD + observability |
| **Spring Boot** | ✅ Complete (7 of 7 live) | sb00-spring-core live (3 lessons · 6 widgets): why Spring and the ecosystem vocabulary, the IoC container's beans/injection routes/lifecycle/scopes with a two-bug mini-container drill, and AOP's proxies, advice order and @Transactional traps with an advice-chain lab. sb01-spring-boot live (2 lessons · 4 widgets): curated starters and version alignment, the three annotations inside @SpringBootApplication, conditional autoconfiguration (class present / property set / bean missing — user configuration always wins) with a guards flow and a seven-switch properties lab, the embedded server's computable thread-pool ceiling; then actuators — liveness versus readiness with the priced restart storm, custom health indicators, the metric-cardinality bill computed to gigabytes, and the three containment levers with an exposure lab and a payments-policy trade-off. sb02-web-mvc live (2 lessons · 4 widgets): the DispatcherServlet pipeline stage by stage with a two-bug handler-mapping drill and the 400/415/406/405 triage, then the servlet lifecycle and its shared-field race, JSP as a compiled servlet with Boot's executable-jar constraint, POST/Redirect/GET, and a server-rendered versus REST-plus-SPA trade-off. sb03-data-jpa live (2 lessons · 4 widgets): the persistence context as a first-level cache and unit of work, the four entity states with dirty checking and the documented flush order, owning sides and lazy associations, the N+1 arithmetic with a two-bug fetch-planning drill, and the @Transactional proxy boundary (self-invocation, checked exceptions, readOnly); then Spring Data's repository ladder and derived-query grammar, when to escalate to @Query or a fragment, closed projections that prune columns, List/Slice/Page priced by a seven-key query-cost lab, the join-fetch pagination trap that reads every row, and the JPA/JDBC/MongoDB choice. sb04-security live (2 lessons · 4 widgets): the three delegation layers and the first-matching SecurityFilterChain, authentication versus authorization with the SecurityContextHolder and the 401/403 translators, first-match URL rules with a two-bug chain-order drill, method security and the ROLE_ prefix, DelegatingPasswordEncoder and the CSRF/session decision; then the OAuth2 resource-server versus client starters, JWT anatomy and the validation checklist (signature, exp/nbf, iss, aud) with clock skew, the claim-to-authority converter, JWKS rotation and refresh reuse detection, and the sessions-versus-JWT trade-off priced by the revocation window. sb05-microservices-cloud live (2 lessons · 4 widgets): the three questions a fleet answers — Eureka's renewals, lease and self-preservation priced into a 180-second worst-case staleness budget, gateway predicates and filters in first-match order with the reactive-stack blocking trap, a worked lb route, and the config server's fail-fast and refresh-scope decisions weighed against what Kubernetes already provides; then Feign as a real network call with timeouts, an error decoder and context propagation, nested budgets and the unknown-outcome timeout, Resilience4j's documented decorator order (Retry outside CircuitBreaker, so every attempt is a recorded call), the breaker's four numbers plus the slow-call threshold, a retry-storm lab that turns 12 downstream calls per minute into 18000 and 300 occupied threads against a 200-thread pool, and Micrometer meters, bounded tags, the Observation API and trace propagation. sb06-testing live (2 lessons · 4 widgets): how Spring tests work — slices that load only what a question needs, the application-context cache whose key (the MockBean set and web environment included) decides suite speed with a context-cache-key drill, MockMvc without a socket, DataJpaTest and the H2-versus-Postgres dialect trap, Testcontainers for the paths that earn it, and a testing-strategy trade-off; then a timed Spring architecture interview with a six-question offline bank across the container, data, security and cloud, plus an injection-style trade-off. 7 modules / 15 lessons / 30 widgets — all live in `src/content/spring-boot/` — enterprise Java: IoC/DI & AOP, Boot autoconfiguration/actuators, Spring MVC, Hibernate/JPA & Spring Data, Spring Security (OAuth2/JWT), Spring Cloud microservices, testing. Sits after Backend; Java/Spring labs are code-reading/mutator + guided local setup (no in-browser JVM) |
| **AI Tools & Prompting** | ✅ Complete (10 of 10 live) | ai00-foundations, ai01-prompting, ai02-context, ai03-controls-eval, ai04-safety, ai05-agents, ai10-engineering, ai11-professional, ai40-projects and ai50-mastery live (26 lessons · 52 widgets): the everyday LLM mental model with a context-budget lab, model-tier choice with a priced monthly bill and the verification habit with a trust-check drill; the five-part prompt anatomy with a two-bug builder drill, the four reasoning families ranked by cost per accepted answer, and the iteration loop with a frozen eval set and chaining decay; context engineering — the shared window budget with a compaction lab and a turn-through-the-budget flow, retrieval versus long context priced on the same numbers with the recall ceiling as arithmetic and a grounded-answer flow that can abstain, and memory scopes with versioned project files, the briefing contract and subagents as context isolation; then controls and evaluation — sampling as one distribution with the truncation trap priced twice, structured output as three levels of guarantee with a five-rung validation ladder, a two-bug row-validator drill and a contract lab where the stricter schema beats the weaker one plus repairs on cost, and evals with honest intervals, calibrated judges priced in escapes, regression gates and prompt versioning; then safety and data hygiene — injection as a trust boundary rather than a wording problem, a two-bug origin/path authorization drill, least privilege and proposal-only for irreversible actions, and a paste-safety lab where ninety percent redaction still leaves people identifiable; then tools, agents and MCP — the four-part tool contract with its description as part of the prompt, one turn drawn as propose-validate-authorize-execute-observe with validation and authorization as two different decisions, four exits and three budgets, MCP discovery explicitly not authorization, and the quadratic-transcript plus multiplicative-success arithmetic that makes cost per successful task the honest metric, then agentic research priced by cost per supported claim where deep mode doubles the bill for the same twelve supported claims because the primary-source count never changed; then AI for engineers — risk-tiered review of AI-generated diffs (480 versus 210 minutes a week) with protected paths and a two-quantifier triage drill, spec-driven development with the 265-versus-510-minute arithmetic and the 22.9 percent break-even plus frozen gates and a spec-to-verified-slice flow, and hypothesis-driven debugging with a two-bug stack-triage drill and an evidence-first lab where the guessing loop is cheaper per attempt and dearer per fix; then AI for professional work — writing as three jobs with opposite risk profiles and the verification tax priced at 48 of 78 minutes with a fact ledger, voice control by sample/banned list/negative example, four ordered editing passes and the bilingual specifics a monolingual reviewer cannot see; summarisation as a word budget where a five-percent target carries ten of twenty items and decisions are what disappear, with the lab's inversion that the ten-percent record is both faithful and cheaper (33 minutes against 45) and a fixed ratio is worse for a short meeting, plus map-then-reduce with a countable section list, translation kept separate from summarisation and a claim ledger for citations; and responsible automation gated by reversibility rather than confidence, where ten minutes of approval removes 108 minutes of remediation and cost per successful irreversible task is about 228 cents ungated against 23 gated, with a two-gate run diagram, unknown-versus-failed outcomes, idempotent retries, a dead-letter queue, a degraded ladder, a kill switch, an audit log and a four-step rollout; then two graded projects — a versioned prompt library behind a frozen 240-case set and a two-threshold release gate with a two-bug gate drill, and a personal-assistant capstone whose authority is bounded by consequence rather than confidence, each carrying a 100-point rubric with its twelve acceptance gates and six failure drills inline; and the mastery exit — a spaced retrieval pass with an eight-question offline challenge bank, the sixty-two-day ladder priced at eighty minutes and the interleaving trade of four cards now for five cards later, plus a timed senior AI-fluency mock with a six-question offline bank, five scored axes, the four-beat answer frame, a support-assistant design capped at seventy-six percent by retrieval recall times answer accuracy and priced at 3,510 against 2,430 dollars a month, and a six-week shipping decision where cutting scope is the only plan that keeps both the eval set and the authorization gate. All 10 planned modules live in `src/content/ai-productivity/` |
| **Data Structures & Algorithms** | ✅ Complete | dsa00-foundations, dsa01-linear-structures, dsa02-sorting-searching, dsa03-trees-heaps, dsa04-graphs, dsa05-advanced-structures, dsa06-techniques, dsa07-mastery, dsa08-leetcode-patterns and dsa09-leetcode-dp-greedy live (31 lessons · 62 widgets): ADT vs implementation and contiguous vs linked memory, the three notations with amortized doubling and recurrences; then dynamic arrays (append contract, shift cost, two pointers, sliding windows, the string-builder fix), linked lists (sentinels, in-place reversal, fast/slow pointers, cycle-entry algebra), stacks/queues/deques (call stack, monotonic stacks, ring buffers and full policies, BFS) and hash tables (chaining vs open addressing, tombstones, load factor, the adversarial worst case); then the sorting catalog as a decision procedure (two complexity families, the comparison-sort lower bound, stability as correctness, quicksort's pivot cliff) and binary search from one half-open invariant (the linear-versus-binary crossover, lower/upper bound as a pair, search on a monotonic answer, rotated arrays) with a two-bug boundary drill; then trees, BSTs and heaps — the four traversals priced by the height bill against the width bill, the BST invariant with its degenerate chain and the three families of repair (rotations, AVL/red-black, wide B+ tree nodes for block storage) drilled as a validator that must carry ancestor bounds, and the heap as a pointer-free array whose bottom-up build is linear, with top-k, two-heaps and decrease-key; then graphs — representations priced by density, BFS/DFS with the mark-on-entry rule, components and topological sort, shortest paths selected by negative weights/acyclicity/admissible heuristic (Dijkstra, Bellman-Ford, A*, linear-time DAG passes), and MST with union-find's two heuristics drilled as a two-bug Kruskal fix; then the specialized structures — tries and suffix arrays (prefix cost independent of corpus size, the node/memory bill, radix compression, the alphabet decision, the enumeration cap), Fenwick and segment trees (the lowbit trick, invertible versus arbitrary aggregates, lazy propagation as the range-update fix, block decomposition priced as the third option), and indexing (skip-list p economics, B plus tree fanout and leaf chaining, 2-3 trees and ISAM as named awareness, concurrency as the deciding axis); and the track exit, dsa07-mastery — a timed mock coding interview scored on five axes with the forty-five minute protocol and its thirty-minute compression, clarifying questions that change the algorithm, brute force priced out loud, two worked reps (the complement map whose lookup must precede its insert, and fixed-window sums where sliding saves exactly the window size), the duplicates failure mode, and the five-rule practice protocol budgeted against six weeks of hours (sixty-one first passes or thirty-nine reproducible problems), with a six-question offline interview bank and a practice-protocol trade-off; then a spaced retrieval pass over complexity facts and selection by operation profile, with the doubling and bottom-up-heapify arguments reproduced from memory, four worked selection decisions, an eight-question offline challenge bank, and a leaderboard trade-off where exact rank eliminates three of four candidate structures; then the first LeetCode drill module, dsa08-leetcode-patterns — fifteen problems per lesson as patterns: hash/two-pointer/window with a cost lab and a four-option strategy trade-off, monotonic stack/answer-search/list mechanics with a two-bug off-by-one drill, tree recursion/heaps/tries with a top-k and streaming-median lab and a two-heaps flow, and backtracking/grid floods/the weighted-graph menu with a pruning-and-graph cost lab and an algorithm-choice flow; and the second LeetCode drill module, dsa09-leetcode-dp-greedy — linear DP state design (the state sentence, the cells it reads, the base cases) across climbing stairs, house robber, coin change, LIS and word break, with memo-versus-table and space rolling; 2-D and interval tables with the fill-order rule, the answer that overflows int32 at grid side 18, and the memory budget that turns a 3,052 MiB table into 313 KiB of rolled rows; greedy and interval sweeps with the exchange argument, where a lab proves earliest-start and shortest-duration incorrect against a brute-force optimum on four intervals and the trade-off deliberately gives all three greedy rules identical metrics so the panel cannot hide the bug; and the bit/math routines with their preconditions — XOR cancellation, the counting-bits recurrence, binary exponentiation at forty-one multiplications for exponent one billion, in-place matrix geometry and Floyd cycle detection. All 10 modules / 31 lessons are live in `src/content/dsa/` |
| **DevOps & Platform Engineering** | 📝 Planned | 8 modules / 23 lessons / 46 widgets drafted in `src/content/_drafts/devops/` — OS/scripting, networking/web servers/TLS, VCS & CI at team scale, container/k8s ops, IaC & cloud landing zones, GitOps/serverless/release design, SRE observability, secrets & platform golden paths. The continuation after backend; grounded in the live roadmap.sh/devops slug list (138 unique, 0 missing/dup/invented) |

To add a track, drop JSON `track-module` bundles under `src/content/<track>/` — the loader
(`src/curriculum/jsonTracks.ts`) auto-merges them and the graph integrity test rejects broken
prerequisites. No `graph.ts` edit is needed.

---

## 📁 Project Structure

```text
src/
├── components/
│   ├── core/          # SettingsModal, MarkdownRenderer, FloatingAITutor,
│   │                  # ErrorBoundary, GenerationProgress + progressStages
│   ├── layout/        # Header, Sidebar, Layout, themeStore
│   └── universal/     # Widgets: Sandbox, Mutator, ContextDiagram, TradeOff, SocraticChat, HtmlPreview
├── engine/            # Core logic
│   ├── aiService.ts         # Unified adapter: OpenAI / Groq / Ollama / WebLLM
│   ├── webllm.ts            # Optional in-browser model, bundled from the pinned @mlc-ai/web-llm npm dep
│   ├── courseGenerator.ts   # Two-phase generation orchestrator (+ staged routing, S9)
│   ├── stagePipeline.ts     # S1 staged lesson generation
│   ├── stagePrompts.ts      # S2 per-stage prompt templates + retry variants
│   ├── stageContext.ts      # S3 concept / word-budget / terminology tracker
│   ├── stageValidators.ts   # S4 tier-tolerant per-stage output validation
│   ├── stageAssembler.ts    # S5 merges stage output into a GeneratedLesson
│   ├── modelCapability.ts   # S6 model tier detection + tier configs
│   ├── generationHistory.ts # S8 IndexedDB journal of completed stages
│   ├── generationSession.ts # S8 resumable session (plan + source + finished lessons)
│   ├── analytics.ts         # Local-first event journal (never phones home)
│   ├── diagramGenerator.ts  # Staged diagram pipeline (text → JSON → merge)
│   ├── diagramPrompts.ts    # Diagram prompts + retry variants
│   ├── generatorSchema.ts   # THE schema source: Zod widgets, lessons, plans, diagrams
│   ├── lessonParser.ts      # Markdown + widget markers → validated JSON
│   ├── registry.ts          # Universal widget registry
│   ├── contextManager.ts    # Chat context-window trimming (not the stage tracker)
│   ├── progress.ts          # Learner progress (localStorage)
│   ├── chatHistory.ts / interviewState… etc.
│   └── contentValidation.test.ts  # Validates all authored content against Zod
├── curriculum/        # graph.ts + jsonTracks.ts (loader) + schema.ts (Zod-derived types)
│                      # + trackMap.ts (pure module-map derivation for /track/:id/map)
├── content/           # Authored JSON module bundles (+ _drafts/ planning data)
├── data/              # promptLibrary.ts (16 starters)
├── lib/               # utils.ts (cn), diagramLayout.ts, duration.ts (human time totals)
├── hooks/             # useAIStream, usePageMeta, useFocusTrap, useOnlineStatus
├── print.css          # P6 print / save-as-PDF rules
└── pages/             # Home, Lesson, TrackMap, CourseGenerator, MyCourses, CustomCourse, Study, Review, Glossary

scripts/
├── word-audit.mjs     # npm run audit:words — measured per-lesson word/floor audit
├── prerender.mjs      # run by npm run build — per-lesson static SEO HTML + sitemap

public/
├── sw.js              # Service worker: caches the shell + per-URL pages, never AI calls
├── _redirects         # comments only — Pages' built-in SPA fallback (no catch-all rewrite)
├── robots.txt, sitemap.xml (dev fallback; build overwrites), favicon.svg, icons.svg

_removed/              # Parked files (incl. the removed MCP server) — nothing imports these
docs/                  # OLLAMA_SETUP.md, ARCHITECTURE.md, EVALUATION.md
AGENTS.md              # The course-authoring playbook + repo invariants (single contract)
```

---

## 🏗️ Architecture

```mermaid
graph TD
    A[User Browser] --> B[Vite + React + Tailwind]
    B --> C{Zustand State}
    C --> D[(localStorage / IndexedDB)]
    
    B --> E[Universal Widget Registry]
    E --> F[Markdown Renderer]
    
    B --> G[AI Orchestrator]
    G --> H[(User's Local Ollama)]
    G --> I[(User's Cloud API)]
    
    B --> J[Staged Course Generator]
    J --> K[Phase 1: Plan Generation]
    J --> L[Phase 2: Staged Lesson Generation]
    L --> M[Context Manager<br/>Tracks Concepts]
    L --> N[Stage Pipeline<br/>Intro → Explain → Quiz]
```

### Tech Stack
- **Framework:** Vite + React 19 + TypeScript (strict mode)
- **Styling:** Tailwind CSS v4 + shadcn-style primitives (`components.json`, CVA, `clsx`, `tailwind-merge`)
- **State:** Zustand (persisted to localStorage); generated courses in IndexedDB via Dexie
- **Routing:** React Router 7
- **Content:** react-markdown + remark-gfm + rehype-highlight — **no raw-HTML plugin**: lesson
  markdown is model-produced from untrusted input, so HTML in it is treated as text, not markup
- **Diagrams:** @xyflow/react (React Flow) with automatic layout in `src/lib/diagramLayout.ts`
- **Code Editor:** Monaco Editor (`@monaco-editor/react`)
- **Motion:** framer-motion
- **Validation:** Zod — the single source of truth for widget, lesson and plan shapes
- **Testing:** Vitest + React Testing Library (1800+ tests, jsdom; AI is always mocked)
- **Hosting:** Cloudflare Pages (static output, no server)

---

## 🚀 Getting Started

### Prerequisites
- Node.js 18+
- npm or yarn
- (Optional) Ollama for local AI

### Installation
```bash
# Clone the repository
git clone https://github.com/alshamali-tech/interactive-roadmaps.git
cd interactive-roadmaps

# Install dependencies
npm install

# Start the development server
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

### Running the checks

```bash
npx tsc -b                 # types (the test runner strips types without checking them)
npm run test:run           # one-shot suite (~1850 tests); every AI call is mocked, no network
npm run build              # tsc + vite build + per-lesson SEO prerender (scripts/prerender.mjs)
npm run audit:words        # measured per-lesson word counts vs the depth floors (--write records)
```

**What a green suite does not prove:** nothing here calls a real model, so generation *quality* is
not covered. To measure staged versus single-call output yourself, see
[docs/EVALUATION.md](docs/EVALUATION.md) — it drives `src/engine/liveAbCheck.test.ts`, which is
skipped unless you set `LIVE_AB=1` precisely so the default suite stays offline.

### Connecting Your AI

This project uses a **Bring Your Own Key (BYOK)** model. 

#### Option 1: Local Ollama (Recommended for Privacy)
```bash
# Install Ollama from https://ollama.com
ollama pull llama3

# Start Ollama with CORS enabled (CRITICAL for browser access)
# Windows PowerShell:
$env:OLLAMA_ORIGINS="*"; ollama serve
# macOS/Linux:
OLLAMA_ORIGINS="*" ollama serve
```
Then in the app, go to **Settings → Local Ollama** and use Base URL: `http://localhost:11434/v1`.
Full walkthrough, including which `OLLAMA_ORIGINS` value matches which dev port and how to
make the change permanent on Windows: [docs/OLLAMA_SETUP.md](docs/OLLAMA_SETUP.md).

#### Option 2: Cloud API
Get an API key from **OpenAI** or **Groq** and enter it in **Settings → Cloud Providers**.
These are the only two **cloud** providers built in (`AIProvider` in `src/engine/settings.ts` is
`none | openai | groq | ollama | webllm`) — Anthropic and other OpenAI-compatible services are
reachable today by pointing the Ollama base URL at their `/v1` endpoint with a key.

#### Option 3: In-Browser Model (WebLLM, experimental)
No key, no local server, nothing installed. **Settings → In-Browser** picks a model that
downloads into your browser cache and runs on your GPU via WebGPU.

- Requires a WebGPU-capable browser (recent Chrome or Edge with hardware acceleration). The tab
  says so plainly and offers no provider when the browser cannot run one.
- First use downloads roughly 0.9–4.9 GB depending on the model; later visits reuse the cache.
- The package is a pinned npm dependency (`@mlc-ai/web-llm`), code-split into a lazy chunk that
  loads only when this provider is chosen. The runtime is bundled — no runtime CDN fetch — while
  the model weights still download into the browser cache on first use.
- Quality is around small-local-model level: expect the reduced widget set, and the tutor
  answering in one block rather than typing token by token.

If you already run Ollama, it remains the better local option — no browser download, and it works
in any browser.

---

## 🤖 Content Authoring (for agents and maintainers)

The MCP authoring server was **removed**. Its files are parked in `_removed/mcp/` for
reference and nothing in the app imports them. Authoring now follows a single contract:
**`AGENTS.md`** — the depth floors, the lesson rubric, prerequisite honesty, the six widget
JSON shapes, the tolerant-parser rule and the execute-to-verify protocol.

Lessons ship as pure-data JSON `track-module` bundles under `src/content/<track>/`,
auto-merged by `src/curriculum/jsonTracks.ts` with no `graph.ts` edit. The validation gate
is the test suite itself: `npx vitest run` parses every authored lesson with the full Zod
schema, checks widget/marker parity and the merged-graph DAG, and `widgetAudit.test.ts`
actually executes the authored sandbox and mutator code. No bridge, no preview server, no
promote tool — the diff and the tests are the review.

---

## 🛠️ Troubleshooting

### Ollama Connection Fails
If you see "Cannot connect to AI" or CORS errors:
1. Make sure Ollama is running.
2. **Critical:** Ensure you started it with `OLLAMA_ORIGINS="*"` as shown above.
3. Verify the model name matches exactly (e.g., `llama3` not `llama-3`).

### Course Generation Fails
- **Weak model producing invalid JSON?** The Staged Pipeline adapts per stage — it validates,
  retries once with the exact errors, then degrades (skips unusable widgets, keeps the best
  prose) and finally falls back to the single-pass generator for that lesson. Enable it under
  **Settings → Lesson Generation Pipeline**. If it still struggles, use a larger model.
- **Repetitive content?** Concept tracking, word budgets and anti-repetition bans apply inside
  the staged pipeline. With the flag off, coherence is prompt-level guidance only, so
  repetition is expected from weaker models — enable staged mode or edit the lesson.

---

## 🗓️ Development Roadmap

> **Numbering note.** The phases below are the repository's own build order (Phase 1 → 7) and are
> what these headings mean. The planning documents use their own per-sprint numbering — e.g.
> "PHASE 3: Production Hardening" in the sprint brief, with items `P1`–`P8`, and Sprint 2's
> `S1`–`S9`. Those labels are task ids inside a brief, not roadmap phases. Mapping:
> brief "PHASE 2 / S1–S9" → **Phase 6** below; brief "PHASE 3 / P1–P8" → **Phase 7** below.

### ✅ Phase 1: Foundation & Core Engine
- [x] Vite + React + TypeScript setup
- [x] Tailwind CSS + shadcn/ui configuration
- [x] Zustand state management with localStorage persistence
- [x] DAG curriculum data model (Track → Module → Lesson)

### ✅ Phase 2: Universal Widget Engine
- [x] Widget Registry system
- [x] Sandbox widget (with Token Counting)
- [x] Mutator widget (with progressive hints)
- [x] TradeOff widget (with scenario consequences)
- [x] SocraticChat widget (Tutor / Interview / Challenge modes)
- [x] HtmlPreview widget (sandboxed live HTML/CSS/JS preview; offered to the AI generator on medium/strong tiers)
- [x] Cross-Widget Integration Testing

### ✅ Phase 3: AI Orchestrator & BYOK
- [x] Settings modal for API keys / Ollama config
- [x] Unified AI service adapter (OpenAI/Groq/Ollama)
- [x] SSE streaming hook
- [x] Anti-Cheat system prompt

### ✅ Phase 4: Static Core & Content Rendering
- [x] Markdown rendering engine with syntax highlighting
- [x] Widget injection parser (`:::widget` markers → components)
- [x] Module-level content bundling system

### ✅ Phase 5: Dynamic Course Generator (V1)
- [x] URL/text extraction service (Jina AI)
- [x] Multi-stage pipeline: Extract → Plan → Lesson → Validate
- [x] Plan review UI (edit, reorder, delete)
- [x] Coherence context (previous lessons fed into new ones)

### 🟡 Phase 6: Staged Generation & Content Authoring (In Progress)
- [x] **Staged Lesson Pipeline:** Lesson generation is broken into atomic stages (Intro → Motivation → Explain → Example → Widgets → Quiz → Summary → Review) with per-stage validation, one retry and automatic fallback. Opt-in via Settings while it settles.
- [x] **Context Summary Manager:** Structured stage context (`stageContext.ts`) carries concepts, terminology, word budget and anti-repetition bans between stages, persisted per lesson.
- [x] **Model Capability Detection:** `modelCapability.ts` detects weak/medium/strong from provider + model name (with a manual override) and adapts stage count, widget availability, retries and filler stripping.
- [x] **Content authoring contract:** the MCP server was removed (parked in `_removed/mcp/`).
  `AGENTS.md` is the single authoring playbook; authored JSON bundles are validated by
  `src/engine/contentValidation.test.ts` (full Zod + marker parity + merged DAG) and executed
  by `src/engine/widgetAudit.test.ts`. The diff and the test suite are the review.
- [x] **Content depth:** the backend track is complete at the depth contract — 32 modules,
  124 lessons, 259 widgets, all at the 1200/1600/2000-word floors with executed verification
  (m33 adds the AI-eval discipline: golden sets, pass@k, calibrated judges, guardrails).
  System Design is complete (11 modules / 45 lessons / 91 widgets). Software Design & Architecture is
  complete (10 modules / 30 lessons / 60 widgets). Frontend is complete (18 modules / 52 lessons / 104 widgets).
  React is content-complete (8 of 9 modules live — re00, re02, re03, re04, re05, re06, re07 and
  re08-mastery, 20 lessons / 40 widgets; all 24 planned lessons are authored and re01-hooks is
  port-verified and staged as `scripts/promote-re01.mjs`, one command from live). **DSA is content-complete (9 of 10 live)**
  (dsa00-foundations, dsa01-linear-structures, dsa02-sorting-searching, dsa03-trees-heaps,
  dsa04-graphs, dsa05-advanced-structures, dsa07-mastery, dsa08-leetcode-patterns and dsa09-leetcode-dp-greedy live: 27 lessons / 54 widgets — complexity
  and amortized analysis, the linear structures, the sorting and searching catalog, trees/BSTs/heaps,
  graphs (representations, traversal, shortest paths, MST/union-find), the specialized structures (tries
  and suffix arrays, Fenwick and segment trees with lazy propagation, the indexing family chosen by
  storage medium and concurrency), and the track exit: a timed mock coding interview with a six-question
  offline bank plus a spaced retrieval pass with an eight-question offline bank and a selection trade-off
  where exact rank eliminates three of four candidate structures; 9 of 10 modules live, with
  dsa06-techniques port-verified and staged as `scripts/promote-dsa06.mjs`). **Spring Boot is complete**
  (sb00-spring-core, sb01-spring-boot, sb02-web-mvc, sb03-data-jpa, sb04-security,
  sb05-microservices-cloud and sb06-testing live: the IoC/DI/AOP core,
  starters/conditional autoconfiguration, the embedded server and actuators, the Spring MVC request
  pipeline and the servlet/JSP layer, Hibernate/JPA's persistence context and entity lifecycle
  plus Spring Data's repositories, projections and pagination costs, then Spring Security's filter chain,
  authN/authZ and method security plus OAuth2 resource-server JWT validation and the revocation trade-off,
  then Spring Cloud's discovery/gateway/config trio with a computed staleness budget and the call path's
  decorator order, breaker arithmetic and Micrometer instrumentation, and the testing discipline — slices versus a full context, the application-context cache key with a drill, MockMvc, the dialect trap and Testcontainers — plus a timed Spring architecture interview with an offline bank,
  15 lessons / 30 widgets). **Computer Science is started** (cs00-how-computers-work live: 3 lessons /
  6 widgets — the stored-program machine and the memory hierarchy, binary/two's complement/byte order
  with a network-order drill, and IEEE 754 with money representations plus Unicode/UTF-8/UTF-16).
  **AI Tools & Prompting is in progress (9 of 10 modules live)** (ai00-foundations, ai01-prompting,
  ai02-context, ai03-controls-eval, ai04-safety, ai05-agents, ai10-engineering, ai11-professional and
  ai40-projects live: 24 lessons / 48 widgets —
  the everyday LLM mental model with a context-budget lab, model-tier choice with a priced monthly bill,
  the verification habit with a trust-check drill, then the five parts of a working prompt with a
  two-bug prompt-builder drill, the four reasoning techniques compared by **cost per accepted answer**
  rather than cost per call, and the iteration loop: frozen eval cases, what fifty cases can and cannot
  resolve, chaining with compounding error, and spec-first prompts; then **context engineering** — the
  window as one shared budget with a compaction lab and a turn-through-the-budget flow, context rot and
  its four failure modes, retrieval versus long context priced on the same numbers with the recall
  ceiling as arithmetic and a grounded-answer flow that can abstain, and memory scopes with versioned
  project files, the briefing contract and subagents as context isolation; then **controls and
  evaluation** — sampling and output caps priced by the accuracy they cost, the three levels of
  guarantee behind structured output with a five-rung validation ladder and a two-bug row-validator
  drill, and evaluation as engineering: honest intervals, calibrated judges and regression gates;
  then **safety and data hygiene** — why instructions and data share one token stream so a system
  prompt is a preference and not a boundary, direct versus indirect injection, an authorization gate
  drilled on origin equality and path normalisation, least privilege and proposal-only for
  irreversible actions, and what actually leaves your device when you paste, with retention and
  training as separate switches and a lab showing that partial redaction still identifies people;
  then **tools, agents and MCP** — a workflow is a path you wrote and an agent is a loop where the
  model chooses the path, the tool description as part of the prompt, one turn drawn as
  propose-validate-authorize-execute-observe with validation and authorization as two different
  decisions, four exits and three budgets, MCP's discovery versus your authorization, and the
  quadratic-transcript and multiplicative-success arithmetic that makes cost per *successful* task
  the honest metric; then agentic research priced by **cost per supported claim**, where the lab
  shows deep mode doubling the bill for the same twelve supported claims because the primary-source
  count never changed, and a citation is treated as three checkable assertions rather than decoration;
  then **AI for engineers** — risk-tiered review of AI-generated diffs priced per week (480 versus
  210 minutes) with protected paths and a two-quantifier triage drill, the verify-not-trust rule and
  correlated model blind spots; spec-driven development with the 265-versus-510-minute arithmetic,
  the twenty-three percent break-even, frozen gates the model cannot fake and a spec-to-verified-slice
  flow; and hypothesis-driven debugging — repro first, the stack read innermost-first with a two-bug
  triage drill, bisect as hypothesis elimination, and an evidence-first lab where the guessing loop is
  cheaper per attempt and dearer per fix; then **AI for professional work** — writing priced by the
  verification tax (48 of 78 minutes) with a fact ledger, voice control by sample and banned list, and
  the bilingual specifics a monolingual reviewer cannot see; summarisation treated as a word budget
  where a five-percent target carries ten of twenty items and **decisions** are what disappear, while
  the ten-percent record is both faithful *and* cheaper because the recovery step disappears; and
  responsible automation gated by **reversibility rather than confidence**, priced by cost per
  successful task, with unknown-versus-failed outcomes, idempotent retries, a dead-letter queue, a
  degraded ladder and a reachable kill switch; and **two graded AI projects** — a tested prompt
  library where twelve versioned prompts sit behind a frozen 240-case set and a release gate with
  two thresholds, priced at ten dollars eight cents per full run against fifty-seven dollars twelve
  a month for the changed-prompt-plus-weekly-full policy, with a two-bug gate drill whose boundary
  and per-case-regression mistakes are independently isolated; and a personal-assistant capstone
  whose authority is bounded by **consequence rather than confidence**, where eighteen cents per
  task times three hundred sixty tasks overshoots a sixty-dollar ceiling on day twenty-eight,
  halving the retrieved context buys headroom, and gating only the eighteen irreversible actions
  costs twelve minutes against two hundred forty. Both carry the same 100-point rubric as the
  backend and frontend builds, with their twelve acceptance gates and six failure drills inline;
  and the **mastery exit** — a spaced retrieval pass that turns the track's six load-bearing rules
  into answers you can produce cold, with an eight-question offline challenge bank, a spacing ladder
  priced at eighty minutes over sixty-two days, and the interleaving trade stated as four cards of
  immediate comfort bought with five cards of durable recall; then a timed senior **AI-fluency mock**
  with a six-question offline bank, five scored axes, the four-beat answer frame, and two worked
  designs — a support assistant whose four-million-token corpus is one hundred twenty-five times its
  window, so retrieval recall times answer accuracy caps it at seventy-six percent before any prompt
  tuning, priced at three thousand five hundred ten dollars a month against two thousand four hundred
  thirty for half the retrieval; and a six-week shipping decision where cutting scope is the only
  plan that keeps both the eval set and the authorization gate. **The AI Productivity track is
  complete at 10 of 10 modules, 26 lessons and 52 widgets.**)
  Full-Stack and DevOps & Platform
  Engineering are drafted (the DSA draft also absorbs the LeetCode
  roadmap as pattern drills). Real-model *generation* quality remains unverified (see docs/EVALUATION.md).
- [x] **Context Diagram Widget:** AI-generated, read-only React Flow diagram (Zod schema, staged prompts, auto-layout, parser registration and tests) — replaces the removed free-form DiagramWidget.

### 🟡 Phase 7: Production Hardening (mostly landed)
- [x] Error boundaries — shared `ErrorBoundary` at the route outlet (reset keyed by pathname) and
  around every widget render; a throwing widget can no longer blank a lesson.
- [x] SEO head metadata + **build-time prerendering** — per-route title/description/OpenGraph via
  `usePageMeta`, and `scripts/prerender.mjs` (run by `npm run build`) writes one static HTML file
  per track/lesson with canonical, JSON-LD and a no-JS summary, plus a full `sitemap.xml`.
  Indexing is **on** (`index, follow` + `robots.txt` `Allow: /`); the `_redirects` catch-all was
  removed so it cannot shadow the prerendered pages (Pages' built-in SPA fallback handles the
  rest). A branded `og:image` is generated at build (`scripts/og-image.mjs`).
- [x] PDF export — print stylesheet + in-page Print button (`src/print.css`); no PDF dependency.
- [x] Offline support — service worker (`public/sw.js`) that never caches cross-origin AI traffic,
  plus an offline banner.
- [x] Local-first analytics — `src/engine/analytics.ts`; nothing leaves the browser unless an
  endpoint is configured, and no content text is ever collected.
- [x] WebLLM provider (experimental) — optional, WebGPU-gated, bundled from the pinned npm dependency (no runtime CDN).
- [x] Generation resume — `generationSession.ts` persists plan/source/lessons; the generator
  offers Resume and regenerates only the unfinished slice.
- [x] Security: lesson markdown renders **without** `rehype-raw`, closing a raw-HTML injection
  channel into an origin that holds API keys.
- [ ] Accessibility: full **WCAG 2.1 AA audit** outstanding. Done so far: skip link, focus traps in
  both dialogs, `aria-live` status regions, labelled icon buttons, `inert` mobile drawer,
  non-link disabled states, 32–44px touch targets.
- [ ] Mobile responsiveness polish outstanding: contrast pass, and a real-device check of the
  Monaco-based Mutator at 320–375px.

---

## 🤝 Contributing

This project is in active development. We welcome contributions!

### Adding New Widgets
All widgets must accept JSON props (no hardcoded data), be domain-agnostic, and ship unit tests.
Because `WidgetConfigSchema` is the single source of truth, the order matters:

1. **Add the props schema to `WidgetConfigSchema`** in `src/engine/generatorSchema.ts`. Every
   authored type in `src/curriculum/schema.ts` derives from it, so nothing else needs a duplicate
   declaration. Use the **hyphenated** key (`context-diagram`, `trade-off`, `socratic-chat`) —
   underscore spellings match no registry entry and the widget silently never renders.
2. **Build the component** in `src/components/universal/` and export its props interface.
3. **Register it** in `src/engine/registry.ts` with a JSDoc block describing real props.
4. **Teach the parser** in `src/engine/lessonParser.ts` — add the type to `WIDGET_BLOCK_RE` and a
   `normalize…` function that validates through `WidgetConfigSchema`.
5. **Offer it to the AI** in the plan/lesson prompts in `generatorSchema.ts`, and add the key to
   the tier `allowedWidgets` in `src/engine/modelCapability.ts`. A test asserts every entry there
   exists in the registry.
6. **Document it** in `src/components/universal/README.md` and `AGENTS.md`.
7. **Verify:** `npx tsc -b && npx vitest run`.

See `src/engine/registry.ts` for the registry API and `AGENTS.md` for the repo's invariants.

---

## 📄 License

Distributed under the **MIT License** — see [LICENSE](LICENSE). The `license` field in
`package.json` matches, so the claim is backed by a file rather than an assertion.

> The copyright line reads `alshamali-tech`, taken from the repository URL. If it should be a
> personal name or legal entity, correct it in `LICENSE` — the license terms are unaffected.

---

**Built with ❤️ for developers who learn by doing.**

⭐ Star this repo if you find it useful!
