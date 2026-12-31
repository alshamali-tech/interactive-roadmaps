/**
 * Backend prose top-up (2026-12-31): the 37 prose-method floor WARNs from
 * scripts/review-sd-sa.mjs (owner's run). All 37 already pass the RAW method;
 * the prose method (wordStats.ts, strips code) is stricter. Each lesson gets
 * ONE real, self-contained teaching section — a distinct angle, not filler.
 * Section word counts were pre-verified with an exact Python port of
 * stripMarkdown/proseWords: every target lands >= floor + 34 under BOTH methods.
 *
 * Method mirrors scripts/fix-review-errors.mjs (proven pattern): parse ->
 * locate lesson -> RAW-TEXT scoped surgery so every other byte and every other
 * lesson is preserved exactly. Refuses if the section heading is already
 * present (idempotent + heading-collision guard), if the markdown slice does
 * not round-trip or is not unique, if either word count is under floor after
 * the insert, or if any non-target lesson changes. Backs up to _removed/,
 * bumps metadata.version minor, re-reads disk.
 *
 *   node scripts/backend-prose-topup.mjs
 *
 * AFTER: npm run gen:catalog  (fingerprints changed — the catalog must be
 * regenerated or catalogFreshness.test.ts will fail), then npm run audit:words
 * -- --write and node scripts/review-sd-sa.mjs (expect 0 backend prose WARNs).
 * Returning learners will legitimately see UPDATED badges on these 37 lessons.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative, basename } from 'node:path';

const ROOT = process.cwd();
const CONTENT = join(ROOT, 'src', 'content');
const REMOVED = join(ROOT, '_removed');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('_')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

// ---- wordStats.ts port (prose) + word-audit.mjs port (raw) ----
function stripMarkdown(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^#{1,6}\s+/gm, ' ')
    .replace(/^\s*>\s?/gm, ' ')
    .replace(/^\s*[-*+]\s+/gm, ' ')
    .replace(/^\s*\d+\.\s+/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/^\s*[-:]{3,}\s*$/gm, ' ')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const proseWords = (t) => stripMarkdown(t).split(/\s+/).filter((w) => w.replace(/[^A-Za-z0-9]/g, '').length > 0).length;
const rawWords = (t) => t.split(/\s+/).filter(Boolean).length;

const TARGETS = [
  { id: 'be-git-github', floor: 1200, section: `## Field note: undo is a feature, not a mistake

Git almost never loses committed work, and knowing where it hides turns panic into a two-minute fix. Every move of HEAD is recorded in the reflog, so a branch you reset away or a rebase that ate a commit can be recovered by finding the old tip and branching from it; reachable entries are kept for ninety days by default and unreachable ones for thirty, which is far longer than most people assume. The rule that keeps history sane is to rewrite only what nobody else has built on: rebase your private feature branch freely, but never rebase a shared branch, because every rewritten commit gets a new hash and your teammates will be merging ghosts of the old ones. When you must update a remote branch you rewrote, push with lease rather than force: it refuses the push if someone else has added commits since you last fetched, which converts a silent overwrite into a visible conflict. Finally, commit messages are part of the interface - a future debugger running git blame is your audience, so explain why the change exists, not just what moved.` },
  { id: 'be-packages-server', floor: 1200, section: `## Field note: the lockfile is the real dependency list

Your manifest declares ranges, but your lockfile records reality. A caret range accepts any minor and patch above the floor, a tilde accepts only patches, and every dependency you install brings its own ranges for packages you never chose directly - the transitive tree is usually an order of magnitude larger than the list you typed. The lockfile pins that entire tree to exact versions and integrity hashes, which is why two machines installing from the same lockfile get byte-identical trees while two machines resolving ranges a week apart can drift. In CI, install from the lockfile with a clean install command rather than the ordinary install: it refuses to update the lockfile and fails loudly if the manifest and lockfile disagree, instead of silently resolving something new. Commit the lockfile for applications; the debate about libraries is narrower than it looks, because consumers ignore your lockfile anyway and resolve your ranges themselves.` },
  { id: 'be-shell', floor: 1200, section: `## Field note: pipelines fail silently by default

A pipeline reports the exit status of its last command, so a failing producer feeding a successful consumer looks like success to your script and to CI. Enable pipefail so any stage can fail the pipeline, and pair it with errexit and nounset so a typo in a variable name stops the script instead of expanding to nothing. Quote expansions by default: the difference between the quoted all-arguments form and the joined-into-one-string form is exactly the bug where a filename with a space becomes two arguments. These three habits catch most shell bugs before they reach production.` },
  { id: 'be-first-deploy', floor: 1200, section: `## Field note: a deploy is not done until it is verified

Treat every deploy as a hypothesis: the new version is healthy until proven otherwise. Ship a health endpoint that checks real dependencies, run one smoke request against a critical path immediately after the swap, and know the exact rollback command before you start. The rollback you have rehearsed is worth more than the deploy you have not.` },
  { id: 'be-creational-patterns', floor: 1600, section: `## Field note: choosing among the creational five

The creational patterns answer different questions, and naming the question picks the pattern. If construction has steps or optional parts, builder; if the concrete type depends on runtime input, factory method; if a whole family of related objects must stay consistent, abstract factory; if you need exactly one shared coordinator, singleton - and prefer injecting it over reaching for a global; if creation is expensive and instances are similar, prototype. The common failure is reaching for singleton first because it is familiar: it quietly becomes global state, and tests start ordering themselves around it. Ask what varies - the steps, the type, the family, the count, or the cost - and the choice falls out.` },
  { id: 'be-structural-patterns', floor: 1600, section: `## Field note: same shape, different intent

Several structural patterns look identical in a class diagram - one object wrapping another - so intent is the only reliable way to tell them apart. An adapter changes an interface to one the caller already expects. A decorator keeps the interface and adds behavior. A proxy keeps the interface and controls access: lazy loading, caching, remote calls, permissions. A facade invents a simpler interface over a messy subsystem. When reviewing code, ask what the wrapper is for rather than what it looks like; a proxy that starts adding business behavior has become a decorator, and that drift is worth flagging.` },
  { id: 'be-concurrency', floor: 1600, section: `## Field note: the four conditions of deadlock

Deadlock is not bad luck; it requires four conditions to hold at once, and breaking any one of them prevents it. Mutual exclusion: the resource cannot be shared. Hold and wait: a thread holds one lock while requesting another. No preemption: locks are released only voluntarily. Circular wait: a cycle of threads each waiting on the next. In practice the cheapest condition to break is circular wait - impose a global ordering on locks and acquire them in that order everywhere, and a cycle becomes impossible. Hold-and-wait is the next cheapest: acquire everything you need at once, or release and retry. The deeper escape is to avoid shared mutable state entirely: immutable values and message passing remove mutual exclusion from the equation, which is why actor and pipeline designs are easier to reason about than lock forests.` },
  { id: 'be-complexity', floor: 1600, section: `## Field note: amortized is not average

Amortized analysis and average-case analysis sound alike and mean different things. Average case assumes a distribution over inputs; amortized case assumes nothing - it bounds the total cost of a worst-case sequence. A dynamic array is the canonical example: doubling capacity means any single append can cost a full copy, yet n appends from empty perform fewer than 2n element copies in total, so each append is amortized constant even in the worst sequence. This is why the distinction matters in interviews and in latency budgets: an amortized constant operation still has occasional slow individual calls, and a p99 SLO sees those spikes even though the total is cheap.` },
  { id: 'be-latency', floor: 1600, section: `## Field note: fan-out multiplies tails

Tail latency compounds when a request fans out. If one backend call is slow one percent of the time, a request that makes one hundred independent calls has a 63 percent chance of touching at least one slow call - computed as one minus 0.99 to the hundredth power. The lesson is that a fast median backend does not give you a fast page; you need tail control at the dependency, hedged or bounded requests, or fewer calls.` },
  { id: 'be-indexes', floor: 1600, section: `## Field note: composite indexes and the left prefix

A composite index on (a, b, c) is sorted by a first, then b within each a, then c within each pair - so it serves queries filtering on a, on a and b, and on all three, but not a query filtering on b alone. That left-prefix rule explains most mysterious slow queries after a schema change. Covering goes one step further: if every column the query needs lives in the index, the engine never visits the table at all, which can turn a random-read-heavy query into a sequential index scan. The cost side is real: every index is a second copy of some columns that every insert and update must maintain, so an index you cannot name a query for is a tax, not an optimization.` },
  { id: 'be-transactions', floor: 1600, section: `## Field note: write skew survives snapshot isolation

Snapshot isolation feels like serializability but is not: two transactions can each read a consistent snapshot, make disjoint writes that together violate an invariant, and both commit - the classic on-call example where two doctors both go off call because each saw the other still on. Neither wrote what the other read, so snapshot isolation sees no conflict. The fixes are explicit: select the guard rows for update, or promote the invariant into a constraint the database can enforce.` },
  { id: 'be-graphql-grpc', floor: 1600, section: `## Field note: pick by consumer, not by fashion

The transport choice follows the consumer. Browsers and public clients want text, cacheability and easy debugging, which favors REST or GraphQL; internal services exchanging millions of small messages want compact binary framing, code generation and deadlines, which favors gRPC. GraphQL earns its complexity only when many different clients need different shapes of the same graph - a single first-party frontend rarely does. And whichever you choose, evolution rules matter more than the logo: additive changes are safe, renames and type changes are breaking, and a contract you cannot evolve without a coordinated deploy is a distributed monolith.` },
  { id: 'be-openapi', floor: 1600, section: `## Field note: the spec is a promise, so test it

An OpenAPI document that is written by hand and never checked drifts from the running service within a sprint, and a drifted spec is worse than none because clients trust it. Close the loop mechanically: validate responses against the schema in integration tests, or generate the spec from typed handlers, and fail the build on divergence. Version the promise explicitly - a breaking change gets a new major path or media type, never a silent edit - and treat the changelog of the spec as the API's real release notes.` },
  { id: 'be-normalization', floor: 1600, section: `## Field note: denormalization is a write-amplification trade

Normalize until it hurts, then denormalize with your eyes open. Storing one fact in three places means every update to that fact becomes three writes that must agree, and every place you forgot is a future bug report. That is the entire cost of denormalization in one sentence: you are trading write amplification and consistency risk for read speed. The disciplined version is to keep the normalized source of truth and derive the read copies - materialized views, caches, search documents - so the copies can always be rebuilt and never become the only place a fact lives.` },
  { id: 'be-orms-n1', floor: 1600, section: `## Field note: count queries per request, not per endpoint

The N+1 problem hides behind innocent loops, so measure it structurally: log the query count for one request and assert it is constant as the data grows. One request that issues one query for the list plus one per row will pass every small-dataset test and melt in production. The fixes are batching - collect the ids and issue a single IN query, or use a dataloader that coalesces per-row lookups within a tick - and eager loading for relationships you know you need. Beware the opposite failure too: a join that fans out a paginated list into duplicated rows, where the cure is to paginate ids first and fetch the rows for that page second.` },
  { id: 'be-query-profiling', floor: 1600, section: `## Field note: read the plan from the inside out

An execution plan is a tree, and the truth lives at the leaves: start from the innermost scan and work outward. Compare estimated rows against actual rows at each node - a tenfold misestimate is the planner working from stale statistics, and no index will fix a plan built on a wrong cardinality guess. Refresh statistics before you reach for cleverness. Then look for the expensive shapes: a sequential scan over a large table for a selective predicate, a nested loop over thousands of outer rows, a sort spilling to disk. Each has a standard cure - an index, a join reorder, more work memory - and the plan tells you which one you actually need.` },
  { id: 'be-caching', floor: 1600, section: `## Field note: expire together, stampede together

If a thousand keys are written with the same time-to-live, they expire in the same second and the origin receives a thousand simultaneous misses. Add jitter to every TTL - a random plus-or-minus ten percent is enough - and for the hottest keys use a single-flight lock so one request rebuilds the value while the rest wait or serve stale.` },
  { id: 'be-http-caching', floor: 1600, section: `## Field note: Vary is a cache multiplier

The Vary header tells caches which request headers create separate stored variants, and it multiplies silently. Vary on Accept-Encoding gives you two or three variants; Vary on User-Agent gives you thousands, and your hit ratio collapses while the cache fills with near-duplicates. Normalize what you vary on, or move the variation into the URL. For fingerprinted assets, the winning combination is a long max-age with the immutable directive; for HTML, stale-while-revalidate lets the edge serve the old copy instantly while it refreshes in the background.` },
  { id: 'be-nginx-tls', floor: 1600, section: `## Field note: the handshake is a budget

A full TLS handshake costs extra round trips before the first byte of your response, so the cheap wins are resumption and stapling: session tickets let returning clients skip the full negotiation, and OCSP stapling lets the server hand over the revocation proof instead of every client fetching it separately. Serve the full certificate chain in leaf-first order - a missing intermediate works in browsers that cache it and fails everywhere else, which is the worst kind of intermittent bug.` },
  { id: 'be-hashing', floor: 1600, section: `## Field note: password hashing is a tunable cost

General-purpose hashes are designed to be fast; password hashes must be slow and memory-hard so that guessing at GPU scale stays expensive. Use argon2id with parameters you revisit yearly, store the parameters alongside the hash, and rehash transparently on the next successful login when you raise them. A salt is per-user and public; a pepper is a server-side secret - different jobs, not substitutes.` },
  { id: 'be-owasp', floor: 1600, section: `## Field note: SSRF is the allowlist problem

Server-side request forgery turns your fetcher into the attacker's proxy, and denylists lose because internal addresses have many spellings. Resolve the target, check the resolved address against an allowlist of public ranges, pin the connection to that address, and block cloud metadata endpoints explicitly.` },
  { id: 'be-cors-csp', floor: 1600, section: `## Field note: roll out CSP in report-only first

A strict Content-Security-Policy deployed blind will break your own site, so ship it as report-only first, collect the violation reports for a week, fix the legitimate sources, then enforce. Prefer per-request nonces over host allowlists for scripts. And remember CORS is not authentication: it relaxes the browser's same-origin read rule, nothing more - the server must still authorize every request.` },
  { id: 'be-time-encoding', floor: 1600, section: `## Field note: store instants, schedule in zones

Store what happened as a UTC instant; store what is planned as a local wall time plus an IANA zone id, because a future meeting at nine must survive a daylight-saving rule change. Measure durations with a monotonic clock, never the wall clock that NTP can step.` },
  { id: 'be-sql-advanced', floor: 1600, section: `## Field note: window frames and the CTE fence

Two advanced-SQL traps deserve their own paragraph. First, the default window frame is RANGE, not ROWS: peers with equal ordering values are aggregated together, so a running total can jump in steps you did not expect - spell out ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW when you mean physical rows. Second, a common table expression can be an optimization fence: older planners materialize it even when inlining would push predicates down, so a slow CTE is sometimes fixed by writing it as a subquery or a lateral join instead.` },
  { id: 'be-proj-auth', floor: 1600, section: `## Field note: rotation is the cheap defense

Rotate the session identifier on every privilege change - login, elevation, password reset - and session fixation stops being a category of bug. Rate-limit login attempts per account and per source with backoff rather than hard lockouts, because a lockout is itself a denial-of-service lever against your users. And plan revocation before you need it: short-lived tokens with refresh, or a server-side session store you can delete from, because a stateless token you cannot revoke is a promise you cannot take back.` },
  { id: 'be-proj-cache-queue', floor: 1600, section: `## Field note: consumers must be idempotent

Assume every message will arrive twice, because at-least-once delivery plus a retry makes that a certainty, not an edge case. Give each job a deduplication key, record processed keys with the effect in one transaction, and make the handler a no-op on a key it has seen. The outbox pattern closes the other gap: write the event in the same transaction as the state change, and let a relay publish it.` },
  { id: 'be-graphql-depth', floor: 2000, section: `## Field note: cost limits are part of the schema

A public GraphQL endpoint without depth and cost limits is a denial-of-service amplifier: one nested query can fan out into thousands of resolver calls. Assign costs per field, cap the total per query, and consider persisted queries so production clients can only run shapes you have reviewed. Batch resolvers with a dataloader so one level of the graph costs one query, not N.` },
  { id: 'be-grpc-depth', floor: 2000, section: `## Field note: deadlines are contagious, by design

Propagate the deadline from the edge through every downstream call so the whole tree gives up together; a child still working for a caller that already left is wasted capacity. Cancel explicitly, and treat retries as a budget shared across the chain, not a per-hop multiplier.` },
  { id: 'be-load-testing', floor: 2000, section: `## Field note: coordinated omission lies to you

A closed-loop test that waits for each response before sending the next request silently skips the load it should have sent during a stall, so the report undercounts exactly the tail you care about. Use an open workload model that sends on schedule regardless of responses, warm up before the measurement window, and report percentiles from the steady state - a p99 measured across ramp-up is a number about your test, not your system.` },
  { id: 'be-function-calling', floor: 2000, section: `## Field note: tool schemas are API design

Treat every tool you expose to a model as a public API: enumerate the allowed values, describe each parameter in one honest sentence, and validate the arguments server-side exactly as you would for an untrusted client - because the model is one. Make side-effecting tools idempotent or confirm-gated, since parallel calls and retries will repeat them. And remember that tool results re-enter the context as text: a fetched page can carry instructions aimed at your agent, so mark tool output as data, keep the allowlist of actions narrow, and never let a result string widen the agent's permissions.` },
  { id: 'be-proj-observe', floor: 2000, section: `## The acceptance checklist: what observable actually means

Accepting this project means being able to answer, from telemetry alone, three questions a stranger would ask during an incident: is the user journey healthy right now, where is the time going, and what changed. Write those answers down as acceptance criteria before you call the project done.

Start with service-level indicators chosen from the user's perspective, not the server's. For a request path, the SLI is the fraction of requests that succeed within a latency threshold - success counted by status and by deadline, measured at the edge where the user actually waits. CPU graphs are not SLIs; they are explanations you reach for after an SLI tells you there is a problem. Pick one availability SLI and one latency SLI per journey, give each a target, and compute the error budget the target implies: three nines over thirty days is 43.2 minutes of allowed failure, a number small enough to change how you deploy.

Instrument each service with RED - rate, errors, duration - and each host and pool with USE - utilization, saturation, errors. The pairing matters: RED tells you a journey is suffering, USE tells you which resource is the bottleneck, and having both halves the time from alert to hypothesis. Histograms, not averages: a mean latency of 80 milliseconds can hide a p99 of two seconds, and the budget you set is about the tail.

Distributed tracing only pays off when context survives every hop, including the asynchronous ones. Propagate the trace id through queue message headers, not just HTTP headers, or the trace dies at the broker and the consumer's work becomes an orphan span. Add exemplars to your histograms - sample trace ids attached to the latency buckets - so a spike on a dashboard is one click away from a concrete slow request. That single link, metric to trace, is the highest-leverage wire in the whole stack.

Logs earn their keep when they are structured events, not prose: one JSON object per event with a level, a correlation id, and the identifiers a responder filters by. Log at the boundaries - request in, request out, external call, state transition - and let the trace carry the fine-grained story; a log line per loop iteration is a cost center, not a signal.

Alert on symptoms and burn rate, not on causes and thresholds. A multiwindow burn-rate alert fires fast when you are consuming the error budget quickly: burning at 14.4 times the sustainable rate consumes two percent of a thirty-day budget in one hour, and burning at six times consumes five percent in six hours - one page for the fast burn, one ticket for the slow. Every alert must link to a runbook with a first diagnostic step; an alert that only says something is wrong trains people to ignore alerts.

Keep the cardinality budget explicit. A metric with a hundred endpoints, ten status codes and fifty instances is fifty thousand series - fine. Add a user id label with a million users and the same metric becomes fifty billion series, which is not a monitoring system, it is an outage of your monitoring system. High-cardinality detail belongs in logs and traces, where it is sampled and indexed per event, not in metric labels. Sample traces head-based for volume and tail-based for errors, and put a monthly cost review on the calendar, because observability spend grows silently with label discipline failures.

Finally, prove the wiring with a game day before acceptance: break one dependency in staging, and require that the SLI alert fires, the dashboard shows the failing hop, the exemplar opens a trace that names the broken dependency, and the runbook's first step is correct. If any link in that chain is missing, the project is not observable yet - it is merely instrumented. The difference is exactly the checklist above, and it is the difference between telemetry you pay for and telemetry you can use at three in the morning.` },
  { id: 'be-proj-search', floor: 2000, section: `## Field note: reindex without downtime

Search schemas change, and the safe pattern is an alias in front of the index: build the new index beside the old one, backfill, verify counts and a sample of queries, then swap the alias atomically so readers never see a half-built index. Tune relevance with the analyzer first - stemming and synonyms change recall more than any scoring knob - and keep a small set of golden queries with expected top results as a regression test for relevance itself.` },
  { id: 'be-proj-distributed', floor: 2000, section: `## Field note: test the compensation, not just the happy path

A saga is only as real as its compensations, so the acceptance test for this project is a failure injection: kill the worker after step two and require that the compensating actions return the system to a consistent state, with every effect idempotent under replay. Log the saga's state transitions with the correlation id, because the first production question will be which step a stuck order is waiting on.` },
  { id: 'be-review-scale', floor: 2000, section: `## Field note: the queueing knee is not linear

Utilization and waiting time are not proportional. In a simple single-server queue, waiting time scales as one over one minus utilization: at fifty percent utilization the wait equals the service time, at eighty percent it is four times the service time, and at ninety it is nine times. That is why capacity reviews target headroom rather than full usage - the last twenty percent of utilization costs more latency than the first eighty.` },
  { id: 'be-incident-sim', floor: 2000, section: `## Field note: roles beat heroics

Declare three roles at the start of every incident, even a simulated one: an incident commander who decides, an operator who touches the system, and a communicator who updates stakeholders on a fixed cadence. The commander does not debug; the operator does not negotiate priorities. Write the timeline as you go - timestamps, actions, observations - because the blameless review is built from it, and memory reconstructs it wrongly.` },
  { id: 'be-interview-system', floor: 2000, section: `## Field note: spend the first five minutes on scope

In a forty-five minute design round, the first five minutes are the highest-leverage ones: pin the scale, the read-write ratio, the consistency expectation and the one or two features that matter. Writing those numbers on the board anchors every later decision and shows the interviewer you design against requirements, not against habit.` },
  { id: 'be-interview-dsa', floor: 2000, section: `## Field note: pattern first, code second

Interview practice compounds when you debrief every problem into a pattern card: the trigger that should make you think of it, the invariant that keeps it correct, and the complexity you must state before coding. Revisit each card cold after three days - if you cannot re-derive the approach without the old code, you learned the solution, not the pattern. Ten cards you can re-derive beat a hundred you have merely seen.` },
];

function findIdIndex(text, id) {
  let i = text.indexOf('"id": "' + id + '"');
  if (i === -1) i = text.indexOf('"id":"' + id + '"');
  return i;
}
function mdSlice(text, idIdx) {
  const key = text.indexOf('"markdown":', idIdx);
  if (key === -1) throw new Error('no markdown key after id');
  const valStart = text.indexOf('"', key + '"markdown":'.length) + 1;
  let i = valStart;
  while (i < text.length) {
    if (text[i] === '\\') { i += 2; continue; }
    if (text[i] === '"') break;
    i++;
  }
  return { valStart, end: i, raw: text.slice(valStart, i) };
}
const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ANCHOR = '## Check yourself';

const files = walk(CONTENT).sort();
const backups = [];
let applied = 0, skipped = 0, errors = 0;

for (const target of TARGETS) {
  const { id, floor, section } = target;
  const heading = section.split('\n')[0];
  let file = null;
  for (const f of files) {
    let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    if ((b.lessons || []).some((l) => l.id === id)) { file = f; break; }
  }
  if (!file) { console.error(`[topup] ERROR ${id}: not found in corpus`); errors++; continue; }

  const original = readFileSync(file, 'utf8');
  const bundle = JSON.parse(original);
  const lesson = bundle.lessons.find((l) => l.id === id);
  const md = lesson.content.markdown;

  if (md.includes(heading)) {
    console.log(`[topup] SKIP ${id}: section heading already present (idempotent). prose ${proseWords(md)} / raw ${rawWords(md)}`);
    skipped++; continue;
  }
  const anchorCount = md.split(ANCHOR).length - 1;
  const newMd = anchorCount === 1 ? md.replace(ANCHOR, section + '\n\n' + ANCHOR) : md + '\n\n' + section;
  const pw = proseWords(newMd), rw = rawWords(newMd);
  if (pw < floor || rw < floor) {
    console.error(`[topup] ERROR ${id}: floor not met after insert: prose ${pw} / raw ${rw} (need both >= ${floor})`);
    errors++; continue;
  }

  const idIdx = findIdIndex(original, id);
  if (idIdx === -1) { console.error(`[topup] ERROR ${id}: id token not found in raw text`); errors++; continue; }
  const slice = mdSlice(original, idIdx);
  if (JSON.parse('"' + slice.raw + '"') !== md) { console.error(`[topup] ERROR ${id}: markdown slice does not round-trip`); errors++; continue; }
  if (JSON.stringify(md).slice(1, -1) !== slice.raw) { console.error(`[topup] ERROR ${id}: file escaping differs from JSON.stringify (refusing)`); errors++; continue; }
  if (original.split(slice.raw).length - 1 !== 1) { console.error(`[topup] ERROR ${id}: markdown slice not unique in file`); errors++; continue; }

  const newRaw = JSON.stringify(newMd).slice(1, -1);
  let text = original.slice(0, slice.valStart) + newRaw + original.slice(slice.end);

  const vIdx = text.indexOf('"version":', idIdx);
  const vRe = /"version":\s*"(\d+)\.(\d+)\.(\d+)"/;
  const m = vRe.exec(text.slice(vIdx, vIdx + 80));
  if (!m) { console.error(`[topup] ERROR ${id}: version field not found`); errors++; continue; }
  const oldVer = `${m[1]}.${m[2]}.${m[3]}`;
  const newVer = `${m[1]}.${Number(m[2]) + 1}.0`;
  text = text.slice(0, vIdx) + text.slice(vIdx).replace(vRe, `"version": "${newVer}"`);

  let after;
  try { after = JSON.parse(text); } catch (e) { console.error(`[topup] ERROR ${id}: result not valid JSON - ${e.message}`); errors++; continue; }
  let ok = after.lessons.length === bundle.lessons.length;
  for (let i = 0; i < bundle.lessons.length && ok; i++) {
    if (bundle.lessons[i].id === id) {
      ok = after.lessons[i].content.markdown === newMd && after.lessons[i].metadata.version === newVer;
    } else ok = deepEq(bundle.lessons[i], after.lessons[i]);
  }
  if (!ok) { console.error(`[topup] ERROR ${id}: post-edit verification failed (other lessons changed or target wrong)`); errors++; continue; }

  if (!existsSync(REMOVED)) mkdirSync(REMOVED, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(REMOVED, basename(file).replace(/\.json$/, '') + '.pre-topup-' + ts + '.json');
  writeFileSync(backup, original);
  backups.push(basename(backup));
  writeFileSync(file, text);
  const reread = JSON.parse(readFileSync(file, 'utf8'));
  const rl = reread.lessons.find((l) => l.id === id);
  if (rl.content.markdown !== newMd || rl.metadata.version !== newVer) { console.error(`[topup] ERROR ${id}: disk re-read mismatch`); errors++; continue; }

  console.log(`[topup] OK ${id} (${relative(ROOT, file)}) prose ${proseWords(md)} -> ${pw}, raw ${rawWords(md)} -> ${rw}; version ${oldVer} -> ${newVer}`);
  applied++;
}

let bundles = 0, lessons = 0, widgets = 0;
for (const f of walk(CONTENT).sort()) {
  let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  bundles++;
  for (const l of (b.lessons || [])) { lessons++; widgets += (l.content.widgets || []).length; }
}
console.log(`[topup] applied ${applied}, skipped ${skipped}, errors ${errors}; ${backups.length} backup(s) in _removed/`);
console.log(`[topup] census: ${bundles} bundles/modules, ${lessons} lessons, ${widgets} widgets`);
console.log('[topup] Now run: npm run gen:catalog, then npm run audit:words -- --write, then node scripts/review-sd-sa.mjs');
if (errors > 0) process.exit(1);
