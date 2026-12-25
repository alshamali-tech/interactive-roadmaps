/**
 * The In-Browser provider and the disconnect path.
 *
 * `isValid` had no branch for `webllm` or `none`, and the Save button is
 * `disabled={!isValid(draft)}` — so the in-browser provider could be selected but
 * never saved, and a connected learner could never save a disconnect. The 16 tests
 * in SettingsModal.test.tsx all cover cloud and Ollama, so neither was visible.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsModal } from './SettingsModal';
import { useSettingsStore } from '@/engine/settings';
import { WEBLLM_MODELS } from '@/engine/webllm';

vi.mock('@/engine/webllm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/webllm')>();
  return { ...actual, isWebLLMSupported: vi.fn(() => true) };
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
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeDisabled();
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
