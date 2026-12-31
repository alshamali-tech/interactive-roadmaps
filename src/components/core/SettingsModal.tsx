import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Eye,
  EyeOff,
  X,
  CheckCircle,
  AlertCircle,
  Loader2,
  ExternalLink,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProgressStore } from '@/engine/progress';
import { track } from '@/engine/analytics';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { DataBackupPanel } from '@/components/core/DataBackupPanel';
import {
  useSettingsStore,
  type AIProvider,
  type GenerationMode,
} from '@/engine/settings';
import {
  detectModelTierDetailed,
  getModelTierConfig,
  type ModelTierSelection,
} from '@/engine/modelCapability';
import {
  isWebLLMSupported,
  isModelLoaded,
  preloadModel,
  unloadModel,
  fetchLocalModelCatalog,
  WEBLLM_MODELS,
  type LocalModelInfo,
} from '@/engine/webllm';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type Tab = 'cloud' | 'ollama' | 'browser';

/**
 * Starting points, not a validated catalogue — providers retire ids and the docs link
 * beside the field is authoritative. Typing a model name from memory is the most
 * common configuration mistake, and it otherwise surfaces as a 404 mid-generation.
 */
const CLOUD_MODEL_SUGGESTIONS: Record<'openai' | 'groq', string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  groq: ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
};

/**
 * "localhost:11434/v1" is the most common Ollama mistake — it parses as a URL with a
 * `localhost:` scheme, then fails at fetch with an opaque network error. Requiring an
 * http(s) scheme turns that into a sentence the learner can act on.
 */
function isUsableBaseUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

interface Draft {
  provider: AIProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
  generationMode: GenerationMode;
  modelTierOverride: ModelTierSelection;
  /** Optional so settings persisted before this flag still hydrate. */
  useStagedGeneration?: boolean;
  webllmModel?: string;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const aiSettings = useSettingsStore((s) => s.aiSettings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [tab, setTab] = useState<Tab>('cloud');
  const [showApiKey, setShowApiKey] = useState(false);
  const [draft, setDraft] = useState<Draft>({ modelTierOverride: 'auto', ...aiSettings });
  const [errors, setErrors] = useState<string[]>([]);

  const [testStatus, setTestStatus] = useState<
    'idle' | 'testing' | 'success' | 'error'
  >('idle');
  const [testError, setTestError] = useState('');

  // P5: the browser model downloads gigabytes on first use. Doing that silently
  // inside a chat call is indistinguishable from a broken provider, so the download
  // is started here where its progress and failures are visible.
  const [browserStatus, setBrowserStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [browserProgress, setBrowserProgress] = useState('');
  const [browserError, setBrowserError] = useState('');

  // Computed once: WebGPU presence does not change during a session, and the
  // In-Browser tab must not offer a provider that cannot run. Declared BEFORE the
  // catalogue effect below — its dependency array reads this binding during render,
  // so a later `const` would be a temporal-dead-zone crash, not a style nit.
  const webgpuSupported = isWebLLMSupported();

  // Dynamic model catalogue from the installed runtime (quantized builds only).
  // Loaded when the In-Browser tab opens; until then the curated fallback renders.
  const [catalog, setCatalog] = useState<LocalModelInfo[] | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  useEffect(() => {
    if (tab !== 'browser' || !webgpuSupported || catalog) return;
    let active = true;
    fetchLocalModelCatalog()
      .then((models) => {
        if (active) setCatalog(models);
      })
      .catch(() => {
        if (active) setCatalogError(true);
      });
    return () => {
      active = false;
    };
  }, [tab, webgpuSupported, catalog]);

  // Focus stays inside the dialog while it is open; `aria-modal` alone does not
  // stop Tab from walking the page behind the overlay. Inputs opt into being the
  // initial target with `data-autofocus`, which the trap reads.
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, open);

  // S6: live capability preview, recomputed from the draft so the user sees the
  // consequence of a model name before saving.
  const detectedTier = detectModelTierDetailed(draft.provider, draft.model);
  const effectiveTier =
    draft.modelTierOverride === 'auto' ? detectedTier.tier : draft.modelTierOverride;
  const tierConfig = getModelTierConfig(effectiveTier);

  // resetProgress has been in the store all along with no caller: learners could
  // finish lessons but never undo that.
  const resetProgress = useProgressStore((state) => state.resetProgress);
  const completedCount = useProgressStore((state) => state.completedLessons.length);
  const [progressNotice, setProgressNotice] = useState<string | null>(null);

  const handleResetProgress = () => {
    if (completedCount === 0) {
      setProgressNotice('No completed lessons to reset.');
      return;
    }
    const confirmed = window.confirm(
      `Clear the completion mark on ${completedCount} lesson(s)? This cannot be undone.`
    );
    if (!confirmed) return;

    resetProgress();
    track('progress_reset', { lessons: completedCount });
    setProgressNotice('Progress cleared — every lesson is available again.');
  };

  /**
   * Sync the draft from the store when the dialog opens, and again if the store
   * changes while it is open — which happens when DataBackupPanel imports settings
   * inside this same dialog.
   *
   * Done during render rather than in an effect: this is React's "adjust state when a
   * prop changes" pattern, so the correction lands before the browser paints instead
   * of causing a second render pass. The identity check is what keeps it from looping.
   */
  const [syncedFrom, setSyncedFrom] = useState<{ open: boolean; settings: typeof aiSettings } | null>(
    null
  );
  if (open && (syncedFrom === null || !syncedFrom.open || syncedFrom.settings !== aiSettings)) {
    setSyncedFrom({ open, settings: aiSettings });
    setDraft({ modelTierOverride: 'auto', ...aiSettings });
    setErrors([]);
    setTestStatus('idle');
    setTestError('');
    setShowApiKey(false);
    // Land on the tab that matches the saved provider. WebLLM used to fall through to
    // 'cloud', so a browser-model user opened Settings on the wrong tab.
    setTab(
      aiSettings.provider === 'ollama'
        ? 'ollama'
        : aiSettings.provider === 'webllm'
          ? 'browser'
          : 'cloud'
    );
  }
  if (!open && syncedFrom?.open) {
    setSyncedFrom({ open: false, settings: aiSettings });
  }

  // Handle Escape key to close modal
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const updateDraft = useCallback((partial: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
  }, []);

  const handleTabChange = useCallback(
    (newTab: Tab) => {
      setTab(newTab);
      setErrors([]); // Clear errors when switching tabs
      setTestStatus('idle');
      setTestError('');
      // Each tab owns a provider. The old `else` caught 'browser' too and silently
      // set Ollama, so opening In-Browser and saving switched the learner to a
      // provider they never chose.
      if (newTab === 'cloud') {
        if (draft.provider !== 'openai' && draft.provider !== 'groq') {
          updateDraft({ provider: 'openai' });
        }
      } else if (newTab === 'ollama') {
        updateDraft({ provider: 'ollama' });
      } else if (webgpuSupported) {
        updateDraft({ provider: 'webllm' });
      }
    },
    [draft.provider, updateDraft, webgpuSupported]
  );

  const isValid = useCallback((d: Draft): boolean => {
    // "No provider" is saveable only when it is a change — that is how a learner
    // disconnects. On a fresh install there is nothing to save, so Save stays off.
    if (d.provider === 'none') return aiSettings.provider !== 'none';
    if (d.provider === 'openai' || d.provider === 'groq') {
      return d.apiKey.trim() !== '' && d.model.trim() !== '';
    }
    if (d.provider === 'ollama') {
      return isUsableBaseUrl(d.baseUrl) && d.model.trim() !== '';
    }
    if (d.provider === 'webllm') {
      // Needs no key or URL, but it must be able to run here — same rule the store
      // uses for isAIConnected, so Save cannot persist a provider that is a lie.
      return !!d.webllmModel?.trim() && isWebLLMSupported();
    }
    return false;
  }, [aiSettings.provider]);

  const handleSave = () => {
    if (!isValid(draft)) {
      const errs: string[] = [];
      if (
        (draft.provider === 'openai' || draft.provider === 'groq') &&
        draft.apiKey.trim() === ''
      ) {
        errs.push('API Key is required.');
      }
      if (draft.provider === 'ollama' && !isUsableBaseUrl(draft.baseUrl)) {
        errs.push(
          draft.baseUrl.trim() === ''
            ? 'Base URL is required.'
            : 'Base URL must start with http:// or https:// — for example http://localhost:11434/v1'
        );
      }
      if (draft.provider === 'webllm') {
        errs.push(
          isWebLLMSupported()
            ? 'Choose a browser model.'
            : 'This browser has no WebGPU, so an in-browser model cannot run. Use Ollama or a cloud provider.'
        );
      } else if (draft.provider !== 'none' && draft.model.trim() === '') {
        errs.push('Model name is required.');
      }
      setErrors(errs);
      return;
    }
    setErrors([]);
    updateSettings(draft);
    onClose();
  };

  const handleTestConnection = async () => {
    if (!isUsableBaseUrl(draft.baseUrl)) return;
    setTestStatus('testing');
    setTestError('');

    // Without a bound, an unreachable host left the button spinning and disabled
    // indefinitely — the same trap the extractor had.
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10000);

    try {
      // Test the OpenAI-compatible /models endpoint (matches what chat uses)
      const url = draft.baseUrl.replace(/\/+$/, '') + '/models';
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        setTestStatus('success');
        // Reaching Ollama is not the same as having the model you typed. A missing
        // pull is the most common local failure, and it otherwise surfaces as an
        // opaque error halfway through generating a course.
        const wanted = draft.model.trim();
        if (wanted) {
          try {
            const body = (await res.json()) as { data?: Array<{ id?: string }> };
            const ids = (body.data ?? [])
              .map((entry) => entry.id)
              .filter((id): id is string => typeof id === 'string');
            // Ollama accepts `llama3` for `llama3:latest`, so compare tag-less too.
            const known = ids.some(
              (id) => id === wanted || id === `${wanted}:latest` || id.split(':')[0] === wanted
            );
            if (ids.length > 0 && !known) {
              setTestStatus('error');
              setTestError(
                `Ollama is reachable but has no model called "${wanted}". Available: ${ids
                  .slice(0, 6)
                  .join(', ')}${ids.length > 6 ? ', …' : ''}. Pull it with: ollama pull ${wanted}`
              );
            }
          } catch {
            // A reachable server with an unreadable body is still a pass.
          }
        }
      } else {
        setTestStatus('error');
        setTestError(
          'Ollama returned ' + res.status + ': ' + (await res.text())
        );
      }
    } catch {
      setTestStatus('error');
      setTestError(
        timedOut
          ? `Ollama did not answer within 10s at ${draft.baseUrl}. Check that it is running and that the URL is right.`
          : 'Cannot reach Ollama at ' +
            draft.baseUrl +
            '. Make sure Ollama is running and CORS is enabled. ' +
            'Try running in PowerShell: $env:OLLAMA_ORIGINS="*"; ollama serve'
      );
    } finally {
      clearTimeout(timer);
    }
  };

  const handleLoadBrowserModel = async () => {
    const modelId = draft.webllmModel ?? WEBLLM_MODELS[0].id;
    setBrowserStatus('loading');
    setBrowserError('');
    setBrowserProgress('Starting…');
    try {
      await preloadModel(modelId, setBrowserProgress);
      setBrowserStatus('ready');
      setBrowserProgress('');
    } catch (error) {
      setBrowserStatus('error');
      setBrowserProgress('');
      setBrowserError(error instanceof Error ? error.message : 'The browser model could not start.');
    }
  };

  const handleReleaseBrowserModel = async () => {
    await unloadModel().catch(() => undefined);
    setBrowserStatus('idle');
    setBrowserProgress('');
    setBrowserError('');
  };

  if (!open) return null;

  const modalContent = (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[9998] bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      
      {/* Modal Container - Using Portal to avoid stacking context issues */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AI Provider Settings"
        className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          ref={panelRef}
          className="w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-6 py-4 shrink-0">
            <h2 className="text-lg font-semibold text-foreground">
              AI Provider Settings
            </h2>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Close"
            >
              <X className="size-4" />
            </Button>
          </div>

          {/* Tabs - VISIBLE TAB NAVIGATION */}
          <div className="flex border-b border-border px-6 shrink-0" role="tablist">
            <button
              type="button"
              role="tab"
              id="tab-cloud"
              aria-selected={tab === 'cloud'}
              aria-controls="panel-cloud"
              onClick={() => handleTabChange('cloud')}
              className={
                'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ' +
                (tab === 'cloud'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground')
              }
            >
              Cloud Providers
            </button>
            <button
              type="button"
              role="tab"
              id="tab-ollama"
              aria-selected={tab === 'ollama'}
              aria-controls="panel-ollama"
              onClick={() => handleTabChange('ollama')}
              className={
                'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ' +
                (tab === 'ollama'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground')
              }
            >
              Local Ollama
            </button>
            <button
              type="button"
              role="tab"
              id="tab-browser"
              aria-selected={tab === 'browser'}
              aria-controls="panel-browser"
              onClick={() => handleTabChange('browser')}
              className={
                'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ' +
                (tab === 'browser'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground')
              }
            >
              In-Browser
            </button>
          </div>

          {/* Content - Scrollable area */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* What is in effect. Turning AI off stays a staged edit like everything else
                in this dialog — applying it directly would re-seed the draft from the
                store and wipe unsaved key or model edits. It used to be staged silently,
                so the click only enabled the Save button far below and looked dead. */}
            {draft.provider === 'none' && aiSettings.provider !== 'none' ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border
                           border-amber-400/60 bg-amber-500/10 px-3 py-2.5"
              >
                <p className="text-xs text-amber-800 dark:text-amber-200">
                  AI will be <strong>off</strong> once you press Save Settings.
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    updateDraft({ provider: aiSettings.provider });
                    setErrors([]);
                  }}
                >
                  Undo
                </Button>
              </div>
            ) : aiSettings.provider === 'none' ? (
              <div
                role="status"
                className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground"
              >
                AI is off. Chat, the tutor, interviews and course generation stay closed until you
                connect a model below.
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                <p className="text-xs text-muted-foreground">
                  In use:{' '}
                  <span className="font-medium text-foreground capitalize">
                    {aiSettings.provider}
                  </span>
                  {aiSettings.provider === 'webllm'
                    ? ` · ${aiSettings.webllmModel ?? WEBLLM_MODELS[0].id}`
                    : aiSettings.model
                      ? ` · ${aiSettings.model}`
                      : ''}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    updateDraft({ provider: 'none' });
                    setErrors([]);
                  }}
                >
                  Turn off AI
                </Button>
              </div>
            )}
            {/* Cloud Providers Tab */}
            {tab === 'cloud' && (
              <div id="panel-cloud" role="tabpanel" aria-labelledby="tab-cloud" className="space-y-5">
                {/* Provider Radio Group */}
                <fieldset>
                  <legend className="block text-sm font-medium text-foreground mb-2">
                    Provider
                  </legend>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors">
                      <input
                        data-autofocus
                        type="radio"
                        name="provider"
                        value="openai"
                        checked={draft.provider === 'openai'}
                        onChange={() => updateDraft({ provider: 'openai' })}
                        className="accent-primary size-4"
                      />
                      <span>OpenAI</span>
                    </label>
                    <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors">
                      <input
                        type="radio"
                        name="provider"
                        value="groq"
                        checked={draft.provider === 'groq'}
                        onChange={() => updateDraft({ provider: 'groq' })}
                        className="accent-primary size-4"
                      />
                      <span>Groq</span>
                    </label>
                  </div>
                </fieldset>

                {/* API Key */}
                <div>
                  <label
                    htmlFor="apiKey"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    API Key
                  </label>
                  <div className="relative">
                    <input
                      id="apiKey"
                      type={showApiKey ? 'text' : 'password'}
                      value={draft.apiKey}
                      onChange={(e) => updateDraft({ apiKey: e.target.value })}
                      placeholder={
                        draft.provider === 'groq' ? 'gsk_...' : 'sk-...'
                      }
                      className="w-full rounded-md border border-border bg-background px-3 py-2 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-primary/50"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                    >
                      {showApiKey ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    The key is kept in this browser's <span className="font-mono">localStorage</span> and
                    sent only to the provider you choose — there is no server of ours to send it to.
                    It is <strong className="text-foreground">not encrypted</strong>: any script running
                    on this page can read it, including the JavaScript a code widget executes. Use a
                    key with a spending limit, or run Ollama and keep no key at all.
                  </p>
                </div>

                {/* Model */}
                <div>
                  <label
                    htmlFor="cloud-model"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Model
                  </label>
                  <input
                    id="cloud-model"
                    type="text"
                    list="cloud-model-options"
                    value={draft.model}
                    onChange={(e) => updateDraft({ model: e.target.value })}
                    placeholder={
                      draft.provider === 'groq'
                        ? 'llama-3.1-8b-instant'
                        : 'gpt-4o-mini'
                    }
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-primary/50"
                  />
                  <datalist id="cloud-model-options">
                    {(
                      CLOUD_MODEL_SUGGESTIONS[
                        draft.provider === 'groq' ? 'groq' : 'openai'
                      ] ?? []
                    ).map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {draft.provider === 'groq' ? (
                      <a
                        href="https://console.groq.com/docs/models"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline inline-flex items-center gap-1"
                      >
                        View Groq models
                        <ExternalLink className="size-3" />
                      </a>
                    ) : (
                      <a
                        href="https://platform.openai.com/docs/models"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline inline-flex items-center gap-1"
                      >
                        View OpenAI models
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </p>
                </div>
              </div>
            )}

            {/* Local Ollama Tab */}
            {tab === 'ollama' && (
              <div id="panel-ollama" role="tabpanel" aria-labelledby="tab-ollama" className="space-y-5">
                {/* Base URL */}
                <div>
                  <label
                    htmlFor="baseUrl"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Base URL
                  </label>
                  <input
                    data-autofocus
                    id="baseUrl"
                    type="text"
                    value={draft.baseUrl}
                    onChange={(e) => updateDraft({ baseUrl: e.target.value })}
                    placeholder="http://localhost:11434/v1"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-primary/50"
                  />
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Default:{' '}
                    <code className="bg-muted px-1.5 py-0.5 rounded text-xs">
                      http://localhost:11434/v1
                    </code>
                  </p>
                </div>

                {/* Model - OLLAMA MODEL INPUT */}
                <div>
                  <label
                    htmlFor="ollama-model"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Model
                  </label>
                  <input
                    id="ollama-model"
                    type="text"
                    value={draft.model}
                    onChange={(e) => updateDraft({ model: e.target.value })}
                    placeholder="llama3, qwen2.5, mistral, etc."
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:border-primary/50"
                  />
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Enter the name of the model you've pulled in Ollama
                  </p>
                </div>

                {/* Test Connection */}
                <div>
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={
                      testStatus === 'testing' || !isUsableBaseUrl(draft.baseUrl)
                    }
                    className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-3.5 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {testStatus === 'testing' ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Testing...
                      </>
                    ) : (
                      <>Test Connection</>
                    )}
                  </button>

                  {testStatus === 'success' && (
                    <p className="mt-2.5 flex items-center gap-1.5 text-sm text-green-600 dark:text-green-400">
                      <CheckCircle className="size-4" />
                      Connected to Ollama successfully!
                    </p>
                  )}

                  {testStatus === 'error' && (
                    <div className="mt-2.5 space-y-1.5">
                      <p className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400">
                        <AlertCircle className="size-4 shrink-0" />
                        Connection failed
                      </p>
                      <p className="text-xs text-muted-foreground ml-5.5">
                        {testError}
                      </p>
                      <a
                        href="https://github.com/ollama/ollama/blob/main/docs/faq.md#how-can-i-allow-additional-origins"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-primary hover:underline ml-5.5 inline-flex items-center gap-1"
                      >
                        How to enable CORS in Ollama
                        <ExternalLink className="size-3" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* In-Browser / WebLLM (P5) */}
            {tab === 'browser' && (
              <div id="panel-browser" role="tabpanel" aria-labelledby="tab-browser" className="space-y-5">
                {!webgpuSupported ? (
                  <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3">
                    <p className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200">
                      <AlertCircle className="size-4 shrink-0 mt-0.5" />
                      <span>
                        This browser has no WebGPU, so a model cannot run here. Update Chrome
                        or Edge, enable hardware acceleration, or use Ollama instead.
                      </span>
                    </p>
                  </div>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="webllm-model"
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Model
                      </label>
                      <select
                        id="webllm-model"
                        value={draft.webllmModel ?? WEBLLM_MODELS[0].id}
                        onChange={(event) => {
                          updateDraft({ webllmModel: event.target.value });
                          // A different model is a different download; the previous
                          // status says nothing about this one.
                          setBrowserStatus('idle');
                          setBrowserProgress('');
                          setBrowserError('');
                        }}
                        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                      >
                        {catalog ? (
                          <>
                            <optgroup label="Recommended — fits most devices">
                              {catalog
                                .filter((m) => m.lowResource || (m.vramMB ?? Infinity) <= 3072)
                                .map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label} · {m.quant}
                                    {m.vramMB ? ` · ~${(m.vramMB / 1024).toFixed(1)} GB VRAM` : ''}
                                  </option>
                                ))}
                            </optgroup>
                            <optgroup label="Larger — needs a desktop GPU">
                              {catalog
                                .filter((m) => !m.lowResource && (m.vramMB ?? Infinity) > 3072)
                                .map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label} · {m.quant}
                                    {m.vramMB ? ` · ~${(m.vramMB / 1024).toFixed(1)} GB VRAM` : ''}
                                  </option>
                                ))}
                            </optgroup>
                          </>
                        ) : (
                          WEBLLM_MODELS.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.label} — {model.approxSize} download
                            </option>
                          ))
                        )}
                      </select>
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {catalogError
                          ? 'Could not read the runtime catalogue — showing the built-in shortlist.'
                          : catalog
                            ? `${catalog.length} quantized models from the installed runtime, smallest first. f16 builds need the shader-f16 GPU feature; if one fails to start, try a q4f32_1 build.`
                            : 'Loading the model catalogue…'}
                      </p>
                    </div>

                    <p className="text-xs text-muted-foreground">
                      The model downloads into your browser cache on first use and then runs
                      entirely on your device — no key, no server, no data leaves the tab. The
                      first start can take several minutes; later visits reuse the cache.
                    </p>

                    <p className="text-xs text-muted-foreground">
                      Quality is roughly comparable to a small local model, so expect the
                      reduced widget set. If generation stalls, switch to Ollama or a cloud
                      provider.
                    </p>

                    {/* Download and prove it works here, where progress is visible,
                        rather than inside a chat call that looks hung. */}
                    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleLoadBrowserModel()}
                          disabled={browserStatus === 'loading'}
                          className="gap-1.5"
                        >
                          {browserStatus === 'loading' ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <CheckCircle className="size-3.5" />
                          )}
                          {browserStatus === 'loading'
                            ? 'Downloading…'
                            : browserStatus === 'ready'
                              ? 'Download again'
                              : 'Download & test'}
                        </Button>
                        {(browserStatus === 'ready' ||
                          isModelLoaded(draft.webllmModel ?? WEBLLM_MODELS[0].id)) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleReleaseBrowserModel()}
                          >
                            Release memory
                          </Button>
                        )}
                      </div>

                      <div role="status" aria-live="polite">
                        {browserStatus === 'loading' && (
                          <p className="text-xs text-muted-foreground break-words">
                            {browserProgress || 'Working…'} — keep this tab open; the weights are
                            cached for next time.
                          </p>
                        )}
                        {browserStatus === 'ready' && (
                          <p className="text-xs text-green-600 dark:text-green-400">
                            Model loaded and running on your GPU. Chat and generation will use it
                            without downloading again this session.
                          </p>
                        )}
                        {browserStatus === 'error' && (
                          <p className="text-xs text-destructive break-words">{browserError}</p>
                        )}
                        {browserStatus === 'idle' && (
                          <p className="text-xs text-muted-foreground">
                            Nothing downloaded yet. Test it here before relying on it in a lesson.
                          </p>
                        )}
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant={draft.provider === 'webllm' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() =>
                        draft.provider === 'webllm'
                          ? updateDraft({ provider: 'none' })
                          : updateDraft({ provider: 'webllm' })
                      }
                    >
                      {draft.provider === 'webllm' ? 'Using this provider' : 'Use this provider'}
                    </Button>
                  </>
                )}
              </div>
            )}

            {/* Model Capability (S6) — visible in all tabs */}
            <fieldset className="pt-4 border-t border-border">
              <legend className="block text-sm font-medium text-foreground mb-1.5">
                Model Capability
              </legend>
              <p className="text-xs text-muted-foreground mb-3">
                Detected from the model name; it chooses the generation stage count, allowed widgets and retries.
              </p>
              <div
                data-testid="tier-preview"
                className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    {draft.modelTierOverride === 'auto' ? 'Detected' : 'In use'}
                  </span>
                  <span className="font-medium capitalize text-foreground">{effectiveTier}</span>
                </div>
                <p className="text-muted-foreground">{detectedTier.reason}</p>
                <div className="flex items-center justify-between gap-2 pt-1 mt-1 border-t border-border">
                  <span className="text-muted-foreground">Stages (short / medium / long)</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {tierConfig.stageCount.short} / {tierConfig.stageCount.medium} /{' '}
                    {tierConfig.stageCount.long}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Allowed widgets</span>
                  <span className="font-medium text-foreground">
                    {tierConfig.allowedWidgets.length}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Retries · filler stripping</span>
                  <span className="font-medium text-foreground">
                    {tierConfig.maxRetries} · {tierConfig.fillerStripping ? 'on' : 'off'}
                  </span>
                </div>
              </div>
              <label
                htmlFor="model-tier-override"
                className="block text-sm font-medium text-foreground mt-3 mb-1"
              >
                Override tier
              </label>
              <select
                id="model-tier-override"
                value={draft.modelTierOverride}
                onChange={(event) =>
                  updateDraft({
                    modelTierOverride: event.target.value as ModelTierSelection,
                  })
                }
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="auto">Auto-detect ({detectedTier.tier})</option>
                <option value="weak">Weak — small local models, gpt-3.5</option>
                <option value="medium">Medium — 30B-70B local, mini/flash/haiku cloud</option>
                <option value="strong">Strong — GPT-4 / Claude / Gemini Pro, 100B+</option>
              </select>
              <p className="text-xs text-muted-foreground mt-1.5">
                Override only if auto-detection misjudges your model — unknown names are
                treated as weak on purpose.
              </p>
            </fieldset>

            {/* Generation Mode — visible in all tabs */}
            <fieldset className="pt-4 border-t border-border">
              <legend className="block text-sm font-medium text-foreground mb-1.5">
                Content Generation Mode
              </legend>
              <p className="text-xs text-muted-foreground mb-3">
                Controls how the AI generates lesson content. Choose based on your model&apos;s capability.
              </p>
              <div className="space-y-2">
                <label className={`flex items-start gap-2.5 text-sm text-foreground cursor-pointer hover:bg-muted/50 rounded-lg px-3 py-2.5 -mx-1 transition-colors border ${draft.generationMode === 'focused' ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
                  <input
                    type="radio"
                    name="generationMode"
                    value="focused"
                    checked={draft.generationMode === 'focused'}
                    onChange={() => updateDraft({ generationMode: 'focused' })}
                    className="accent-primary size-4 mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-foreground">Focused Content</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      AI writes natural markdown with widget markers. Better content quality.
                      <span className="text-primary font-medium"> Works with any model.</span>
                    </div>
                  </div>
                </label>
                <label className={`flex items-start gap-2.5 text-sm text-foreground cursor-pointer hover:bg-muted/50 rounded-lg px-3 py-2.5 -mx-1 transition-colors border ${draft.generationMode === 'structured' ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
                  <input
                    type="radio"
                    name="generationMode"
                    value="structured"
                    checked={draft.generationMode === 'structured'}
                    onChange={() => updateDraft({ generationMode: 'structured' })}
                    className="accent-primary size-4 mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-foreground">Structured JSON</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      AI outputs JSON directly. Faster but needs strong models.
                      <span className="text-amber-600 dark:text-amber-400 font-medium"> Recommended for GPT-4, Claude, etc.</span>
                    </div>
                  </div>
                </label>
              </div>
            </fieldset>

            {/* Staged generation (S9 feature flag) */}
            <fieldset className="pt-4 border-t border-border">
              <legend className="block text-sm font-medium text-foreground mb-1.5">
                Lesson Generation Pipeline
              </legend>
              <label className="flex items-start gap-2.5 text-sm text-foreground cursor-pointer hover:bg-muted/50 rounded-lg px-3 py-2.5 -mx-1 transition-colors border border-border">
                <input
                  type="checkbox"
                  checked={draft.useStagedGeneration ?? false}
                  onChange={(event) => updateDraft({ useStagedGeneration: event.target.checked })}
                  className="accent-primary size-4 mt-0.5"
                />
                <div>
                  <div className="font-medium text-foreground">Staged generation (experimental)</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    Builds each lesson in small focused stages with per-stage validation and retry —
                    designed for weaker local models. If a stage still fails, that lesson falls back
                    to the single-pass generator so nothing is lost.
                  </div>
                </div>
              </label>
            </fieldset>

            {/* Device migration: export / import */}
            <DataBackupPanel />

            {/* Validation Errors */}
            {errors.length > 0 && (
              <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 space-y-1">
                {errors.map((err, i) => (
                  <p
                    key={i}
                    className="text-sm text-red-600 dark:text-red-400 flex items-center gap-1.5"
                  >
                    <AlertCircle className="size-3.5 shrink-0" />
                    {err}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-between gap-2 border-t border-border px-6 py-4 shrink-0">
            <div className="min-w-0" role="status" aria-live="polite">
              {progressNotice ? (
                <p className="text-xs text-muted-foreground truncate">{progressNotice}</p>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleResetProgress}
                  className="gap-1.5 text-destructive hover:text-destructive"
                >
                  <RotateCcw className="size-3.5" />
                  Reset my progress
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!isValid(draft)}
              onClick={handleSave}
            >
              Save Settings
            </Button>
            </div>
          </div>
        </div>
      </div>
    </>
  );

  // Use Portal to render modal outside of the app's component tree
  return createPortal(modalContent, document.body);
}
