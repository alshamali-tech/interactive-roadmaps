/**
 * Per-lesson SEO + GEO prerendering — the build step that makes lessons findable
 * AND citable by answer engines.
 *
 * The app is a client-rendered SPA: without this, every URL serves the same
 * shell and crawlers see one page. This script runs AFTER `vite build`, reads
 * dist/index.html, and writes one static HTML file per track and per lesson
 * with the real title, description, canonical, OpenGraph, JSON-LD and a readable
 * no-JS body inside #root. React's createRoot replaces that body on mount, so the
 * interactive app is unchanged.
 *
 * GEO (generative engine optimization): answer engines (ChatGPT, Perplexity,
 * Claude, Google AI Overviews) do not run JS. They cite pages whose static HTML
 * carries real, extractable prose + structured data. So each lesson page ships
 * its intro prose, section outline, key takeaways and a FAQ (from "Check
 * yourself"), plus Course / BreadcrumbList / FAQPage JSON-LD. We also emit
 * /llms.txt (the emerging convention) and allow the AI crawlers in robots.txt.
 *
 * Flat `.html` files (dist/lesson/<id>.html) so Cloudflare Pages serves the clean
 * no-slash URL with a 200 and canonical/sitemap/React Router agree.
 *
 * Run: npm run build   (tsc -b && og-image && vite build && node scripts/prerender.mjs)
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const dist = join(root, 'dist');
const contentDir = join(root, 'src', 'content');
const SITE = 'https://interactive-roadmaps.pages.dev';
const SITE_NAME = 'Interactive Roadmaps';
const OG_IMAGE = `${SITE}/og-image.png`;

const shellPath = join(dist, 'index.html');
if (!existsSync(shellPath)) {
  console.error('[prerender] dist/index.html not found — run `vite build` first.');
  process.exit(1);
}
const shell = readFileSync(shellPath, 'utf8');

// ── glossary data (single source of truth shared with the app's glossary.ts) ──
const glossaryTerms = JSON.parse(
  readFileSync(join(root, 'src', 'curriculum', 'glossary.json'), 'utf8')
).terms;

// ── display order: reuse the app's TRACK_ORDER (src/curriculum/graph.ts) ──
// The static home / llms.txt / JSON-LD previously sorted tracks alphabetically,
// which disagreed with the app's pedagogical order. Extract the same array the app
// uses (algorithmic, no duplicated list) so static and interactive order match.
const graphSrc = readFileSync(join(root, 'src', 'curriculum', 'graph.ts'), 'utf8');
const orderMatch = /const TRACK_ORDER = \[([\s\S]*?)\]/.exec(graphSrc);
const TRACK_ORDER = orderMatch ? [...orderMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
const trackRank = (id) => { const i = TRACK_ORDER.indexOf(id); return i === -1 ? TRACK_ORDER.length : i; };

// ── collect live bundles (same rules as the loader: skip _drafts/_removed) ──
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '_drafts' || name === '_removed' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const tracks = new Map();
const unreadable = [];
for (const file of walk(contentDir)) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    // Silent `continue` here meant a malformed bundle disappeared from the
    // prerendered site — no page, no sitemap entry, no message. Name the file and
    // point at the offset so it can actually be fixed.
    const text = readFileSync(file, 'utf8');
    const offset = Number(/position (\d+)/.exec(error?.message ?? '')?.[1]);
    let where = '';
    if (Number.isFinite(offset)) {
      const upto = text.slice(0, offset);
      where = ` at line ${upto.split('\n').length}, column ${offset - (upto.lastIndexOf('\n') + 1) + 1}`;
    }
    unreadable.push(`${relative(process.cwd(), file)}: ${error?.message ?? 'invalid JSON'}${where}`);
    continue;
  }
  if (!data || data.kind !== 'track-module' || !Array.isArray(data.lessons)) continue;
  const t = data.track;
  if (!tracks.has(t.id)) tracks.set(t.id, { ...t, modules: [] });
  tracks.get(t.id).modules.push({ ...data.module, lessons: data.lessons });
}
if (unreadable.length) {
  console.warn(
    [
      `[prerender] ${unreadable.length} content file(s) could not be parsed — their lessons get NO static page and NO sitemap entry:`,
      ...unreadable.map((u) => `  - ${u}`),
    ].join('\n')
  );
}
for (const t of tracks.values()) t.modules.sort((a, b) => a.order - b.order || byCodePoint(a.id, b.id));
const sortedTracks = [...tracks.values()].sort((a, b) => trackRank(a.id) - trackRank(b.id) || byCodePoint(a.id, b.id));

// ── text helpers ─────────────────────────────────────────────────────────────
const escHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function stripMarkdown(md) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\{\{widget:[^}]+\}\}/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`|~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sectionBodies(md) {
  const out = [];
  let cur = null;
  let fence = false;
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (!fence && /^##\s+/.test(line)) {
      cur = { title: stripMarkdown(line.replace(/^##\s+/, '')), body: [] };
      out.push(cur);
      continue;
    }
    if (cur && !fence) cur.body.push(line);
  }
  return out;
}
const sectionTitles = (md) => sectionBodies(md).map((s) => s.title).filter(Boolean);

function listItems(body) {
  const items = [];
  for (const l of body) {
    const m = /^\s*(?:[-*]|\d+[.)])\s+(.*)/.exec(l);
    if (m) {
      const t = stripMarkdown(m[1]);
      if (t) items.push(t);
    }
  }
  return items;
}
function takeaways(md) {
  for (const s of sectionBodies(md)) {
    if (/key takeaways|takeaways|summary/i.test(s.title)) {
      const items = listItems(s.body);
      if (items.length) return items.slice(0, 8);
    }
  }
  return [];
}
function questions(md) {
  for (const s of sectionBodies(md)) {
    if (/check yourself|check your understanding|quiz|questions/i.test(s.title)) {
      const items = listItems(s.body).filter((t) => t.includes('?'));
      if (items.length) return items.slice(0, 6);
    }
  }
  return [];
}
function introProse(md, maxChars = 700) {
  const paras = [];
  let fence = false;
  let buf = [];
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('{{widget:') || t.startsWith('<!--') || t.startsWith('|') || /^\s*[-*]\s/.test(t) || /^\s*\d+\.\s/.test(t)) {
      if (buf.length) {
        paras.push(buf.join(' '));
        buf = [];
      }
      continue;
    }
    buf.push(t);
  }
  if (buf.length) paras.push(buf.join(' '));
  const out = [];
  let total = 0;
  for (const p of paras) {
    const text = stripMarkdown(p);
    if (text.length < 40) continue;
    if (total + text.length > maxChars && out.length) break;
    out.push(text);
    total += text.length;
    if (out.length >= 2) break;
  }
  return out;
}
function firstParagraph(md) {
  return introProse(md, 400)[0] ?? '';
}
function describe(desc, md) {
  const base = (desc && desc.trim()) || firstParagraph(md) || '';
  if (base.length <= 160) return base;
  const cut = base.slice(0, 160);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
}
const jsonLdScript = (obj) =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// ── shell transformation ─────────────────────────────────────────────────────
function replaceOnce(html, re, replacement, label) {
  // Two callers pass a literal STRING ('</head>', the root div), not a regex.
  // A string has no .test, so the old guard threw `re.test is not a function`.
  // Match strings by indexOf (literal, first occurrence); keep the .test guard
  // for regexes. Both replace only the first occurrence.
  if (typeof re === 'string') {
    const i = html.indexOf(re);
    if (i === -1) {
      throw new Error(`[prerender] shell has no ${label} — index.html changed shape; update the pattern.`);
    }
    return html.slice(0, i) + replacement + html.slice(i + re.length);
  }
  if (!re.test(html)) {
    throw new Error(`[prerender] shell has no ${label} — index.html changed shape; update the regex.`);
  }
  // Function replacer so a literal '$&' / '$1' / '$$' in the replacement (lesson
  // prose and JSON-LD can contain '$') is NOT treated as a substitution pattern.
  return html.replace(re, () => replacement);
}
function renderPage({ path, title, description, type, jsonLd, rootHtml }) {
  const url = `${SITE}${path}`;
  let html = shell;
  html = replaceOnce(html, /<title>[\s\S]*?<\/title>/, `<title>${escHtml(title)}</title>`, 'title');
  html = replaceOnce(html, /<meta\s+name="description"[\s\S]*?\/?>/, `<meta name="description" content="${escHtml(description)}" />`, 'meta description');
  html = replaceOnce(html, /<meta\s+property="og:title"[^>]*\/?>/, `<meta property="og:title" content="${escHtml(title)}" />`, 'og:title');
  html = replaceOnce(html, /<meta\s+property="og:description"[\s\S]*?\/?>/, `<meta property="og:description" content="${escHtml(description)}" />`, 'og:description');
  html = replaceOnce(html, /<meta\s+property="og:url"[^>]*\/?>/, `<meta property="og:url" content="${escHtml(url)}" />`, 'og:url');
  html = replaceOnce(html, /<meta\s+property="og:type"[^>]*\/?>/, `<meta property="og:type" content="${type}" />`, 'og:type');
  html = replaceOnce(html, /<link\s+rel="canonical"[^>]*\/?>/, `<link rel="canonical" href="${escHtml(url)}" />`, 'canonical link');
  html = replaceOnce(html, '</head>', `    ${jsonLdScript(jsonLd)}\n  </head>`, '</head>');
  // The home shell mirrors the app home's larger hero typography (text-3xl md:text-5xl)
  // so its h1 is the largest contentful paint at first paint, not after React mounts.
  const shellClass = path === '/' ? 'static-shell static-shell--home' : 'static-shell';
  html = replaceOnce(html, '<div id="root"></div>', `<div id="root"><div class="${shellClass}">${rootHtml}</div></div>`, 'root div');
  return html;
}
function writePage(relPath, html) {
  const file = join(dist, relPath);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, html);
}

// ── static no-JS bodies (React replaces #root children on mount) ─────────────
// A project's grading rubric, rendered statically so it is citable without JS.
// Mirrors engine/rubric.ts: correctness computes from a recorded gate count, the
// rest are self-attested. Absent on concept lessons (no rubric key).
function rubricBlock(lesson) {
  const r = lesson.rubric;
  if (!r || !Array.isArray(r.criteria) || r.criteria.length === 0) return '';
  const items = r.criteria
    .map((c) => {
      const ev =
        c.evidence && c.evidence.kind === 'gates'
          ? `record how many of ${c.evidence.total} acceptance gates pass; score = round(${c.weight} × passed / ${c.evidence.total})`
          : 'self-attested deliverable';
      return `<li><strong>${escHtml(c.title)}</strong> — ${c.weight} points (${ev}).${c.detail ? ' ' + escHtml(c.detail) : ''}</li>`;
    })
    .join('');
  const total = r.criteria.reduce((s, c) => s + (c.weight || 0), 0);
  return `<h2>Grading rubric (${total} points)</h2><ul>${items}</ul><p>Pass at ${r.passScore}%. Bands: ≥90 distinction · 75–89 solid · 60–74 pass with gaps · &lt;60 redo. Correctness computes from the gate count you record; the other categories are self-attested against evidence you keep — this site cannot run your repository.</p>`;
}
function lessonBody(track, mod, lesson) {
  const md = lesson.content?.markdown ?? '';
  const sections = sectionTitles(md);
  const intro = introProse(md);
  const takes = takeaways(md);
  const qs = questions(md);
  const minutes = lesson.metadata?.estimatedMinutes ?? 0;
  const difficulty = lesson.metadata?.difficulty ?? 'beginner';
  return [
    `<nav aria-label="Breadcrumb"><a href="/">Home</a> · <a href="/track/${escHtml(track.id)}">${escHtml(track.title)}</a> · ${escHtml(mod.title)}</nav>`,
    `<h1>${escHtml(lesson.title)}</h1>`,
    `<p><em>${escHtml(difficulty)} · about ${minutes} minutes · part of ${escHtml(track.title)}</em></p>`,
    ...intro.map((p) => `<p>${escHtml(p)}</p>`),
    sections.length ? `<h2>What this lesson covers</h2><ol>${sections.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ol>` : '',
    takes.length ? `<h2>Key takeaways</h2><ul>${takes.map((t) => `<li>${escHtml(t)}</li>`).join('')}</ul>` : '',
    qs.length ? `<h2>Check yourself</h2><ol>${qs.map((q) => `<li>${escHtml(q)}</li>`).join('')}</ol>` : '',
    rubricBlock(lesson),
    `<p>This is an interactive lesson with live exercises. <a href="/lesson/${escHtml(lesson.id)}">Open it</a> with JavaScript enabled to use the sandboxes, code drills and diagrams. Every lesson is open — prerequisites are recommendations, not locks.</p>`,
    `<noscript><p>JavaScript is required for the interactive version of this lesson.</p></noscript>`,
  ].join('');
}

// Phase labels: reuse the app's per-track PHASE_LABELS (src/curriculum/trackMap.ts)
// so the static track pages and the Journey view agree. Extracted algorithmically
// (no duplicated label table to drift). Unknown tracks/bands fall back to "Phase N".
const tmSrc = readFileSync(join(root, 'src', 'curriculum', 'trackMap.ts'), 'utf8');
const phaseBlock = /const PHASE_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(tmSrc);
const PHASE_LABELS = {};
if (phaseBlock) {
  const trackRe = /(?:'([^']+)'|([A-Za-z][A-Za-z-]*))\s*:\s*\{([^}]*)\}/g;
  let tm;
  while ((tm = trackRe.exec(phaseBlock[1]))) {
    const key = tm[1] || tm[2];
    const labels = {};
    const pairRe = /(\d+)\s*:\s*'([^']*)'/g;
    let pm;
    while ((pm = pairRe.exec(tm[3]))) labels[Number(pm[1])] = pm[2];
    PHASE_LABELS[key] = labels;
  }
}
const phaseBand = (id) => {
  const m = /(\d+)/.exec(id);
  return m ? Math.floor(parseInt(m[1], 10) / 10) : 0;
};
function trackBody(track) {
  const lessons = track.modules.reduce((s, m) => s + m.lessons.length, 0);
  const minutes = track.modules.reduce((s, m) => s + m.lessons.reduce((x, l) => x + (l.metadata?.estimatedMinutes ?? 0), 0), 0);
  const byBand = new Map();
  for (const m of track.modules) {
    const b = phaseBand(m.id);
    if (!byBand.has(b)) byBand.set(b, []);
    byBand.get(b).push(m);
  }
  const phases = [...byBand.entries()].sort((a, b) => a[0] - b[0]);
  const items = phases
    .map(([band, mods], i) => {
      const label = (PHASE_LABELS[track.id] || {})[band];
      const heading = label ? `Phase ${i + 1}: ${label}` : `Phase ${i + 1}`;
      const modHtml = mods
        .map((m) => {
          const links = m.lessons.map((l) => `<li><a href="/lesson/${escHtml(l.id)}">${escHtml(l.title)}</a></li>`).join('');
          return `<section><h3>${escHtml(m.title)}</h3><p>${escHtml(m.description ?? '')}</p><ol>${links}</ol></section>`;
        })
        .join('');
      return `<section><h2>${escHtml(heading)}</h2>${modHtml}</section>`;
    })
    .join('');
  return [
    `<nav aria-label="Breadcrumb"><a href="/">Home</a></nav>`,
    `<h1>${escHtml(track.title)}</h1>`,
    `<p>${escHtml(track.description)}</p>`,
    `<p>${track.modules.length} modules · ${lessons} lessons · about ${Math.round(minutes / 60)} hours. Every lesson is open — prerequisites are recommendations, not locks, and no lesson needs an AI provider.</p>`,
    items,
  ].join('');
}

// ── generate ─────────────────────────────────────────────────────────────────
const today = new Date().toISOString().slice(0, 10);
const sitemapUrls = [
  { loc: `${SITE}/`, priority: '1.0', changefreq: 'weekly' },
  { loc: `${SITE}/generate`, priority: '0.8', changefreq: 'monthly' },
  { loc: `${SITE}/my-courses`, priority: '0.5', changefreq: 'monthly' },
  { loc: `${SITE}/study`, priority: '0.6', changefreq: 'monthly' },
  { loc: `${SITE}/review`, priority: '0.5', changefreq: 'monthly' },
];
const llmsLines = [
  `# ${SITE_NAME}`,
  '',
  '> Free, offline-friendly interactive engineering courses. Live sandboxes, broken-code drills, trade-off simulations and diagrams. Every lesson is open; prerequisites are recommendations, not locks, and no lesson requires an AI provider.',
  '',
  `Site: ${SITE}`,
  '',
  '## Tracks',
  '',
];
let lessonPages = 0;
let trackPages = 0;

for (const track of sortedTracks) {
  const trackPath = `/track/${track.id}`;
  const allLessons = track.modules.flatMap((m) => m.lessons);
  const totalMinutes = allLessons.reduce((s, l) => s + (l.metadata?.estimatedMinutes ?? 0), 0);
  const tags = [...new Set(allLessons.flatMap((l) => l.metadata?.tags ?? []))].slice(0, 12);
  writePage(
    `track/${track.id}.html`,
    renderPage({
      path: trackPath,
      title: `${track.title} · ${SITE_NAME}`,
      description: describe(track.description, ''),
      type: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Course',
        name: track.title,
        description: track.description,
        url: `${SITE}${trackPath}`,
        inLanguage: 'en',
        isAccessibleForFree: true,
        timeRequired: `PT${Math.round(totalMinutes / 60)}H`,
        educationalLevel: 'beginner to advanced',
        teaches: tags,
        provider: { '@type': 'Organization', name: SITE_NAME, url: SITE },
        hasPart: allLessons.map((l) => ({
          '@type': 'LearningResource',
          name: l.title,
          url: `${SITE}/lesson/${l.id}`,
          learningResourceType: 'lesson',
          timeRequired: `PT${l.metadata?.estimatedMinutes ?? 0}M`,
        })),
      },
      rootHtml: trackBody(track),
    })
  );
  trackPages++;
  sitemapUrls.push({ loc: `${SITE}${trackPath}`, priority: '0.9', changefreq: 'weekly' });
  llmsLines.push(`- [${track.title}](${SITE}${trackPath}): ${track.description} (${allLessons.length} lessons)`);

  for (const mod of track.modules) {
    for (const lesson of mod.lessons) {
      const path = `/lesson/${lesson.id}`;
      const md = lesson.content?.markdown ?? '';
      const description = describe(lesson.description, md);
      const qs = questions(md);
      const jsonLd = [
        {
          // A single lesson is a LearningResource, not a Course. Marking every
          // lesson as Course misuses the type Google's Course rich results expect
          // and can be flagged as structured-data spam. The Course is the track;
          // the lesson isPartOf it.
          '@context': 'https://schema.org',
          '@type': 'LearningResource',
          name: lesson.title,
          description: lesson.description ?? description,
          url: `${SITE}${path}`,
          learningResourceType: 'lesson',
          inLanguage: 'en',
          isAccessibleForFree: true,
          educationalLevel: lesson.metadata?.difficulty ?? 'beginner',
          timeRequired: `PT${lesson.metadata?.estimatedMinutes ?? 0}M`,
          teaches: lesson.metadata?.tags ?? [],
          provider: { '@type': 'Organization', name: SITE_NAME, url: SITE },
          isPartOf: { '@type': 'Course', name: track.title, url: `${SITE}/track/${track.id}` },
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: track.title, item: `${SITE}/track/${track.id}` },
            { '@type': 'ListItem', position: 3, name: mod.title },
            { '@type': 'ListItem', position: 4, name: lesson.title, item: `${SITE}${path}` },
          ],
        },
      ];
      // No FAQPage here on purpose. The "Check yourself" items are questions
      // WITHOUT authored answers (the answer is the live exercise), so a FAQPage
      // would need a placeholder acceptedAnswer — and Google's FAQ guidelines
      // require the answer to actually answer the question. Placeholder answers
      // are structured-data spam. The questions still ship as visible prose in
      // lessonBody for citation; we just do not claim them as FAQ rich results.
      void qs;
      writePage(
        `lesson/${lesson.id}.html`,
        renderPage({ path, title: `${lesson.title} · ${SITE_NAME}`, description, type: 'article', jsonLd, rootHtml: lessonBody(track, mod, lesson) })
      );
      lessonPages++;
      sitemapUrls.push({ loc: `${SITE}${path}`, priority: '0.8', changefreq: 'monthly' });
      llmsLines.push(`  - [${lesson.title}](${SITE}${path}): ${describe(lesson.description, md)}`);
    }
  }
}

// ── home + tool routes ──────────────────────────────────────────────────────
// The shell's #root is empty, so a no-JS crawler (and every answer engine) saw
// nothing on the homepage — the most-visited URL. Give it real content + an
// ItemList of the courses, and give the three tool routes static bodies so the
// sitemap URLs are not shell-only.
function homeBody() {
  const cards = sortedTracks
    .map((t) => {
      const lessons = t.modules.reduce((s, m) => s + m.lessons.length, 0);
      const minutes = t.modules.reduce((s, m) => s + m.lessons.reduce((x, l) => x + (l.metadata?.estimatedMinutes ?? 0), 0), 0);
      return `<section><h2><a href="/track/${escHtml(t.id)}">${escHtml(t.title)}</a></h2><p>${escHtml(t.description)}</p><p>${t.modules.length} modules · ${lessons} lessons · about ${Math.round(minutes / 60)} hours. <a href="/track/${escHtml(t.id)}/map">Open the roadmap</a>.</p></section>`;
    })
    .join('');
  return [
    `<h1>Learn engineering by doing, not by watching.</h1>`,
    `<p class="lead">Interactive lessons with live sandboxes, broken-code drills, trade-off simulations and diagrams. Every lesson is open and works without an AI key — connect your own model only if you want a tutor.</p>`,
    cards,
    `<h2>Tools</h2><ul><li><a href="/generate">Generate your own course from an article</a></li><li><a href="/study">Study with Prof. Stack</a></li><li><a href="/my-courses">My saved courses</a></li><li><a href="/glossary">Glossary of core engineering terms</a></li></ul>`,
  ].join('');
}
function toolBody(title, desc) {
  return [
    `<nav aria-label="Breadcrumb"><a href="/">Home</a></nav>`,
    `<h1>${escHtml(title)}</h1>`,
    `<p>${escHtml(desc)}</p>`,
    `<p>This tool runs in your browser with JavaScript enabled. <a href="/">Back to all tracks</a>.</p>`,
  ].join('');
}
writePage(
  'index.html',
  renderPage({
    path: '/',
    title: `${SITE_NAME} — learn engineering by doing`,
    description:
      'Free, offline-friendly interactive engineering courses with live sandboxes, broken-code drills, trade-off simulations and diagrams. Every lesson is open.',
    type: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: sortedTracks.map((t, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Course',
          name: t.title,
          url: `${SITE}/track/${t.id}`,
          description: t.description,
          isAccessibleForFree: true,
          provider: { '@type': 'Organization', name: SITE_NAME, url: SITE },
        },
      })),
    },
    rootHtml: homeBody(),
  })
);
const TOOLS = [
  ['generate', 'Generate Your Own Course', 'Turn any article, blog post or documentation into an interactive course with AI tutoring, sandboxes and instant feedback. Bring your own model.'],
  ['study', 'Study with Prof. Stack', 'Chunked tutoring on any narrow topic: you predict first, get corrected, and your weak spots come back two sessions later.'],
  ['review', 'Review', 'Spaced-repetition review of the lessons you have completed, on an expanding schedule so they stick. Works offline.'],
  ['my-courses', 'My Courses', 'Your generated and saved courses, stored locally in this browser.'],
];
for (const [slug, title, desc] of TOOLS) {
  writePage(
    `${slug}.html`,
    renderPage({
      path: `/${slug}`,
      title: `${title} · ${SITE_NAME}`,
      description: desc,
      type: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: title,
        description: desc,
        url: `${SITE}/${slug}`,
        inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE },
      },
      rootHtml: toolBody(title, desc),
    })
  );
}

// ── glossary: real definitions, not a tool stub — citable without JS ──
const lessonTitleById = new Map();
for (const t of sortedTracks) for (const m of t.modules) for (const l of m.lessons) lessonTitleById.set(l.id, l.title);
const glossaryBySlug = new Map(glossaryTerms.map((t) => [t.slug, t.term]));
function glossaryBody() {
  const sections = glossaryTerms
    .map((t) => {
      const links = t.lessonIds
        .map((id) => `<a href="/lesson/${escHtml(id)}">${escHtml(lessonTitleById.get(id) ?? id)}</a>`)
        .join(', ');
      const see = (t.seeAlso ?? [])
        .map((s) => `<a href="#${escHtml(s)}">${escHtml(glossaryBySlug.get(s) ?? s)}</a>`)
        .join(', ');
      return `<section id="${escHtml(t.slug)}"><h3>${escHtml(t.term)}</h3><p>${escHtml(t.definition)}</p><p>Learn in: ${links}.${see ? ` See also: ${see}.` : ''}</p></section>`;
    })
    .join('');
  return [
    `<nav aria-label="Breadcrumb"><a href="/">Home</a></nav>`,
    `<h1>Glossary</h1>`,
    `<p>${glossaryTerms.length} core engineering terms in plain language, each linked to the interactive lessons that teach it.</p>`,
    sections,
  ].join('');
}
writePage(
  'glossary.html',
  renderPage({
    path: '/glossary',
    title: `Glossary · ${SITE_NAME}`,
    description:
      'Plain-language definitions of the core engineering terms used across the curriculum — each linked to the interactive lessons that teach it.',
    type: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'DefinedTermSet',
      name: `${SITE_NAME} Engineering Glossary`,
      url: `${SITE}/glossary`,
      hasDefinedTerm: glossaryTerms.map((t) => ({
        '@type': 'DefinedTerm',
        name: t.term,
        description: t.definition,
        url: `${SITE}/glossary#${t.slug}`,
      })),
    },
    rootHtml: glossaryBody(),
  })
);
sitemapUrls.push({ loc: `${SITE}/glossary`, priority: '0.6', changefreq: 'weekly' });

const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<!-- Generated by scripts/prerender.mjs at build time; overrides public/sitemap.xml. -->\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  sitemapUrls.map((u) => `  <url><loc>${u.loc}</loc><lastmod>${today}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`).join('\n') +
  `\n</urlset>\n`;
writeFileSync(join(dist, 'sitemap.xml'), sitemap);

llmsLines.push('', '## Notes', '', '- Content is interactive; the static HTML carries the lesson outline, key takeaways and check-yourself questions for citation.', '- Full interactive exercises require JavaScript.', '- A glossary of core engineering terms, each linked to the lessons that teach it, is at /glossary.', '- A machine-readable catalog of every lesson is at /catalog.json; AI agents discover resources via /.well-known/ard.json (ARD).', '');
writeFileSync(join(dist, 'llms.txt'), llmsLines.join('\n'));

// ── machine-readable catalog (the artifact the ARD manifest points agents at) ──
const catalog = {
  site: SITE,
  name: SITE_NAME,
  generatedAt: today,
  tracks: sortedTracks.map((t) => {
    const lessons = t.modules.flatMap((m) => m.lessons);
    return {
      id: t.id, title: t.title, description: t.description,
      url: `${SITE}/track/${t.id}`,
      lessonCount: lessons.length,
      modules: t.modules.map((m) => ({
        id: m.id, title: m.title, order: m.order,
        lessons: m.lessons.map((l) => ({
          id: l.id, title: l.title,
          description: l.description ?? '',
          difficulty: l.metadata?.difficulty ?? 'beginner',
          estimatedMinutes: l.metadata?.estimatedMinutes ?? 0,
          url: `${SITE}/lesson/${l.id}`,
        })),
      })),
    };
  }),
};
writeFileSync(join(dist, 'catalog.json'), JSON.stringify(catalog, null, 2));

// ── validate the ARD manifest (public/.well-known/ard.json copied into dist) ──
// The Lighthouse agentic-browsing audit fetches /.well-known/ard.json; before this
// existed the SPA fallback served HTML and the audit failed with 'Unexpected token <'.
// Fail the build if the manifest is malformed or points at a local artifact that is
// missing, so a broken manifest never ships.
const ardPath = join(dist, '.well-known', 'ard.json');
if (existsSync(ardPath)) {
  let ard;
  try { ard = JSON.parse(readFileSync(ardPath, 'utf8')); }
  catch (e) { console.error('[prerender] ARD manifest is not valid JSON: ' + e.message); process.exit(1); }
  const problems = [];
  if (!Array.isArray(ard.entries)) problems.push('missing entries array');
  else ard.entries.forEach((en, i) => {
    const tag = en.displayName || en.identifier || ('Entry #' + (i + 1));
    for (const f of ['identifier', 'displayName', 'type']) if (!en[f]) problems.push(tag + ': missing ' + f);
    if (!/^urn:air:[^:]+:[^:]+:[^:]+$/.test(en.identifier || '')) problems.push(tag + ': identifier must be urn:air:<publisher>:<namespace>:<name>');
    if (('url' in en) === ('data' in en)) problems.push(tag + ': needs exactly one of url/data');
    const rq = en.representativeQueries;
    if (rq && (!Array.isArray(rq) || rq.some((x) => typeof x !== 'string'))) problems.push(tag + ': representativeQueries must be a string array');
    if (typeof en.url === 'string' && en.url.startsWith(SITE + '/')) {
      const rel = en.url.slice(SITE.length + 1);
      const local = join(dist, rel);
      if (!existsSync(local) && !existsSync(local + '.html')) problems.push(tag + ': advertised artifact missing in dist: ' + rel);
    }
  });
  if (problems.length) { console.error('[prerender] ARD manifest problems: ' + problems.join('; ')); process.exit(1); }
  console.log('[prerender] ARD manifest OK (' + ard.entries.length + ' entries); catalog.json written (' + catalog.tracks.reduce((s, t) => s + t.lessonCount, 0) + ' lessons).');
} else {
  console.warn('[prerender] no public/.well-known/ard.json found - the Lighthouse ARD audit will be not-applicable.');
}

console.log(`[prerender] home + ${TOOLS.length} tool page(s) + 1 glossary page (${glossaryTerms.length} terms) + ${trackPages} track page(s) + ${lessonPages} lesson page(s); sitemap ${sitemapUrls.length} URLs; llms.txt written.`);
if (lessonPages === 0) {
  console.error('[prerender] no lessons found — content missing or bundles malformed.');
  process.exit(1);
}
console.log(`[prerender] source: ${relative(root, contentDir)} (${sortedTracks.map((t) => t.id).join(', ')})`);