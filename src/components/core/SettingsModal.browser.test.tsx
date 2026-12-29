/**
 * The In-Browser provider and the disconnect path.
 *
 * `isValid` had no branch for `webllm` or `none`, and the Save button is
 * `disabled={!isValid(draft)}` — so the in-browser provider could be selected but
 * never saved, and a connected learner could never save a disconnect. The 16 tests
 * in SettingsModal.test.tsx all cover cloud and Ollama, so neither was visible.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsModal } from './SettingsModal';
import { useSettingsStore } from '@/engine/settings';
import { WEBLLM_MODELS } from '@/engine/webllm';

vi.mock('@/engine/webllm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/webllm')>();
  return {
    ...actual,
    isWebLLMSupported: vi.fn(() => true),
    isModelLoaded: vi.fn(() => false),
    preloadModel: vi.fn().mockResolvedValue(undefined),
    unloadModel: vi.fn().mockResolvedValue(undefined),
  };
});

beforeEach(async () => {
  localStorage.clear();
  const { isWebLLMSupported } = await import('@/engine/webllm');
  vi.mocked(isWebLLMSupported).mockReturnValue(true);
  useSettingsStore.setState({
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
  });
});

describe('SettingsModal — in-browser provider', () => {
  it('selects the browser provider rather than silently switching to Ollama', async () => {
    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: /In-Browser/i }));

    // Nothing is written until Save, but the draft must be the browser provider:
    // the old handler's `else` branch set Ollama for any non-cloud tab.
    expect(screen.getByRole('button', { name: /Using this provider/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeEnabled();
  });

  it('can be selected and saved', async () => {
    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: /In-Browser/i }));

    const save = screen.getByRole('button', { name: 'Save Settings' });
    expect(save).toBeEnabled();

    await userEvent.click(save);
    const stored = useSettingsStore.getState().aiSettings;
    expect(stored.provider).toBe('webllm');
    expect(stored.webllmModel).toBe(WEBLLM_MODELS[0].id);
    expect(useSettingsStore.getState().isAIConnected).toBe(true);
  });

  it('keeps the chosen browser model when saving', async () => {
    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: /In-Browser/i }));
    await userEvent.selectOptions(
      screen.getByLabelText('Model'),
      WEBLLM_MODELS[WEBLLM_MODELS.length - 1].id
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

    expect(useSettingsStore.getState().aiSettings.webllmModel).toBe(
      WEBLLM_MODELS[WEBLLM_MODELS.length - 1].id
    );
  });

  it('refuses to save a browser model when WebGPU is missing', async () => {
    const { isWebLLMSupported } = await import('@/engine/webllm');
    vi.mocked(isWebLLMSupported).mockReturnValue(false);

    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: /In-Browser/i }));

    expect(screen.getByText(/no WebGPU/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeDisabled();
  });
});

describe('SettingsModal — disconnecting', () => {
  it('shows what is in use and turns it off without hunting through tabs', async () => {
    useSettingsStore.setState({
      aiSettings: {
        provider: 'groq',
        apiKey: 'gsk_test',
        baseUrl: '',
        model: 'llama-3.1-8b-instant',
        generationMode: 'focused',
      },
      isAIConnected: true,
    });

    render(<SettingsModal open onClose={() => {}} />);
    expect(screen.getByText(/In use:/i)).toHaveTextContent('groq');
    expect(screen.getByText(/llama-3.1-8b-instant/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Turn off AI/i }));
    const save = screen.getByRole('button', { name: 'Save Settings' });
    expect(save).toBeEnabled();
    await userEvent.click(save);

    expect(useSettingsStore.getState().aiSettings.provider).toBe('none');
    expect(useSettingsStore.getState().isAIConnected).toBe(false);
    // The key is kept so turning AI back on does not mean re-entering it.
    expect(useSettingsStore.getState().aiSettings.apiKey).toBe('gsk_test');
  });

  it('does not offer Turn off AI when nothing is configured', () => {
    render(<SettingsModal open onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: /Turn off AI/i })).not.toBeInTheDocument();
    expect(screen.getByText(/AI is off/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeDisabled();
  });

  it('announces the pending disconnect when Turn off AI is pressed', async () => {
    useSettingsStore.setState({
      aiSettings: {
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://localhost:11434/v1',
        model: 'llama3.2',
        generationMode: 'focused',
      },
      isAIConnected: true,
    });

    render(<SettingsModal open onClose={() => {}} />);
    expect(screen.getByText(/In use:/i)).toHaveTextContent('ollama');

    await userEvent.click(screen.getByRole('button', { name: /Turn off AI/i }));

    // The click used to change nothing on screen except enabling a Save button far
    // below the fold, so it read as a dead control.
    expect(
      screen.getByText((_, el) => el?.textContent === 'AI will be off once you press Save Settings.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeEnabled();
    // Still staged: nothing is written until Save.
    expect(useSettingsStore.getState().aiSettings.provider).toBe('ollama');
  });

  it('Undo returns to the provider in use', async () => {
    useSettingsStore.setState({
      aiSettings: {
        provider: 'groq',
        apiKey: 'gsk_x',
        baseUrl: '',
        model: 'llama-3.1-8b-instant',
        generationMode: 'focused',
      },
      isAIConnected: true,
    });

    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /Turn off AI/i }));
    await userEvent.click(screen.getByRole('button', { name: /^Undo$/i }));

    expect(
      screen.queryByText((_, el) => el?.textContent === 'AI will be off once you press Save Settings.')
    ).not.toBeInTheDocument();
    expect(screen.getByText(/In use:/i)).toHaveTextContent('groq');
    // The provider radio is back, so Save is valid again on the cloud tab.
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeEnabled();
  });

  it('lets a connected learner save a return to no provider', async () => {
    useSettingsStore.setState({
      aiSettings: {
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://localhost:11434/v1',
        model: 'llama3.2',
        generationMode: 'focused',
      },
      isAIConnected: true,
    });

    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: /In-Browser/i }));
    // Opening the tab selects the browser provider; the toggle then turns it off,
    // which is the only way back to "no provider" in this dialog.
    await userEvent.click(screen.getByRole('button', { name: /Using this provider/i }));

    const save = screen.getByRole('button', { name: 'Save Settings' });
    expect(save).toBeEnabled();
    await userEvent.click(save);

    expect(useSettingsStore.getState().aiSettings.provider).toBe('none');
    expect(useSettingsStore.getState().isAIConnected).toBe(false);
  });
});

describe('SettingsModal — draft syncing', () => {
  it('opens on the tab matching the saved provider, including the browser one', () => {
    useSettingsStore.setState({
      aiSettings: {
        provider: 'webllm',
        apiKey: '',
        baseUrl: '',
        model: '',
        generationMode: 'focused',
        webllmModel: WEBLLM_MODELS[0].id,
      },
      isAIConnected: true,
    });

    render(<SettingsModal open onClose={() => {}} />);
    // WebLLM used to fall through to 'cloud', so a browser-model user opened on the
    // wrong tab with nothing selected.
    expect(screen.getByRole('tab', { name: /In-Browser/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('re-syncs when settings change while the dialog is open, as an import does', () => {
    render(<SettingsModal open onClose={() => {}} />);
    expect(screen.getByRole('tab', { name: /Cloud Providers/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // DataBackupPanel imports inside this dialog and rehydrates the store.
    act(() => {
      useSettingsStore.setState({
        aiSettings: {
          provider: 'ollama',
          apiKey: '',
          baseUrl: 'http://localhost:11434/v1',
          model: 'qwen2.5:7b',
          generationMode: 'focused',
        },
        isAIConnected: true,
      });
    });

    expect(screen.getByRole('tab', { name: /Local Ollama/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByLabelText('Model')).toHaveValue('qwen2.5:7b');
  });
});

/**
 * A browser model pulls gigabytes on first use. Doing that inside a chat call gave a
 * silent hang indistinguishable from a broken provider, so the download is started
 * here with its progress and failures on screen.
 */
describe('SettingsModal — browser model download', () => {
  async function openBrowserTab(): Promise<void> {
    render(<SettingsModal open onClose={() => {}} />);
    await userEvent.click(screen.getByRole('tab', { name: /In-Browser/i }));
  }

  it('reports live progress and then that the model is running', async () => {
    const { preloadModel } = await import('@/engine/webllm');
    vi.mocked(preloadModel).mockImplementation(async (_id, onProgress) => {
      onProgress?.('Fetching weights (42%)');
    });

    await openBrowserTab();
    expect(screen.getByText(/Nothing downloaded yet/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Download & test/i }));

    expect(await screen.findByText(/Model loaded and running on your GPU/i)).toBeInTheDocument();
    expect(preloadModel).toHaveBeenCalledWith(WEBLLM_MODELS[0].id, expect.any(Function));
  });

  it('shows the real failure message instead of a silent stall', async () => {
    const { preloadModel } = await import('@/engine/webllm');
    vi.mocked(preloadModel).mockRejectedValueOnce(
      new Error('Could not download the WebLLM runtime.')
    );

    await openBrowserTab();
    await userEvent.click(screen.getByRole('button', { name: /Download & test/i }));

    expect(await screen.findByText(/Could not download the WebLLM runtime/i)).toBeInTheDocument();
  });

  it('releases the model and returns to the not-downloaded state', async () => {
    const { preloadModel, unloadModel } = await import('@/engine/webllm');
    vi.mocked(preloadModel).mockResolvedValueOnce(undefined);

    await openBrowserTab();
    await userEvent.click(screen.getByRole('button', { name: /Download & test/i }));
    await screen.findByText(/Model loaded and running/i);

    await userEvent.click(screen.getByRole('button', { name: /Release memory/i }));

    expect(unloadModel).toHaveBeenCalled();
    expect(await screen.findByText(/Nothing downloaded yet/i)).toBeInTheDocument();
  });
});
