import { Camera, Mic, Send, Square, Trash2, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { HOTKEY_LABELS, type AudioAttachment, type ScreenshotResult } from '../../shared/types';

interface ComposerProps {
  prompt: string;
  onPromptChange: (value: string) => void;
  screenshot: ScreenshotResult | null;
  audio: AudioAttachment | null;
  isRecording: boolean;
  recordingElapsedMs: number;
  isCapturing: boolean;
  isStreaming: boolean;
  onAttachScreen: () => void;
  onRemoveScreenshot: () => void;
  onToggleMic: () => void;
  onCancelRecording: () => void;
  onRemoveAudio: () => void;
  onSend: () => void;
  onStopStream: () => void;
}

function formatTimer(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function Composer({
  prompt,
  onPromptChange,
  screenshot,
  audio,
  isRecording,
  recordingElapsedMs,
  isCapturing,
  isStreaming,
  onAttachScreen,
  onRemoveScreenshot,
  onToggleMic,
  onCancelRecording,
  onRemoveAudio,
  onSend,
  onStopStream,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [prompt]);

  const canSend =
    !isStreaming &&
    !isCapturing &&
    !isRecording &&
    (prompt.trim().length > 0 || screenshot !== null || audio !== null);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) {
        onSend();
      }
    }
  };

  return (
    <div className="composer-shell">
      {(screenshot || audio) && (
        <div className="attachment-strip">
          {screenshot && (
            <div className="attachment-chip is-image">
              <img src={screenshot.dataUrl} alt="Attached screenshot" />
              <span>{screenshot.displayLabel}</span>
              <button
                type="button"
                className="chip-remove"
                onClick={onRemoveScreenshot}
                aria-label="Remove screenshot"
              >
                <X size={11} />
              </button>
            </div>
          )}

          {audio && (
            <div className="attachment-chip is-audio">
              <Mic size={12} />
              <span>Voice · {formatTimer(Math.max(1000, audio.durationMs))}</span>
              <button
                type="button"
                className="chip-remove"
                onClick={onRemoveAudio}
                aria-label="Remove audio"
              >
                <X size={11} />
              </button>
            </div>
          )}
        </div>
      )}

      {isRecording ? (
        <div className="recording-bar">
          <div className="recording-indicator">
            <span className="rec-pulse" />
            <span className="rec-text">Listening… {formatTimer(recordingElapsedMs)}</span>
          </div>
          <div className="recording-actions">
            <button
              type="button"
              className="composer-btn is-subtle"
              onClick={onCancelRecording}
              title="Discard recording"
            >
              <Trash2 size={14} />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              className="composer-btn is-stop-rec"
              onClick={onToggleMic}
              title={`Stop & send (${HOTKEY_LABELS.mic})`}
            >
              <Send size={13} />
              <span>Send Voice</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="composer-box">
          <textarea
            ref={textareaRef}
            rows={1}
            className="composer-input"
            placeholder={
              screenshot
                ? 'Ask about this screenshot…'
                : 'Ask anything, or press Ctrl+Shift+S / Ctrl+Shift+M…'
            }
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isCapturing}
          />
          <div className="composer-toolbar">
            <div className="composer-tools-left">
              <button
                type="button"
                className="tool-btn"
                onClick={onAttachScreen}
                disabled={isCapturing || isStreaming}
                title={`Attach screenshot (${HOTKEY_LABELS.screen} auto-sends)`}
                aria-label="Attach screenshot"
              >
                <Camera size={15} />
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={onToggleMic}
                disabled={isCapturing || isStreaming}
                title={`Record voice (${HOTKEY_LABELS.mic})`}
                aria-label="Record voice"
              >
                <Mic size={15} />
              </button>
            </div>

            <div className="composer-tools-right">
              {isStreaming ? (
                <button
                  type="button"
                  className="send-btn is-stop"
                  onClick={onStopStream}
                  title="Stop generating"
                  aria-label="Stop generating"
                >
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="send-btn"
                  onClick={onSend}
                  disabled={!canSend}
                  title="Send message (Enter)"
                  aria-label="Send message"
                >
                  <Send size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
