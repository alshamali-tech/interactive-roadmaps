/**
 * Cross-lesson search palette (Ctrl+K / Cmd+K, or the header search button).
 *
 * Searches the synchronous metadata catalog (searchIndex.ts) — instant, offline,
 * no content fetch. Arrow keys move the selection, Enter opens the lesson, Escape
 * closes. Mounted once in Layout; renders nothing while closed.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Search, CornerDownLeft, BookOpen } from 'lucide-react';
import { useSearchGate } from './searchGate';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { buildSearchIndex, searchLessons, type SearchHit } from '@/engine/searchIndex';
import { cn } from '@/lib/utils';

export function SearchDialog() {
  const open = useSearchGate((s) => s.open);
  const setOpen = useSearchGate((s) => s.setOpen);
  const navigate = useNavigate();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, open);

  const index = useMemo(() => buildSearchIndex(), []);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  // Reset on open (render-phase adjustment, same pattern as SettingsModal).
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setQuery('');
    setActive(0);
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const hits = useMemo(() => searchLessons(query, index, 12), [query, index]);

  // Global Ctrl+K / Cmd+K to open (the tutor uses Ctrl+J, so no conflict).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useSearchGate.getState().open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const go = (hit: SearchHit) => {
    setOpen(false);
    navigate(`/lesson/${hit.id}`);
  };

  const onInputKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, hits.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && hits[active]) {
      e.preventDefault();
      go(hits[active]);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search lessons"
        className="relative w-full max-w-xl rounded-xl border border-border bg-card shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
          <input
            data-autofocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKey}
            placeholder={`Search ${index.length} lessons…`}
            aria-label="Search lessons"
            role="combobox"
            aria-expanded={hits.length > 0}
            aria-controls="search-results"
            aria-activedescendant={hits[active] ? `search-hit-${hits[active].id}` : undefined}
            className="w-full bg-transparent py-3.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="hidden sm:inline-block rounded border border-border px-1.5 py-0.5 text-[0.6rem] text-muted-foreground">
            Esc
          </kbd>
        </div>

        <ul id="search-results" role="listbox" aria-label="Search results" className="max-h-[50vh] overflow-y-auto p-2">
          {query.trim() === '' ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">
              Type to search every lesson by title, tag or description.
            </li>
          ) : hits.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">
              No lessons match “{query}”.
            </li>
          ) : (
            hits.map((hit, i) => (
              <li key={hit.id} id={`search-hit-${hit.id}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onClick={() => go(hit)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
                    i === active ? 'bg-primary/10' : 'hover:bg-muted/60'
                  )}
                >
                  <BookOpen className="size-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{hit.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {hit.trackTitle} · {hit.moduleTitle} · {hit.difficulty} · {hit.minutes} min
                    </span>
                  </span>
                  {i === active && <CornerDownLeft className="size-3.5 shrink-0 mt-1 text-muted-foreground" aria-hidden="true" />}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>,
    document.body
  );
}
