/**
 * Naming-fix version bumps (2026-12-30).
 *
 * Five additive vocabulary sections that name concepts the corpus teaches but
 * never names in the target lesson:
 *   - backend be-oop-solid      : polymorphism (the fourth pillar)
 *   - sd-perf-scale             : service discovery
 *   - sd-lb                     : service discovery (pool freshness angle)
 *   - sd-messaging-patterns     : publish/subscribe + choreography (pointer to sd-pubsub-choreography)
 *   - sd-caching-strategies     : the client/browser cache layer (Cache-Control / ETag / 304)
 *
 * Method: parse -> locate the target lesson -> RAW-TEXT scoped surgery so every
 * other byte (and every other lesson) is preserved exactly. Each fix:
 *   - refuses if the guard term is ALREADY present (idempotent skip),
 *   - refuses if the anchor heading is not found exactly once in that lesson,
 *   - verifies the markdown slice round-trips through JSON both ways,
 *   - bumps metadata.version minor (X.Y.Z -> X.(Y+1).0),
 *   - re-parses the whole file and deep-compares every non-target lesson,
 *   - backs the original up to _removed/ before writing, re-reads to prove it.
 *
 *   node scripts/naming-fixes.mjs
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

// ---- the five additive sections (ASCII; single quotes only) ----
const FIXES = [
  {
    id: 'be-oop-solid', guard: 'polymorphism', anchor: '## Composition over inheritance',
    section: `## Polymorphism: one call site, many behaviors

The SOLID pass above already used this idea without naming it: anything expecting a PaymentGateway works with any implementation, and checkout calls processor.pay(total) without branching on type. That is polymorphism - one call site, many behaviors, selected by the object that answers rather than by a conditional in the caller. It is the fourth pillar alongside encapsulation, abstraction and inheritance, and it is the one that makes open/closed concrete: a new payment provider is a new object that keeps the same promise, not a new branch in tested code. Polymorphism does not require inheritance. An interface plus independent implementations gives the same one-call-many-behaviors with none of the shared-internals risk; in a dynamic language even duck typing suffices - if it answers to pay, it can play the role. Name it when you see it: every strategy registry, every injected fake, every plugin is polymorphism doing practical work. The software-architecture track's OOP lesson goes deeper into modeling; here the vocabulary is the point, because recognizing polymorphism changes how you read every framework you use.`
  },
  {
    id: 'sd-perf-scale', guard: 'service discovery', anchor: '## Key takeaways',
    section: `## Service discovery: keeping the instance list fresh

Scaling out only works if callers can find the instances that currently exist. When autoscaling adds a node at noon and a health check removes a failed one at 12:05, a static list of upstream addresses is wrong within minutes. Service discovery is the mechanism that keeps that list current: instances register themselves (or are registered by the platform) in a registry such as Consul or etcd, health checks prune the dead, and clients or load balancers read the live set before routing. Three shapes recur: a registry the client queries, DNS-based discovery where a name resolves to the current healthy addresses, and a service mesh whose sidecar proxies handle discovery transparently so application code never sees it. The DNS shape carries a trap worth naming: clients and resolvers cache answers for the record's TTL, so a removed instance can keep receiving traffic until the cache expires. Discovery is what turns a pile of interchangeable nodes into a system that survives membership change; the backend service-mesh lesson builds the sidecar version of this idea.`
  },
  {
    id: 'sd-lb', guard: 'service discovery', anchor: '## Key takeaways',
    section: `## Where the load balancer gets its list

A load balancer is only as good as its pool of upstreams, and that pool is a living thing. Instances join when autoscaling reacts to load and leave when they fail a health check or are drained for a deploy; a balancer configured with a fixed list of addresses will route to the dead and ignore the new. Service discovery is what feeds the balancer a current pool: a registry such as Consul or etcd, DNS answers that resolve to the healthy set, or the platform's own endpoints API in Kubernetes. Two health notions cooperate here - discovery decides which instances exist, and health checks decide which of those are fit to receive traffic - and conflating them is a common bug: a registered instance can be alive but not ready. The practical trap is TTL caching: DNS-based pools linger on removed instances until the cache expires, which is why mesh and registry approaches push changes instead of waiting to be polled. The backend service-mesh lesson covers the sidecar form; the point here is that balancing presupposes discovery.`
  },
  {
    id: 'sd-messaging-patterns', guard: 'choreography', anchor: '## Key takeaways',
    section: `## Naming the style: publish/subscribe and choreography

Two names are worth attaching to the messaging shapes in this lesson. Publish/subscribe is the pattern where a publisher emits an event to a topic and every subscriber receives a copy, without the publisher knowing who they are; it is fan-out, and it contrasts with a point-to-point queue where each message is consumed by exactly one worker. The distinction decides your scaling model: subscribers each see every event, queue consumers share the work. Choreography is the architectural style built on top of publish/subscribe: each service reacts to events and emits its own, with no central coordinator telling the steps what to do next. Its opposite is orchestration, where one coordinator commands each participant. Choreography buys loose coupling and easy addition of new reactions; it pays with a flow that is hard to see end to end, which is why correlation ids and tracing matter. The patterns-depth lesson sd-pubsub-choreography works through the failure modes and the saga connection; here the vocabulary is the takeaway, because naming the style is what lets you reason about its coupling.`
  },
  {
    id: 'sd-caching-strategies', guard: 'Cache-Control', anchor: '## Key takeaways',
    section: `## The first cache layer: the client and the browser

The cheapest request is the one that never reaches your servers, and the first place to stop it is the client itself. A browser cache holds responses according to HTTP cache headers: Cache-Control with max-age says how long a response is fresh, and during that window the browser serves it from disk or memory without any network call. When freshness expires, a validator lets the browser revalidate cheaply - it sends If-None-Match with the response's ETag, and the server answers 304 Not Modified with no body when the content is unchanged, saving the transfer even though a round trip happened. This is a distinct layer from the server-side caches this lesson focuses on, and it sits in front of them: browser cache, then CDN or edge cache, then the application cache, then the database. Each layer absorbs reads the next would otherwise serve. The discipline is to set deliberate freshness and validation on every cacheable response, because an unset policy leaves browsers guessing - and a too-long max-age on a mutable resource serves stale data you cannot recall. Name the client layer first; it is the one you control with headers, not infrastructure.`
  }
];

const files = walk(CONTENT).sort();
const owner = new Map(); // lessonId -> file
const parsed = new Map(); // file -> bundle
for (const f of files) {
  let b;
  try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  parsed.set(f, b);
  for (const l of (b.lessons || [])) owner.set(l.id, f);
}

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

if (!existsSync(REMOVED)) mkdirSync(REMOVED, { recursive: true });
const ts = new Date().toISOString().replace(/[:.]/g, '-');
let applied = 0, skipped = 0;
const errors = [];

for (const fix of FIXES) {
  const file = owner.get(fix.id);
  if (!file) { errors.push(`${fix.id}: lesson not found in corpus`); continue; }
  const original = readFileSync(file, 'utf8');
  // Re-parse the CURRENT file, not the startup snapshot. When two fixes target
  // the same bundle (sd-lb and sd-caching-strategies both live in sd01), the
  // second fix must compare against the file as the first fix left it — else the
  // first fix's legitimate change reads as 'other lessons changed' and refuses.
  const bundle = JSON.parse(original);
  const lesson = bundle.lessons.find((l) => l.id === fix.id);
  const md = lesson.content.markdown;

  if (md.toLowerCase().includes(fix.guard.toLowerCase())) {
    console.log(`SKIP  ${fix.id}: guard term "${fix.guard}" already present (idempotent)`);
    skipped++; continue;
  }
  if (md.split(fix.anchor).length - 1 !== 1) {
    const heads = (md.match(/^## .*$/gm) || []).join(' | ');
    errors.push(`${fix.id}: anchor "${fix.anchor}" not found exactly once. Headings: ${heads}`);
    continue;
  }
  const newMd = md.replace(fix.anchor, fix.section + '\n\n' + fix.anchor);

  const idIdx = findIdIndex(original, fix.id);
  if (idIdx === -1) { errors.push(`${fix.id}: id token not found in raw text`); continue; }
  let slice;
  try { slice = mdSlice(original, idIdx); } catch (e) { errors.push(`${fix.id}: ${e.message}`); continue; }
  if (JSON.parse('"' + slice.raw + '"') !== md) { errors.push(`${fix.id}: markdown slice does not round-trip`); continue; }
  if (JSON.stringify(md).slice(1, -1) !== slice.raw) { errors.push(`${fix.id}: file escaping differs from JSON.stringify (refusing)`); continue; }
  if (original.split(slice.raw).length - 1 !== 1) { errors.push(`${fix.id}: markdown slice not unique in file`); continue; }

  const newRaw = JSON.stringify(newMd).slice(1, -1);
  let text = original.slice(0, slice.valStart) + newRaw + original.slice(slice.end);

  // version bump: first "version" after the lesson id (metadata precedes content)
  const vIdx = text.indexOf('"version":', idIdx);
  const vRe = /"version":\s*"(\d+)\.(\d+)\.(\d+)"/;
  const m = vRe.exec(text.slice(vIdx, vIdx + 80));
  if (!m) { errors.push(`${fix.id}: version field not found`); continue; }
  const oldVer = `${m[1]}.${m[2]}.${m[3]}`;
  const newVer = `${m[1]}.${Number(m[2]) + 1}.0`;
  text = text.slice(0, vIdx) + text.slice(vIdx).replace(vRe, `"version": "${newVer}"`);

  // verify whole-file parse + non-target lessons unchanged + target updated
  let after;
  try { after = JSON.parse(text); } catch (e) { errors.push(`${fix.id}: result not valid JSON - ${e.message}`); continue; }
  const beforeLessons = bundle.lessons;
  const afterLessons = after.lessons;
  let ok = afterLessons.length === beforeLessons.length;
  for (let i = 0; i < beforeLessons.length && ok; i++) {
    if (beforeLessons[i].id === fix.id) {
      ok = afterLessons[i].content.markdown === newMd && afterLessons[i].metadata.version === newVer;
    } else ok = deepEq(beforeLessons[i], afterLessons[i]);
  }
  if (!ok) { errors.push(`${fix.id}: post-edit verification failed (other lessons changed or target wrong)`); continue; }

  const backup = join(REMOVED, basename(file).replace(/\.json$/, '') + '.pre-naming-' + ts + '.json');
  writeFileSync(backup, original);
  writeFileSync(file, text);
  const reread = JSON.parse(readFileSync(file, 'utf8'));
  const rl = reread.lessons.find((l) => l.id === fix.id);
  if (rl.content.markdown !== newMd || rl.metadata.version !== newVer) {
    errors.push(`${fix.id}: disk re-read mismatch`); continue;
  }
  const addedWords = newMd.split(/\s+/).length - md.split(/\s+/).length;
  console.log(`OK    ${fix.id}  (${relative(ROOT, file)})  +${addedWords} words  version ${oldVer} -> ${newVer}  backup ${basename(backup)}`);
  applied++;
}

// census
let bundles = 0, modules = 0, lessons = 0, widgets = 0;
for (const f of walk(CONTENT).sort()) {
  let b; try { b = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
  bundles++; modules++;
  for (const l of (b.lessons || [])) { lessons++; widgets += (l.content.widgets || []).length; }
}
console.log(`\n[naming-fixes] applied ${applied}, skipped ${skipped}, errors ${errors.length}`);
console.log(`[naming-fixes] census: ${bundles} bundles, ${modules} modules, ${lessons} lessons, ${widgets} widgets`);
if (errors.length) { for (const e of errors) console.error('  ERROR ' + e); process.exit(1); }
