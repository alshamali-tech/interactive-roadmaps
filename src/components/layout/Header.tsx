import { Link, NavLink } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  GraduationCap,
  Menu,
  Settings,
  Sun,
  Moon,
  Monitor,
  Search,
} from 'lucide-react';
import { useSidebarStore } from './sidebarStore';
import { NAV_ITEMS } from './navItems';
import { SettingsModal } from '@/components/core/SettingsModal';
import { useSettingsGate } from '@/components/core/settingsGate';
import { openSearch } from '@/components/core/searchGate';
import { useSettingsStore } from '@/engine/settings';
import { useTheme } from './themeStore';
import { cn } from '@/lib/utils';

function navClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors',
    isActive
      ? 'bg-primary/10 text-primary'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
  );
}

export function Header() {
  const toggle = useSidebarStore((s) => s.toggle);
  const settingsOpen = useSettingsGate((s) => s.open);
  const setSettingsOpen = useSettingsGate((s) => s.setOpen);
  const connected = useSettingsStore((s) => s.isAIConnected);
  const { theme, setTheme, isDark } = useTheme();

  const cycleTheme = () => {
    if (theme === 'system') setTheme('light');
    else if (theme === 'light') setTheme('dark');
    else setTheme('system');
  };

  const ThemeIcon = theme === 'system' ? Monitor : isDark ? Moon : Sun;

  const themeLabel =
    theme === 'system' ? 'System theme' : isDark ? 'Dark mode' : 'Light mode';

  return (
    <header className="h-14 border-b border-border bg-card/80 backdrop-blur-sm flex items-center px-4 gap-3 sticky top-0 z-40">
      <Button
        variant="ghost"
        size="icon-sm"
        className="md:hidden"
        onClick={toggle}
        aria-label="Open navigation"
      >
        <Menu className="size-5" />
      </Button>
      <Link to="/" className="flex items-center gap-2 shrink-0" aria-label="Interactive Roadmaps home">
        <GraduationCap className="size-6 text-primary" />
        <span className="text-lg font-semibold text-foreground hidden sm:block">
          Interactive Roadmaps
        </span>
      </Link>

      {/* Desktop section nav. On mobile the same list lives in the drawer. */}
      <nav aria-label="Sections" className="hidden md:flex items-center gap-1 ml-4">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={navClass} aria-label={label} title={label}>
            <Icon className="size-4" />
            {/* Labels appear at lg+; at md the six sections stay icon-only so the
                header never overflows. aria-label/title keep the name at every size. */}
            <span className="hidden lg:inline">{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="flex-1" />

      <button
        onClick={openSearch}
        aria-label="Search lessons (Ctrl+K)"
        title="Search lessons (Ctrl+K)"
        className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
      >
        <Search className="size-4" />
        <span className="hidden lg:inline">Search</span>
        <kbd className="hidden lg:inline-block rounded border border-border px-1 text-[0.6rem]">Ctrl+K</kbd>
      </button>

      {!connected && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setSettingsOpen(true)}
          className="hidden sm:inline-flex"
        >
          Connect AI
        </Button>
      )}

      <button
        onClick={cycleTheme}
        aria-label={`Change theme (currently ${themeLabel})`}
        title={`Theme: ${themeLabel} (click to change)`}
        className="p-2 rounded-md hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
      >
        <ThemeIcon className="size-5" />
      </button>

      <div className="relative" title="AI Provider Settings">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open AI settings"
        >
          <Settings className="size-5" />
        </Button>
        {connected && (
          <span
            className="absolute top-1 right-1 size-2 rounded-full bg-green-500 ring-2 ring-card"
            aria-hidden="true"
          />
        )}
      </div>
      {/* Singleton dialog: any component can raise it via openSettings(), and
          SettingsModal renders nothing while closed. */}
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </header>
  );
}
