import { BookOpen, BookMarked, FolderOpen, MessageSquareText, Sparkles, Repeat } from 'lucide-react';

/**
 * The app's sections, in one place.
 *
 * The header renders these on desktop and the sidebar renders them on mobile and
 * in its own panel — two lists that drift apart are how a shipped feature quietly
 * stops being reachable, so both read this array.
 */
export const NAV_ITEMS = [
  { to: '/', label: 'Tracks', icon: BookOpen, end: true },
  { to: '/study', label: 'Study', icon: MessageSquareText, end: false },
  { to: '/review', label: 'Review', icon: Repeat, end: false },
  { to: '/glossary', label: 'Glossary', icon: BookMarked, end: false },
  { to: '/generate', label: 'Generate', icon: Sparkles, end: false },
  { to: '/my-courses', label: 'My Courses', icon: FolderOpen, end: false },
] as const;
