/**
 * Global open/close state for the settings dialog.
 *
 * `Header` used to own it with useState, which meant every other place that needs
 * to say "connect a model first" — the study page, the tutor panel, the generator —
 * had either to duplicate the modal or drop the learner at a dead end. Keeping the
 * flag here lets any component hand the user straight to the fix.
 */
import { create } from 'zustand';

interface SettingsGateState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useSettingsGate = create<SettingsGateState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

/** Imperative opener for non-React callers and click handlers. */
export function openSettings(): void {
  useSettingsGate.getState().setOpen(true);
}
