import { Pin, PinOff, Settings, Trash2, X, ArrowLeft, ShieldCheck, ShieldAlert, ShieldOff } from 'lucide-react';
import type { AppStatus, CaptureProtectionState } from '../../shared/types';
import { describeCaptureProtection } from '../../shared/captureProtection';

interface TitleBarProps {
  status: AppStatus;
  activeView: 'chat' | 'settings';
  isPinned: boolean;
  canClear: boolean;
  modelName: string;
  captureProtection: CaptureProtectionState;
  onOpenPrivacy: () => void;
  onToggleSettings: () => void;
  onClear: () => void;
  onTogglePin: () => void;
  onHide: () => void;
}

const STATUS_META: Record<AppStatus, { label: string; className: string }> = {
  idle: { label: 'Ready', className: 'status-idle' },
  capturing: { label: 'Capturing…', className: 'status-capturing' },
  recording: { label: 'Listening…', className: 'status-recording' },
  streaming: { label: 'Streaming…', className: 'status-streaming' },
  error: { label: 'Error', className: 'status-error' },
};

export function TitleBar({
  status,
  activeView,
  isPinned,
  canClear,
  modelName,
  captureProtection,
  onOpenPrivacy,
  onToggleSettings,
  onClear,
  onTogglePin,
  onHide,
}: TitleBarProps) {
  const meta = STATUS_META[status];
  const privacy = describeCaptureProtection(captureProtection);
  const PrivacyIcon = privacy.tone === 'ok' ? ShieldCheck : privacy.tone === 'warn' ? ShieldAlert : ShieldOff;

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">PeekAI</span>
        <span className={`status-badge ${meta.className}`} title={`Status: ${meta.label}`}>
          <span className="status-dot" />
          <span className="status-label">{meta.label}</span>
        </span>
      </div>

      <div className="titlebar-actions">
        <button
          type="button"
          className={`icon-btn capture-privacy is-${privacy.tone}`}
          onClick={onOpenPrivacy}
          title={`${privacy.label}. ${privacy.detail}`}
          aria-label={privacy.label}
        >
          <PrivacyIcon size={14} />
        </button>
        {activeView === 'chat' ? (
          <>
            <span className="model-chip" title={`Active model: ${modelName}`}>
              {modelName.replace(/^gemini-/, '')}
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={onClear}
              disabled={!canClear}
              title="Clear conversation"
              aria-label="Clear conversation"
            >
              <Trash2 size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleSettings}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={14} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="icon-btn icon-btn-text"
            onClick={onToggleSettings}
            title="Back to chat"
            aria-label="Back to chat"
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
        )}

        <button
          type="button"
          className={`icon-btn ${isPinned ? 'is-active' : ''}`}
          onClick={onTogglePin}
          title={isPinned ? 'Pinned on top (click to unpin)' : 'Unpinned (click to keep on top)'}
          aria-label={isPinned ? 'Unpin window' : 'Pin window on top'}
        >
          {isPinned ? <Pin size={13} /> : <PinOff size={13} />}
        </button>

        <button
          type="button"
          className="icon-btn icon-btn-close"
          onClick={onHide}
          title="Hide to tray (Ctrl+Shift+Space)"
          aria-label="Hide overlay"
        >
          <X size={15} />
        </button>
      </div>
    </header>
  );
}
