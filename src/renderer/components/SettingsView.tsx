import { Check, Eye, EyeOff, KeyRound, Keyboard, ShieldCheck, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  AVAILABLE_MODELS,
  HOTKEY_LABELS,
  type SafeSettings,
  type UpdateSettingsPayload,
} from '../../shared/types';
import { describeCaptureProtection } from '../../shared/captureProtection';

interface SettingsViewProps {
  settings: SafeSettings;
  onSave: (payload: UpdateSettingsPayload) => Promise<void>;
  onHide: () => void;
  onPrivacyLock: () => void;
}

export function SettingsView({ settings, onSave, onHide, onPrivacyLock }: SettingsViewProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [selectedModel, setSelectedModel] = useState(settings.model);
  const [material, setMaterial] = useState<'acrylic' | 'mica'>(settings.backgroundMaterial);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [captureProtection, setCaptureProtection] = useState(settings.captureProtection.enabled);
  const [saveError, setSaveError] = useState<string | null>(null);
  const privacy = describeCaptureProtection(settings.captureProtection);

  const isPresetModel = AVAILABLE_MODELS.some((m) => m.id === selectedModel);

  const flashSaved = () => {
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1800);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSavedFlash(false);
    try {
      const payload: UpdateSettingsPayload = {
        model: selectedModel.trim() || AVAILABLE_MODELS[0].id,
        backgroundMaterial: material,
        captureProtection,
      };
      if (apiKeyInput.trim().length > 0) {
        payload.apiKey = apiKeyInput.trim();
      }
      await onSave(payload);
      setApiKeyInput('');
      flashSaved();
    } catch {
      setSaveError('Settings could not be saved. Check that your settings folder is writable and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({ clearApiKey: true });
      setApiKeyInput('');
      flashSaved();
    } catch {
      setSaveError('The key could not be removed. Try again before closing PeekAI.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-scroll">
      <section className="settings-section" aria-labelledby="capture-heading">
        <div className="section-header">
          <ShieldCheck size={14} />
          <h3 id="capture-heading">Screen sharing privacy</h3>
        </div>
        <div className="capture-setting-row">
          <span id="capture-label">Exclude PeekAI from capture</span>
          <button type="button" role="switch" aria-checked={captureProtection}
            aria-labelledby="capture-label" aria-describedby="capture-detail"
            className={`privacy-switch ${captureProtection ? 'is-on' : ''}`}
            disabled={saving || settings.captureProtection.support === 'unsupported'}
            onClick={() => setCaptureProtection((value) => !value)}>
            <span />
          </button>
        </div>
        <p className={`capture-state is-${privacy.tone}`} role="status">{privacy.label}</p>
        <p id="capture-detail" className="field-hint">{privacy.detail}</p>
        {captureProtection !== settings.captureProtection.enabled && <p className="field-hint">Save Settings to apply this change.</p>}
        <button type="button" className="privacy-hide-btn" onClick={onHide}><EyeOff size={13} /> Hide PeekAI now</button>
        <button type="button" className="privacy-hide-btn" onClick={onPrivacyLock}><ShieldCheck size={13} /> Lock and hide</button>
        <p className="field-hint">Privacy lock blocks screen capture, ordinary show shortcuts and automatic reopening, including after restart. Unlock from the tray or with {HOTKEY_LABELS.privacy}.</p>
        {!settings.hotkeys.privacy && <p className="capture-state is-warn">Privacy shortcut unavailable. Use Unlock PeekAI in the tray.</p>}
        <p className="field-hint">This setting does not hide the tray icon or menus.</p>
      </section>
      <section className="settings-section">
        <div className="section-header">
          <KeyRound size={14} />
          <h3>Gemini API Key</h3>
        </div>

        <div className={`dpapi-badge ${settings.encryptionAvailable ? 'is-ok' : 'is-warn'}`}>
          {settings.encryptionAvailable ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
          <span>
            {settings.encryptionAvailable
              ? 'Encrypted with Windows DPAPI via safeStorage'
              : 'DPAPI unavailable — key kept in memory only'}
          </span>
        </div>

        {settings.hasApiKey && (
          <div className="saved-key-row">
            <span className="saved-key-status">Saved key: {settings.keyMasked}</span>
            <button
              type="button"
              className="danger-link-btn"
              onClick={() => void handleClearKey()}
              disabled={saving}
            >
              <Trash2 size={12} />
              <span>Remove</span>
            </button>
          </div>
        )}

        <div className="input-with-toggle">
          <input
            type={showKey ? 'text' : 'password'}
            className="settings-input"
            placeholder={settings.hasApiKey ? 'Enter new key to replace…' : 'AIza…'}
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="icon-btn input-eye-btn"
            onClick={() => setShowKey((prev) => !prev)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>

        <p className="field-hint">
          Stored only in the main process. The key is never exposed to the UI renderer.{' '}
          <button
            type="button"
            className="inline-link-btn"
            onClick={() => void window.overlayAPI.openExternal('https://aistudio.google.com/apikey')}
          >
            Get a key
          </button>
        </p>
      </section>

      <section className="settings-section">
        <div className="section-header">
          <h3>Model</h3>
        </div>

        <div className="model-list">
          {AVAILABLE_MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`model-option ${selectedModel === m.id ? 'is-selected' : ''}`}
              onClick={() => setSelectedModel(m.id)}
            >
              <div className="model-option-main">
                <span className="model-option-label">{m.label}</span>
                <span className="model-option-id">{m.id}</span>
              </div>
              <span className="model-option-desc">{m.description}</span>
            </button>
          ))}
        </div>

        <label className="custom-model-label">
          <span>Custom model ID</span>
          <input
            type="text"
            className="settings-input"
            placeholder="e.g. gemini-4-hydrogen"
            value={isPresetModel ? '' : selectedModel}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedModel(val || AVAILABLE_MODELS[0].id);
            }}
            spellCheck={false}
          />
        </label>
      </section>

      <section className="settings-section">
        <div className="section-header">
          <h3>Windows 11 Surface</h3>
        </div>
        <div className="segmented-toggle">
          <button
            type="button"
            className={material === 'acrylic' ? 'is-active' : ''}
            onClick={() => setMaterial('acrylic')}
          >
            Acrylic
          </button>
          <button
            type="button"
            className={material === 'mica' ? 'is-active' : ''}
            onClick={() => setMaterial('mica')}
          >
            Mica
          </button>
        </div>
      </section>

      <section className="settings-section">
        <div className="section-header">
          <Keyboard size={14} />
          <h3>Global Hotkeys</h3>
        </div>
        <div className="hotkey-list">
          <div className="hotkey-row">
            <span>Show / Hide overlay</span>
            <span className="hotkey-meta">
              <kbd>{HOTKEY_LABELS.toggle}</kbd>
              <span className={`hk-dot ${settings.hotkeys.toggle ? 'is-ok' : 'is-fail'}`} />
            </span>
          </div>
          <div className="hotkey-row">
            <span>Read active screen</span>
            <span className="hotkey-meta">
              <kbd>{HOTKEY_LABELS.screen}</kbd>
              <span className={`hk-dot ${settings.hotkeys.screen ? 'is-ok' : 'is-fail'}`} />
            </span>
          </div>
          <div className="hotkey-row">
            <span>Toggle voice listening</span>
            <span className="hotkey-meta">
              <kbd>{HOTKEY_LABELS.mic}</kbd>
              <span className={`hk-dot ${settings.hotkeys.mic ? 'is-ok' : 'is-fail'}`} />
            </span>
          </div>
        </div>
      </section>

      <div className="settings-footer">
        {saveError && <p className="settings-save-error" role="alert">{saveError}</p>}
        <button
          type="button"
          className="primary-save-btn"
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {savedFlash ? (
            <>
              <Check size={14} />
              <span>Saved</span>
            </>
          ) : (
            <span>{saving ? 'Saving…' : 'Save Settings'}</span>
          )}
        </button>
      </div>
    </div>
  );
}
