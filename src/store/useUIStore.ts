import { create } from 'zustand';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UIStoreState {
  selectedPlayerId: string | null;
  selectedBoxScoreGameId: string | null;
  toastMessage: string | null;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;

  openPlayerModal: (playerId: string) => void;
  closePlayerModal: () => void;
  openBoxScoreModal: (gameId: string) => void;
  closeBoxScoreModal: () => void;
  showToast: (message: string) => void;
  clearToast: () => void;
  setDeferredInstallPrompt: (ev: BeforeInstallPromptEvent | null) => void;
}

export const useUIStore = create<UIStoreState>((set) => ({
  selectedPlayerId: null,
  selectedBoxScoreGameId: null,
  toastMessage: null,
  deferredInstallPrompt: null,

  openPlayerModal: (playerId) => set({ selectedPlayerId: playerId }),
  closePlayerModal: () => set({ selectedPlayerId: null }),
  openBoxScoreModal: (gameId) => set({ selectedBoxScoreGameId: gameId }),
  closeBoxScoreModal: () => set({ selectedBoxScoreGameId: null }),
  showToast: (message) => {
    set({ toastMessage: message });
    setTimeout(() => {
      set((s) => (s.toastMessage === message ? { toastMessage: null } : s));
    }, 3200);
  },
  clearToast: () => set({ toastMessage: null }),
  setDeferredInstallPrompt: (ev) => set({ deferredInstallPrompt: ev }),
}));
