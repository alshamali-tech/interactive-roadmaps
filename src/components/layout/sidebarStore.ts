import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SidebarState {
  /** Whether the sidebar is open (mobile overlay) */
  open: boolean;
  /** Whether the desktop sidebar is collapsed (showing rail) */
  desktopCollapsed: boolean;
  /** Module expansion state */
  expandedModules: Record<string, boolean>;
  /**
   * Which track the curriculum list shows. One track at a time — a 122-lesson
   * backend track plus two more planned tracks is not a scrollable list.
   * null = follow the current lesson's track (or the first track).
   */
  activeTrackId: string | null;

  toggle: () => void;
  close: () => void;
  toggleDesktop: () => void;
  toggleModule: (moduleId: string) => void;
  isModuleExpanded: (moduleId: string) => boolean;
  setActiveTrack: (trackId: string | null) => void;
  /** Bulk expand/collapse — used by the Expand all / Collapse all controls. */
  setModulesExpanded: (moduleIds: string[], expanded: boolean) => void;
}

export const useSidebarStore = create<SidebarState>()(
  persist(
    (set, get) => ({
      open: false,
      desktopCollapsed: false,
      expandedModules: {},
      activeTrackId: null,

      toggle: () => set((s) => ({ open: !s.open })),
      close: () => set({ open: false }),
      toggleDesktop: () => set((s) => ({ desktopCollapsed: !s.desktopCollapsed })),

      toggleModule: (moduleId: string) =>
        set((s) => ({
          expandedModules: {
            ...s.expandedModules,
            [moduleId]: !s.expandedModules[moduleId],
          },
        })),

      isModuleExpanded: (moduleId: string) => {
        return !!get().expandedModules[moduleId];
      },

      setActiveTrack: (trackId: string | null) => set({ activeTrackId: trackId }),

      setModulesExpanded: (moduleIds: string[], expanded: boolean) =>
        set((s) => {
          const next = { ...s.expandedModules };
          for (const id of moduleIds) next[id] = expanded;
          return { expandedModules: next };
        }),
    }),
    {
      name: 'interactive-roadmaps-sidebar',
    }
  )
);
