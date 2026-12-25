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
  with no network. A service worker caches the app shell, so a reload works offline too; AI
  features need a provider (local Ollama keeps that fully offline).

### 🧩 Universal Widget Engine
Instead of building 100 domain-specific UIs, we built **5 universal interaction primitives** that work across ANY roadmap:

| Widget | What It Does | Example Use Cases |
| :--- | :--- | :--- |
| **Sandbox** | Input → Process → Output (with Token Counting) | Prompt A/B testing, HTML rendering, API exploration |
| **Mutator** | Fix broken code with hidden tests & progressive hints | Debugging Python, fixing SQL, correcting YAML |
| **Context Diagram** | AI-generated flow/architecture visualizer | RAG pipelines, System Design flows, Sequence diagrams |
| **TradeOff** | Decision matrix with scenario consequences & justification | SQL vs NoSQL, latency vs cost, architecture choices |
| **SocraticChat** | AI tutor with **Tutor / Interview / Challenge** modes | Guided learning, mock interviews, quick knowledge checks |

### 🧠 AI-Powered Learning
- **Socratic Tutor** — Built-in chat with an "Anti-Cheat" system prompt. The AI *guides* you to answers, never gives them away. On any lesson: the chat bubble bottom-right, or `Ctrl+K`.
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

### 🏭 MCP-Powered Content Engine (For Maintainers)
- **Cyborg Workflow** — We use the **Model Context Protocol (MCP)** to connect local AI agents (like Qwen/Claude Desktop) directly to the filesystem.
- **MCP server** — `mcp-server/server.mjs` is a dependency-free stdio server exposing nine authoring tools (draft a lesson, validate against the real Zod schemas, promote with automatic rollback). Setup for Claude Desktop and Qwen: [docs/MCP_SERVER_SETUP.md](docs/MCP_SERVER_SETUP.md). Self-check: `node mcp-server/server.mjs --smoke`.
- **Live bridge** — `mcp-server/bridge.mjs` serves drafts read-only on `127.0.0.1` so a running dev site can preview agent-authored content before it is promoted.
- **Automated Drafting** — The AI reads `docs/MCP_INSTRUCTIONS.md`, drafts lessons, validates them against the Zod schemas through the terminal, and appends them to module bundles. No custom CLI scripts to maintain — validation runs through the existing Vitest runner (`src/engine/contentValidation.test.ts`).

### 🛡️ Production Hardening
- **Crash isolation** — A shared `ErrorBoundary` wraps every route (keyed by pathname) in addition to the per-widget boundaries, so a broken widget cannot blank a lesson.
- **Print / Save as PDF** — Each lesson has a PDF button using the browser's own print pipeline (`src/print.css`): real selectable text, no PDF dependency, app chrome and controls removed.
- **Split on first paint** — only the landing page loads eagerly; the lesson and generator routes, the markdown pipeline and the two heavy widgets (Monaco code drills, React Flow diagrams) arrive as separate chunks when a page actually renders them. First load is ~490 kB (158 kB gzipped) instead of one 1.5 MB file, which matters most on the phone-with-no-signal case this project targets.
- **Offline support** — A service worker (`public/sw.js`) caches the app shell and hashed assets so a reload works without a network; AI calls are never cached. An offline banner explains what still works.
- **Local-first analytics, with a reader** — `src/engine/analytics.ts` journals learning events in `localStorage` only, and `LearningStatsPanel` (on the My Courses page) renders them: lessons done vs authored, study chunks, and per-event counts as CSS bars. There is no endpoint to configure and no network call in the module — the journal can only ever be read on this device, and no prompt or typed content is ever collected. Clearing the journal is one button.
- **Resume interrupted generation** — `src/engine/generationSession.ts` persists the plan, source text and finished lessons as you go, so reloading mid-run no longer discards everything. The generator offers "Resume — N of M lessons done", regenerates only the unfinished slice, and clears the session on save or discard.
- **In-browser model (experimental)** — an optional WebGPU provider that loads WebLLM from a pinned CDN URL only when selected, so the dependency stays out of the bundle. It is hard-capped at the weak tier, so heavy widgets (diagrams, code drills) are never requested from it.
- **Accessibility** — Skip link, labelled icon buttons, `aria-live` generation status, focus traps in both dialogs, and a mobile drawer that is `inert` (not just off-screen) when closed. A full WCAG 2.1 AA audit has **not** been done.
- **Metadata and structured data, not search presence** — every route sets title/description/OpenGraph, and lesson pages emit schema.org `Course` JSON-LD (the one measure that works on a client-rendered site without a build step). Be aware of the limits: `index.html` still ships `noindex, nofollow` with a matching `robots.txt`, and there is no prerendering, so this improves link previews and rich-result eligibility rather than making lessons findable. See [docs/EVALUATION.md](docs/EVALUATION.md) for what is measured versus asserted.

---

## 🗺️ Roadmaps

Two tracks ship with the app; anything else you can generate yourself from an article or doc
page (see the Course Generator), which is the intended way to grow the catalogue.

| Roadmap | Status | Description |
| :--- | :--- | :--- |
| **Software Engineering** | 🟡 In Progress | `track-software-engineering` — Programming Fundamentals module (3 lessons) |
| **AI Engineer** | 🟡 In Progress | `ai-engineer` — Foundations module, with sandbox, mutator, trade-off and context-diagram widgets |
| **System Design** | 🔴 Planned | Load balancers, caching, databases, scalability |
| **Backend** | 🔴 Planned | APIs, microservices, message queues, security |
| **Frontend** | 🔴 Planned | React, state management, performance, accessibility |

To add a track, create a module bundle under `src/content/` and register it in
`src/curriculum/graph.ts` — the graph integrity test will reject broken prerequisites.

---

## 📁 Project Structure

```text
src/
├── components/
│   ├── core/          # SettingsModal, MarkdownRenderer, FloatingAITutor,
│   │                  # ErrorBoundary, GenerationProgress + progressStages, McpDraftsPanel
│   ├── layout/        # Header, Sidebar, Layout, themeStore
│   └── universal/     # Widgets: Sandbox, Mutator, ContextDiagram, TradeOff, SocraticChat
├── engine/            # Core logic
│   ├── aiService.ts         # Unified adapter: OpenAI / Groq / Ollama / WebLLM
│   ├── webllm.ts            # Optional in-browser model, lazy-loaded from a pinned CDN URL
│   ├── courseGenerator.ts   # Two-phase generation orchestrator (+ staged routing, S9)
│   ├── stagePipeline.ts     # S1 staged lesson generation
│   ├── stagePrompts.ts      # S2 per-stage prompt templates + retry variants
│   ├── stageContext.ts      # S3 concept / word-budget / terminology tracker
│   ├── stageValidators.ts   # S4 tier-tolerant per-stage output validation
│   ├── stageAssembler.ts    # S5 merges stage output into a GeneratedLesson
│   ├── modelCapability.ts   # S6 model tier detection + tier configs
│   ├── generationHistory.ts # S8 IndexedDB journal of completed stages
│   ├── generationSession.ts # S8 resumable session (plan + source + finished lessons)
│   ├── mcpBridge.ts         # Client for the drafts bridge (preview before promote)
│   ├── analytics.ts         # Local-first event journal (opt-in delivery)
│   ├── diagramGenerator.ts  # Staged diagram pipeline (text → JSON → merge)
│   ├── diagramPrompts.ts    # Diagram prompts + retry variants
│   ├── generatorSchema.ts   # THE schema source: Zod widgets, lessons, plans, diagrams
│   ├── lessonParser.ts      # Markdown + widget markers → validated JSON
│   ├── registry.ts          # Universal widget registry
│   ├── contextManager.ts    # Chat context-window trimming (not the stage tracker)
│   ├── progress.ts          # Learner progress (localStorage)
│   ├── chatHistory.ts / interviewState… etc.
│   └── contentValidation.test.ts  # Validates all authored content against Zod
├── curriculum/        # graph.ts (tracks → modules → lessons) + schema.ts (types, derived from Zod)
├── content/           # Authored module bundles (+ _drafts/ written by the MCP server)
├── data/              # promptLibrary.ts (16 starters)
├── lib/               # utils.ts (cn), diagramLayout.ts (deterministic auto-layout)
├── hooks/             # useAIStream, usePageMeta, useFocusTrap, useOnlineStatus
├── print.css          # P6 print / save-as-PDF rules
└── pages/             # Home, Lesson, CourseGenerator, MyCourses, CustomCourse

public/
├── sw.js              # Service worker: caches the shell, never caches AI calls
├── robots.txt, sitemap.xml, favicon.svg, icons.svg

mcp-server/
├── server.mjs         # Dependency-free MCP stdio server (9 authoring tools)
└── bridge.mjs         # Loopback HTTP bridge so the live site can preview drafts

docs/                  # MCP_INSTRUCTIONS.md, MCP_SERVER_SETUP.md, OLLAMA_SETUP.md, ARCHITECTURE.md
AGENTS.md              # Working notes for AI coding agents (invariants, commands, hazards)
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
- **Testing:** Vitest + React Testing Library (800+ tests, jsdom; AI is always mocked)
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
npx vitest run             # ~865 tests; every AI call is mocked, so no network and no cost
npm run build              # production bundle
node mcp-server/server.mjs --smoke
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
- The package is **not** an npm dependency — it loads from a pinned CDN URL only when this
  provider is chosen, so the bundle stays small and the build stays dependency-light.
- Quality is around small-local-model level: expect the reduced widget set, and the tutor
  answering in one block rather than typing token by token.

If you already run Ollama, it remains the better local option — no browser download, and it works
in any browser.

---

## 🤖 Using the MCP Tool (authoring with a local AI agent)

The repo ships a **dependency-free MCP server** so an agent in Qwen Desktop or Claude
Desktop can write lessons and courses straight into `src/content/`, validate them with the
project's real Zod schemas, and only then promote them. Nothing to install — it speaks JSON-RPC
over stdio using Node alone.

### Step 1 — Check the server runs

From the repository root:

```bash
node mcp-server/server.mjs --smoke
```

Six `PASS` lines and exit code `0` mean the tool surface works. If this fails, the problem is
Node or the repo path, not your AI client.

### Step 2 — Register it with your client

**Claude Desktop** — Settings → Developer → Edit Config, then merge into
`%APPDATA%\Claude\claude_desktop_config.json` (macOS:
`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "interactive-roadmaps": {
      "command": "node",
      "args": ["C:\\absolute\\path\\to\\interactive-roadmaps\\mcp-server\\server.mjs"]
    }
  }
}
```

**Qwen Desktop / Qwen Code** — same block in `.qwen/settings.json` (project) or
`~/.qwen/settings.json` (global).

Use an **absolute path with escaped backslashes** on Windows; a relative path is the single
most common reason the server appears registered but no tools load. Then **fully quit and
relaunch** the client — the config is read at process start, not on window focus.

### Step 3 — Confirm the tools loaded

Ask the agent: *"List the tools you have from interactive-roadmaps."* You should see nine:

`project_info` · `list_content` · `read_file` · `validate_content` · `create_lesson_draft` ·
`list_drafts` · `delete_draft` · `create_content_module` · `promote_draft`

If the client shows the server but zero tools, talk to it directly to prove the server is fine
and the client config is not:

```bash
echo {"jsonrpc":"2.0","id":1,"method":"initialize","params":{}} | node mcp-server/server.mjs
```

A `protocolVersion` / `serverInfo` reply = server healthy, so fix the config path/command.

### Step 4 — Author something

The workflow is deliberately draft-first, so nothing can reach the app unreviewed:

> "Read project_info and docs/MCP_INSTRUCTIONS.md, then draft one lesson about database
> indexing for the ai-engineer track. Include a context-diagram widget and validate it."

The agent will `create_lesson_draft` → `validate_content` → iterate until green. Review the
diff, then say *"promote it into src/content/ai-engineer/module-01-foundations.ts"*.

`promote_draft` writes a `.bak` copy, appends, re-runs validation, and **restores the backup
automatically if validation fails** — a failed promotion leaves the repo untouched.

### What it will refuse, and why

| Guard | Reason |
|---|---|
| Rewrites `context_diagram` / `trade_off` / `node_graph` → `context-diagram` / `trade-off` / `socratic-chat` | Underscore keys match no schema literal or registry entry, so the widget silently never renders |
| Rejects `{{widget:id}}` markers with no matching widget (and vice versa) | A dangling marker prints as dead text to the learner |
| Reads limited to `docs/`, `src/content/`, `src/curriculum/`, the schema, the parser | The agent cannot browse or rewrite application code through this door |
| Writes limited to `src/content/_drafts/` and new module files; `promote_draft` only appends to a lesson array | Existing logic can't be clobbered |
| Validation runs Vitest rather than a custom script | `npm run validate:lesson` cannot work: plain Node can't resolve this project's extensionless TS imports or the `@` alias |

### Step 5 — Preview a draft in the running app (optional)

Drafts are files, so a browser can't see them. Start the loopback bridge alongside `npm run dev`:

```bash
node mcp-server/bridge.mjs --port 8787
```

Then open **My Courses → MCP drafts**. It lists each draft with its lesson count and a
**Preview** action, which saves the draft as a temporary local course so you can read it with
real widgets, the tutor and progress tracking before promoting anything. Promotion itself stays
a deliberate step in the agent chat.

The bridge is read-only, binds `127.0.0.1` only, allows `GET`/`OPTIONS`, restricts CORS to the
localhost dev origins, and rejects a non-loopback `Host` header. It never writes to disk.

Full reference: [docs/MCP_SERVER_SETUP.md](docs/MCP_SERVER_SETUP.md).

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

### 🟡 Phase 6: Staged Generation & MCP Content Factory (In Progress)
- [x] **Staged Lesson Pipeline:** Lesson generation is broken into atomic stages (Intro → Motivation → Explain → Example → Widgets → Quiz → Summary → Review) with per-stage validation, one retry and automatic fallback. Opt-in via Settings while it settles.
- [x] **Context Summary Manager:** Structured stage context (`stageContext.ts`) carries concepts, terminology, word budget and anti-repetition bans between stages, persisted per lesson.
- [x] **Model Capability Detection:** `modelCapability.ts` detects weak/medium/strong from provider + model name (with a manual override) and adapts stage count, widget availability, retries and filler stripping.
- [x] **MCP Integration:** `mcp-server/server.mjs` exposes nine authoring tools to Qwen/Claude
  Desktop; `docs/MCP_INSTRUCTIONS.md` teaches the syntax the parser actually accepts; authored
  content is validated by `src/engine/contentValidation.test.ts`, which `promote_draft` runs and
  rolls back on. A loopback bridge lets the running site preview drafts before promotion.
- [ ] **Content depth:** the authored catalogue is still thin (two tracks, one module each) — the
  generator is the intended way to scale it, and real-model output quality is unverified.
- [x] **Context Diagram Widget:** AI-generated, read-only React Flow diagram (Zod schema, staged prompts, auto-layout, parser registration and tests) — replaces the removed free-form DiagramWidget.

### 🟡 Phase 7: Production Hardening (mostly landed)
- [x] Error boundaries — shared `ErrorBoundary` at the route outlet (reset keyed by pathname) and
  around every widget render; a throwing widget can no longer blank a lesson.
- [x] SEO head metadata — per-route title/description/OpenGraph via `usePageMeta`, plus
  `public/robots.txt` and `public/sitemap.xml`. Indexing is still **off** by the `noindex` meta in
  `index.html` (a publishing decision), and there is no branded `og:image` yet.
- [x] PDF export — print stylesheet + in-page Print button (`src/print.css`); no PDF dependency.
- [x] Offline support — service worker (`public/sw.js`) that never caches cross-origin AI traffic,
  plus an offline banner.
- [x] Local-first analytics — `src/engine/analytics.ts`; nothing leaves the browser unless an
  endpoint is configured, and no content text is ever collected.
- [x] WebLLM provider (experimental) — optional, WebGPU-gated, lazy-loaded from a CDN.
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
6. **Document it** in `src/components/universal/README.md` and `docs/MCP_INSTRUCTIONS.md`.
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
