# 🚧 Interactive Roadmaps

> **An open-source, interactive, zero-backend learning platform for Software Engineering, AI, and System Design — with AI-powered, staged course generation.**

### 🌐 [→ Try the Live Demo](https://interactive-roadmaps.pages.dev/)
Experience the platform in your browser — no installation required. Connect your own Ollama or API key in Settings to unlock the AI Tutor and Course Generator.

---

## 💡 Why This Project?

Traditional learning platforms treat you like a passive consumer. Watch a video. Read a tutorial. Copy code.

**We believe you learn by doing.** That's why every lesson is interactive. Every concept has a sandbox. Every question gets a Socratic tutor that guides you — never gives you the answer.

And because we use your own compute (local Ollama or your API keys), we have no server costs, no vendor lock-in, and no privacy concerns.

---

## ✨ Key Features

### 🏗️ Core Engine
- **Zero-Backend Architecture** — Hosted entirely on Cloudflare Pages. All state managed locally via Zustand and IndexedDB.
- **Bring Your Own Compute (BYOK)** — Connect your own OpenAI, Groq, or local Ollama instance. No API keys stored on our servers.
- **Offline-First Design** — Works without an internet connection once loaded (with local Ollama).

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
- **Socratic Tutor** — Built-in chat with an "Anti-Cheat" system prompt. The AI *guides* you to answers, never gives them away.
- **Interview Mode** — Turns the chat into a progressive technical interview with scoring and feedback.
- **Prompt Library** — 10+ pre-built prompt starters to eliminate blank-canvas paralysis.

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
- **Offline support** — A service worker (`public/sw.js`) caches the app shell and hashed assets so a reload works without a network; AI calls are never cached. An offline banner explains what still works.
- **Local-first analytics** — `src/engine/analytics.ts` journals learning events in `localStorage` only. Nothing is sent anywhere unless you configure an endpoint, and no prompt or typed content is ever collected.
- **Resume interrupted generation** — `src/engine/generationSession.ts` persists the plan, source text and finished lessons as you go, so reloading mid-run no longer discards everything. The generator offers "Resume — N of M lessons done", regenerates only the unfinished slice, and clears the session on save or discard.
- **In-browser model (experimental)** — an optional WebGPU provider that loads WebLLM from a pinned CDN URL only when selected, so the dependency stays out of the bundle and out of everyone else's experience.
- **Accessibility** — Skip link, labelled icon buttons, `aria-live` generation status, focus traps in both dialogs, and a mobile drawer that is `inert` (not just off-screen) when closed.

---

## 🗺️ Roadmaps (Planned)

| Roadmap | Status | Description |
| :--- | :--- | :--- |
| **Software Engineering** | 🟡 In Progress | Programming fundamentals, data structures, algorithms |
| **AI Engineer** | 🔴 Planned | LLMs, RAG, Agents, Prompt Engineering, Evaluation |
| **System Design** | 🔴 Planned | Load balancers, caching, databases, scalability |
| **Backend** | 🔴 Planned | APIs, microservices, message queues, security |
| **Frontend** | 🔴 Planned | React, state management, performance, accessibility |

---

## 📁 Project Structure

```text
src/
├── components/
│   ├── core/          # SettingsModal, MarkdownRenderer, FloatingAITutor
│   ├── layout/        # Header, Sidebar
│   └── universal/     # Widget components (Sandbox, Mutator, ContextDiagram, TradeOff, SocraticChat)
├── engine/            # Core logic
│   ├── aiService.ts         # Unified adapter for OpenAI/Groq/Ollama
│   ├── courseGenerator.ts   # Two-phase generation orchestrator
│   ├── diagramGenerator.ts  # Staged diagram pipeline (text → JSON → merge)
│   ├── diagramPrompts.ts    # Per-stage diagram prompts + retry variants
│   ├── stageContext.ts      # S3 stage/course concept + budget + terminology tracker
│   ├── stagePrompts.ts      # S2 per-stage prompt templates + retry variants
│   ├── stageValidators.ts   # S4 per-stage output validation (tier-tolerant)
│   ├── stageAssembler.ts    # S5 merges stage output into a GeneratedLesson
│   ├── stagePipeline.ts     # S1 staged lesson generation orchestrator
│   ├── modelCapability.ts   # S6 model tier detection + tier configs
│   ├── generationHistory.ts # S8 IndexedDB stage journal for resume
│   ├── contextManager.ts    # Chat context-window trimming for conversations
│   ├── lessonParser.ts      # Two-pass parser (markdown + widget markers → JSON)
│   ├── generatorSchema.ts   # Zod schemas for plans, lessons, and widgets
│   └── registry.ts          # Universal widget registry
├── lib/               # Shared helpers (cn, diagramLayout auto-positioning)
├── curriculum/        # DAG data model and graph utilities
├── data/              # Prompt library, static content
├── hooks/             # Custom React hooks (useAIStream, useAIContext)
└── pages/             # Route components (Lesson, Home, CourseGenerator)

docs/MCP_INSTRUCTIONS.md # The "Brain" file for the MCP Content Factory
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
- **Framework:** Vite + React 18 + TypeScript (Strict Mode)
- **Styling:** Tailwind CSS + shadcn/ui
- **State:** Zustand (persisted to localStorage/IndexedDB)
- **Routing:** React Router
- **Content:** react-markdown + rehype-raw + rehype-highlight
- **Code Editor:** Monaco Editor
- **Storage:** Dexie (IndexedDB wrapper) for generated courses
- **Validation:** Zod schemas for all AI-generated content and stages
- **Testing:** Vitest + React Testing Library (230+ tests)
- **Hosting:** Cloudflare Pages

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
These are the only two cloud providers built in (`AIProvider` in `src/engine/settings.ts` is
`none | openai | groq | ollama`) — Anthropic and other OpenAI-compatible services are reachable
today by pointing the Ollama base URL at their `/v1` endpoint with a key.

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

#### Option 3: In-Browser Model (WebLLM, experimental)
No key, no local server, nothing installed. **Settings → In-Browser** picks a model that
downloads into your browser cache and runs on your GPU via WebGPU.

- Requires a WebGPU-capable browser (recent Chrome or Edge with hardware acceleration). The
  tab says so plainly and offers no provider when the browser cannot run one.
- First use downloads roughly 0.9–4.9 GB depending on the model; later visits reuse the cache.
- The package is **not** an npm dependency — it loads from a pinned CDN URL only when this
  provider is chosen, so the bundle stays small and the build stays dependency-light.
- Quality is around small-local-model level: expect the reduced widget set, and the tutor
  answering in one block rather than typing token by token.

If you already run Ollama, it remains the better local option — no browser download, and it
works in any browser.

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
- [ ] **MCP Integration:** `docs/MCP_INSTRUCTIONS.md` now teaches the syntax the parser actually accepts and content is validated by `src/engine/contentValidation.test.ts`; still open is the end-to-end authoring workflow for local AI agents.
- [x] **Context Diagram Widget:** AI-generated, read-only React Flow diagram (Zod schema, staged prompts, auto-layout, parser registration and tests) — replaces the removed free-form DiagramWidget.

### 🔴 Phase 7: Production Hardening
- [ ] Mobile responsiveness polish (especially for Monaco Editor fallbacks)
- [ ] React Error Boundaries for widget crashes
- [ ] SEO meta tags and OpenGraph images
- [ ] Accessibility audit (WCAG 2.1 AA)
- [ ] WebLLM integration (Tiny Models for zero-friction onboarding)

---

## 🤝 Contributing

This project is in active development. We welcome contributions!

### Adding New Widgets
Want to add a new universal widget? See `src/engine/registry.ts`. All widgets must:
- Accept JSON props (no hardcoded data)
- Be domain-agnostic (work for AI, Backend, Frontend, etc.)
- Include unit tests
- Be registered in the widget registry and generator schema

### Adding New Roadmaps
Create a new module bundle in `src/content/` and update `src/curriculum/graph.ts`.

---

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

---

**Built with ❤️ for developers who learn by doing.**

⭐ Star this repo if you find it useful!
