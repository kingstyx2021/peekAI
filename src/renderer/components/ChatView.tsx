import { Camera, Check, Copy, Mic, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { HOTKEY_LABELS } from '../../shared/types';
import { MarkdownView } from './MarkdownView';

export interface UIMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  screenshotUrl?: string;
  screenshotLabel?: string;
  audioDurationMs?: number;
  isStreaming?: boolean;
  isError?: boolean;
}

interface ChatViewProps {
  messages: UIMessage[];
  hasApiKey: boolean;
  onQuickReadScreen: () => void;
  onQuickMic: () => void;
  onOpenSettings: () => void;
}

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function AssistantMessageActions({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="message-actions">
      <button
        type="button"
        className="msg-copy-btn"
        onClick={() => void handleCopy()}
        title="Copy response"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}

export function ChatView({
  messages,
  hasApiKey,
  onQuickReadScreen,
  onQuickMic,
  onOpenSettings,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distance < 80;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (el && shouldAutoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="chat-empty">
        <div className="empty-icon-wrap">
          <Sparkles size={20} />
        </div>
        <h2>How can I help?</h2>
        <p className="empty-subtitle">
          Ask a question, capture your active display, or speak directly with Gemini.
        </p>

        {!hasApiKey && (
          <button type="button" className="setup-key-pill" onClick={onOpenSettings}>
            Add Gemini API key to get started
          </button>
        )}

        <div className="shortcut-cards">
          <button type="button" className="shortcut-card" onClick={onQuickReadScreen}>
            <span className="shortcut-card-icon">
              <Camera size={15} />
            </span>
            <span className="shortcut-card-text">
              <strong>Read screen</strong>
              <span>Capture cursor monitor &amp; ask</span>
            </span>
            <kbd>{HOTKEY_LABELS.screen}</kbd>
          </button>

          <button type="button" className="shortcut-card" onClick={onQuickMic}>
            <span className="shortcut-card-icon">
              <Mic size={15} />
            </span>
            <span className="shortcut-card-text">
              <strong>Listen</strong>
              <span>Voice directly to Gemini</span>
            </span>
            <kbd>{HOTKEY_LABELS.mic}</kbd>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll}>
      {messages.map((msg) => (
        <div
          key={msg.id}
          className={`message-row ${msg.role === 'user' ? 'is-user' : 'is-model'}`}
        >
          <div className={`message-bubble ${msg.isError ? 'is-error' : ''}`}>
            {msg.screenshotUrl && (
              <div className="message-media-preview">
                <img src={msg.screenshotUrl} alt={msg.screenshotLabel ?? 'Captured screen'} />
                {msg.screenshotLabel && (
                  <span className="media-label">{msg.screenshotLabel}</span>
                )}
              </div>
            )}

            {typeof msg.audioDurationMs === 'number' && (
              <div className="message-audio-chip">
                <Mic size={12} />
                <span>Voice prompt · {formatDuration(msg.audioDurationMs)}</span>
              </div>
            )}

            {msg.role === 'model' ? (
              <>
                {msg.text ? (
                  <MarkdownView content={msg.text} />
                ) : msg.isStreaming ? (
                  <div className="typing-dots" aria-label="Thinking">
                    <span />
                    <span />
                    <span />
                  </div>
                ) : null}
                {msg.isStreaming && msg.text && <span className="stream-cursor" aria-hidden="true" />}
                {!msg.isStreaming && msg.text && !msg.isError && (
                  <AssistantMessageActions text={msg.text} />
                )}
              </>
            ) : (
              msg.text && <p className="user-text">{msg.text}</p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
