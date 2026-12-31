/**
 * Global open/close state for the cross-lesson search palette (Ctrl+K).
 * Mirrors settingsGate so the header button, the keyboard shortcut and any future
 * caller all drive the same singleton dialog.
 */
import { create } from 'zustand';

interface SearchGateState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useSearchGate = create<SearchGateState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

export function openSearch(): void {
  useSearchGate.getState().setOpen(true);
}
