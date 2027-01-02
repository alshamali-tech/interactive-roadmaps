import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { tracks } from '@/curriculum/graph';
import { GLOSSARY, searchGlossary, type GlossaryTerm } from '@/curriculum/glossary';
import { usePageMeta } from '@/hooks/usePageMeta';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { BookMarked, ChevronRight, Search, ArrowRight, GraduationCap } from 'lucide-react';

/** Lesson titles come from the synchronous metadata spine — no content fetch. */
const LESSON_TITLES = new Map<string, string>(
  tracks.flatMap((t) => t.modules.flatMap((m) => m.lessons.map((l) => [l.id, l.title] as const)))
);

function letterOf(term: GlossaryTerm): string {
  const c = term.term.charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

/**
 * Glossary — the shared vocabulary of every track, cross-linked both ways:
 * each term links to the lessons that teach it, and lesson pages link back here
 * via their "Key terms" chips. Filterable, grouped alphabetically, and deep-linkable
 * (/glossary#slug) so a chip lands on the exact term.
 */
export function Glossary() {
  const location = useLocation();
  const [query, setQuery] = useState('');

  usePageMeta({
    title: 'Glossary · Interactive Roadmaps',
    description:
      'Plain-language definitions of the core engineering terms used across the curriculum — each linked to the interactive lessons that teach it.',
    type: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'DefinedTermSet',
      name: 'Interactive Roadmaps Engineering Glossary',
      description:
        'Definitions of core software engineering terms, each linked to the lesson that teaches it.',
      url: `${window.location.origin}/glossary`,
      hasDefinedTerm: GLOSSARY.map((t) => ({
        '@type': 'DefinedTerm',
        name: t.term,
        description: t.definition,
        url: `${window.location.origin}/glossary#${t.slug}`,
      })),
    },
  });

  const filtered = useMemo(() => searchGlossary(query), [query]);
  const groups = useMemo(() => {
    const byLetter = new Map<string, GlossaryTerm[]>();
    for (const t of filtered) {
      const letter = letterOf(t);
      const list = byLetter.get(letter) ?? [];
      list.push(t);
      byLetter.set(letter, list);
    }
    return [...byLetter.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [filtered]);

  // Deep links (/glossary#slug from a lesson chip) land on the exact term.
  // React Router does not scroll to hashes on client-side navigation, so do it
  // here once the list is rendered. scroll-mt on the sections clears the header.
  useEffect(() => {
    if (!location.hash) return;
    const id = decodeURIComponent(location.hash.slice(1));
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: 'start' });
  }, [location.hash, groups]);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground transition-colors">
          Home
        </Link>
        <ChevronRight className="size-3" />
        <span className="text-foreground font-medium">Glossary</span>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl flex items-center gap-2">
            <BookMarked className="size-6 text-primary" />
            Glossary
          </CardTitle>
          <CardDescription>
            {GLOSSARY.length} core terms in plain language. Every term links to the
            lessons that teach it — and lesson pages link back here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <label className="relative block">
            <span className="sr-only">Filter glossary terms</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter terms… (e.g. cache, kafka, idempotency)"
              className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2.5 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
            {filtered.length} of {GLOSSARY.length} terms
          </p>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No term matches “{query}”. Try a shorter word — or{' '}
            <Link to="/" className="text-primary hover:underline">
              browse the tracks
            </Link>
            .
          </CardContent>
        </Card>
      ) : (
        groups.map(([letter, terms]) => (
          <section key={letter} aria-label={`Terms starting with ${letter}`}>
            <h2 className="text-sm font-bold text-muted-foreground uppercase tracking-wider mb-2">
              {letter}
            </h2>
            <div className="space-y-3">
              {terms.map((t) => (
                <section
                  key={t.slug}
                  id={t.slug}
                  className="scroll-mt-24 rounded-lg border border-border bg-card p-4 space-y-2"
                >
                  <h3 className="font-semibold text-foreground">{t.term}</h3>
                  <p className="text-sm text-foreground leading-relaxed">{t.definition}</p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground mr-1">
                      <GraduationCap className="size-3.5" /> Learn in:
                    </span>
                    {t.lessonIds.map((id) => (
                      <Link
                        key={id}
                        to={`/lesson/${id}`}
                        className="inline-flex items-center gap-1 text-xs bg-primary/10 text-primary rounded-full px-2.5 py-1 hover:bg-primary/20 transition-colors"
                      >
                        {LESSON_TITLES.get(id) ?? id}
                        <ArrowRight className="size-3" />
                      </Link>
                    ))}
                  </div>
                  {t.seeAlso.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted-foreground mr-1">See also:</span>
                      {t.seeAlso.map((slug) => {
                        const target = GLOSSARY.find((x) => x.slug === slug);
                        return (
                          <a
                            key={slug}
                            href={`#${slug}`}
                            className="text-xs bg-muted text-muted-foreground rounded-full px-2.5 py-1 hover:bg-muted/80 hover:text-foreground transition-colors"
                          >
                            {target?.term ?? slug}
                          </a>
                        );
                      })}
                    </div>
                  )}
                </section>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
