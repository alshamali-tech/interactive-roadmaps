/**
 * Settings Store — Zustand + localStorage persistence
 *
 * Manages AI provider configuration (OpenAI, Groq, Ollama, in-browser WebLLM).
 *
 * The API key lives in localStorage in plain text. That is a deliberate trade-off
 * for a zero-backend app, not "secure storage": anything executing on this origin
 * can read it, and the Sandbox widget runs learner-authored JavaScript here via
 * `new Function`. The settings UI says so and recommends a spending-limited key or
 * a local model. Do not describe this as encrypted or secure.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ModelTierSelection } from './modelCapability';
import { isWebLLMSupported, WEBLLM_MODELS } from './webllm';

export type AIProvider = 'none' | 'openai' | 'groq' | 'ollama' | 'webllm';

/**
 * Generation mode controls how the AI produces lesson content.
 *
 * - 'focused'  → Two-pass approach: AI writes natural markdown with widget markers,
 *                then code parses it into JSON. Better content quality, works with
 *                any model (weak or strong).
 * - 'structured' → Single-pass JSON: AI outputs valid JSON directly. Faster but
 *                  requires strong models that can reliably produce nested JSON.
 */
export type GenerationMode = 'focused' | 'structured';

export interface AISettings {
  provider: AIProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
  generationMode: GenerationMode;
  /**
   * S6 manual override for the capability tier that drives stage count, widget
   * availability and retries. 'auto' (or absent) uses name-based detection.
   * Optional so settings payloads persisted before this field still hydrate.
   */
  modelTierOverride?: ModelTierSelection;
  /**
   * S9 feature flag: generate lessons through the staged pipeline (S1) instead of
   * one large prompt. Optional so settings persisted before it still hydrate;
   * absent means off, which preserves the original single-call behaviour.
   */
  useStagedGeneration?: boolean;
  /**
   * P5: model id for the in-browser (WebGPU) provider. Used only when
   * provider === 'webllm'; valid ids live in src/engine/webllm.ts.
   */
  webllmModel?: string;
}

interface SettingsState {
  aiSettings: AISettings;
  updateSettings: (settings: Partial<AISettings>) => void;
  isAIConnected: boolean;
}

function computeConnected(settings: AISettings): boolean {
  if (settings.provider === 'none') return false;
  if (settings.provider === 'openai' || settings.provider === 'groq') {
    return settings.apiKey.trim() !== '' && settings.model.trim() !== '';
  }
  if (settings.provider === 'ollama') {
    return settings.baseUrl.trim() !== '' && settings.model.trim() !== '';
  }
  if (settings.provider === 'webllm') {
    // No key or URL needed, but a model must be chosen and the browser must be
    // able to run it — otherwise "connected" would be a lie.
    return (
      !!settings.webllmModel && settings.webllmModel.trim() !== '' && isWebLLMSupported()
    );
  }
  return false;
}

/**
 * Standalone function to check if AI is connected.
 * Can be used outside of React components (e.g., in services).
 */
export function isAIConnected(settings: AISettings): boolean {
  return computeConnected(settings);
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      aiSettings: {
        provider: 'none',
        apiKey: '',
        baseUrl: 'http://localhost:11434/v1',
        model: '',
        generationMode: 'focused',
        modelTierOverride: 'auto',
        useStagedGeneration: false,
        webllmModel: WEBLLM_MODELS[0].id,
      },
      isAIConnected: false,

      updateSettings: (settings: Partial<AISettings>) =>
        set((state) => {
          const newSettings = { ...state.aiSettings, ...settings };
          return {
            aiSettings: newSettings,
            isAIConnected: computeConnected(newSettings),
          };
        }),
    }),
    {
      name: 'interactive-roadmaps-settings',
      onRehydrateStorage: () => (state) => {
        // Recompute isAIConnected on hydration from localStorage
        if (state) {
          state.isAIConnected = computeConnected(state.aiSettings);
        }
      },
    }
  )
);
