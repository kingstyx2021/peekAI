import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_MODEL,
  type AppError,
  type AppStatus,
  type AudioAttachment,
  type ChatTurnInput,
  type SafeSettings,
  type ScreenshotResult,
  type UpdateSettingsPayload,
} from '../shared/types';
import { ChatView, type UIMessage } from './components/ChatView';
import { Composer } from './components/Composer';
import { ErrorBanner } from './components/ErrorBanner';
import { SettingsView } from './components/SettingsView';
import { TitleBar } from './components/TitleBar';
import { useAudioRecorder } from './hooks/useAudioRecorder';

const DEFAULT_SETTINGS: SafeSettings = {
  hasApiKey: false,
  keyMasked: '',
  model: DEFAULT_MODEL,
  encryptionAvailable: true,
  backgroundMaterial: 'acrylic',
  hotkeys: { toggle: false, screen: false, mic: false, privacy: false },
  captureProtection: { enabled: true, applied: false, support: 'unknown' },
  privacyLocked: false,
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function App() {
  const [settings, setSettings] = useState<SafeSettings>(DEFAULT_SETTINGS);
  const [activeView, setActiveView] = useState<'chat' | 'settings'>('chat');
  const [status, setStatus] = useState<AppStatus>('idle');
  const [isPinned, setIsPinned] = useState(true);
  const [error, setError] = useState<AppError | null>(null);

  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [screenshot, setScreenshot] = useState<ScreenshotResult | null>(null);
  const [audio, setAudio] = useState<AudioAttachment | null>(null);

  const activeRequestIdRef = useRef<string | null>(null);
  const messagesRef = useRef<UIMessage[]>(messages);
  const promptRef = useRef<string>(prompt);
  const screenshotRef = useRef<ScreenshotResult | null>(screenshot);
  const audioRef = useRef<AudioAttachment | null>(audio);
  const sendRequestRef = useRef<
    (opts?: {
      overridePrompt?: string;
      overrideScreenshot?: ScreenshotResult | null;
      overrideAudio?: AudioAttachment | null;
    }) => Promise<void>
  >(async () => {});
  const handleToggleMicRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    promptRef.current = prompt;
  }, [prompt]);
  useEffect(() => {
    screenshotRef.current = screenshot;
  }, [screenshot]);
  useEffect(() => {
    audioRef.current = audio;
  }, [audio]);

  const handleRecorderError = useCallback((micError: AppError) => {
    setError(micError);
    setStatus('error');
    window.overlayAPI.setStatus('error');
  }, []);

  const recorder = useAudioRecorder(handleRecorderError);
  const isRecordingRef = useRef(recorder.isRecording);
  useEffect(() => {
    isRecordingRef.current = recorder.isRecording;
  }, [recorder.isRecording]);

  const syncStatus = useCallback((next: AppStatus) => {
    setStatus(next);
    window.overlayAPI.setStatus(next);
  }, []);

  const sendRequest = useCallback(
    async (opts?: {
      overridePrompt?: string;
      overrideScreenshot?: ScreenshotResult | null;
      overrideAudio?: AudioAttachment | null;
    }) => {
      const currentPrompt = opts?.overridePrompt !== undefined ? opts.overridePrompt : promptRef.current;
      const currentShot =
        opts?.overrideScreenshot !== undefined ? opts.overrideScreenshot : screenshotRef.current;
      const currentAudio =
        opts?.overrideAudio !== undefined ? opts.overrideAudio : audioRef.current;

      const trimmed = currentPrompt.trim();
      if (!trimmed && !currentShot && !currentAudio) return;

      // Switch to chat view if sending from settings via hotkey
      setActiveView('chat');
      setError(null);

      // Build lightweight text history (avoid re-sending old base64 blobs on every turn)
      const history: ChatTurnInput[] = messagesRef.current
        .filter((m) => !m.isError && !m.isStreaming && m.text.trim().length > 0)
        .slice(-16)
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      const userMsg: UIMessage = {
        id: makeId('user'),
        role: 'user',
        text: trimmed,
        screenshotUrl: currentShot?.dataUrl,
        screenshotLabel: currentShot?.displayLabel,
        audioDurationMs: currentAudio?.durationMs,
      };

      const requestId = makeId('req');
      const modelMsg: UIMessage = {
        id: requestId,
        role: 'model',
        text: '',
        isStreaming: true,
      };

      activeRequestIdRef.current = requestId;
      setMessages((prev) => [...prev, userMsg, modelMsg]);
      setPrompt('');
      setScreenshot(null);
      setAudio(null);
      syncStatus('streaming');

      await window.overlayAPI.startStream({
        requestId,
        history,
        prompt: trimmed || undefined,
        image: currentShot
          ? { mimeType: currentShot.mimeType, data: currentShot.base64 }
          : undefined,
        audio: currentAudio
          ? { mimeType: currentAudio.mimeType, data: currentAudio.base64 }
          : undefined,
      });
    },
    [syncStatus]
  );

  const handleToggleMic = useCallback(async () => {
    if (activeRequestIdRef.current) return;

    if (isRecordingRef.current) {
      const recorded = await recorder.stopRecording();
      if (recorded) {
        await sendRequest({ overrideAudio: recorded });
      } else {
        syncStatus('idle');
      }
      return;
    }

    setError(null);
    setActiveView('chat');
    const started = await recorder.startRecording();
    if (started) {
      syncStatus('recording');
    }
  }, [recorder, sendRequest, syncStatus]);

  const handleAttachScreen = useCallback(async () => {
    if (activeRequestIdRef.current || isRecordingRef.current) return;
    setError(null);
    syncStatus('capturing');
    const res = await window.overlayAPI.captureScreen();
    if (res.ok) {
      setScreenshot(res.data);
      syncStatus('idle');
    } else {
      setError(res.error);
      syncStatus('error');
    }
  }, [syncStatus]);

  const handleQuickReadScreenAndSend = useCallback(async () => {
    if (activeRequestIdRef.current || isRecordingRef.current) return;
    setError(null);
    syncStatus('capturing');
    const res = await window.overlayAPI.captureScreen();
    if (res.ok) {
      await sendRequest({ overrideScreenshot: res.data });
    } else {
      setError(res.error);
      syncStatus('error');
    }
  }, [sendRequest, syncStatus]);

  const handleStopStream = useCallback(async () => {
    const reqId = activeRequestIdRef.current;
    if (!reqId) return;
    activeRequestIdRef.current = null;
    await window.overlayAPI.cancelStream(reqId);
    setMessages((prev) =>
      prev.map((m) => (m.id === reqId ? { ...m, isStreaming: false } : m))
    );
    syncStatus('idle');
  }, [syncStatus]);

  const handleClear = useCallback(async () => {
    if (activeRequestIdRef.current) {
      await handleStopStream();
    }
    if (isRecordingRef.current) {
      recorder.cancelRecording();
    }
    setMessages([]);
    setScreenshot(null);
    setAudio(null);
    setError(null);
    syncStatus('idle');
  }, [handleStopStream, recorder, syncStatus]);

  const handleSaveSettings = useCallback(async (payload: UpdateSettingsPayload) => {
    const updated = await window.overlayAPI.updateSettings(payload);
    setSettings(updated);
    setError(null);
  }, []);

  useEffect(() => {
    sendRequestRef.current = sendRequest;
  }, [sendRequest]);

  useEffect(() => {
    handleToggleMicRef.current = handleToggleMic;
  }, [handleToggleMic]);

  // Load initial settings and register IPC event listeners once on mount
  useEffect(() => {
    let mounted = true;
    void window.overlayAPI.getSettings().then((s) => {
      if (mounted) {
        setSettings(s);
      }
    });

    const offChunk = window.overlayAPI.onStreamChunk(({ requestId, delta }) => {
      if (activeRequestIdRef.current !== requestId) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === requestId ? { ...m, text: m.text + delta } : m))
      );
    });

    const offDone = window.overlayAPI.onStreamDone(({ requestId }) => {
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === requestId ? { ...m, isStreaming: false } : m))
      );
      setStatus('idle');
    });

    const offError = window.overlayAPI.onStreamError(({ requestId, error: streamErr }) => {
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
      }
      if (streamErr.code === 'aborted') {
        setMessages((prev) =>
          prev.map((m) => (m.id === requestId ? { ...m, isStreaming: false } : m))
        );
        setStatus('idle');
        return;
      }
      setError(streamErr);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === requestId
            ? {
                ...m,
                isStreaming: false,
                isError: m.text.length === 0,
                text: m.text.length > 0 ? m.text : streamErr.message,
              }
            : m
        )
      );
      setStatus('error');
    });

    const offReadScreen = window.overlayAPI.onHotkeyReadScreen((result) => {
      if (result.ok) {
        void sendRequestRef.current({ overrideScreenshot: result.data });
      } else {
        setError(result.error);
        setStatus('error');
      }
    });

    const offToggleMic = window.overlayAPI.onHotkeyToggleMic(() => {
      void handleToggleMicRef.current();
    });

    const offOpenSettings = window.overlayAPI.onOpenSettings(() => {
      setActiveView('settings');
      void window.overlayAPI.getSettings().then(setSettings);
    });

    const offStatus = window.overlayAPI.onStatusChanged((next) => {
      // Preserve active recording indicator driven by renderer MediaRecorder
      if (isRecordingRef.current && next === 'idle') return;
      setStatus(next);
    });

    const offVisibility = window.overlayAPI.onWindowVisibility((visible) => {
      if (visible) {
        void window.overlayAPI.getSettings().then(setSettings).catch(() => {
          setError({ code: 'storage_error', message: 'Could not refresh settings. Reopen Settings to check capture privacy.' });
        });
      }
    });
    const offPrivacyLock = window.overlayAPI.onPrivacyLockChanged((locked) => {
      if (locked) {
        recorder.cancelRecording();
        setStatus('idle');
      }
    });

    return () => {
      mounted = false;
      offChunk();
      offDone();
      offError();
      offReadScreen();
      offToggleMic();
      offOpenSettings();
      offStatus();
      offVisibility();
      offPrivacyLock();
    };
  }, []);

  const handleTogglePin = async () => {
    const pinned = await window.overlayAPI.windowAction('pin-toggle');
    setIsPinned(pinned);
  };

  const handleHide = () => {
    void window.overlayAPI.windowAction('hide');
  };

  const handlePrivacyLock = async () => {
    try {
      await window.overlayAPI.windowAction('privacy-lock');
    } catch {
      setError({ code: 'storage_error', message: 'PeekAI is hidden, but could not save the privacy lock. Check Settings before restarting.' });
    }
  };

  return (
    <div className="overlay-shell">
      <TitleBar
        status={status}
        activeView={activeView}
        isPinned={isPinned}
        canClear={messages.length > 0 || screenshot !== null || audio !== null}
        modelName={settings.model}
        captureProtection={settings.captureProtection}
        onOpenPrivacy={() => setActiveView('settings')}
        onToggleSettings={() => {
          setActiveView((v) => (v === 'chat' ? 'settings' : 'chat'));
          void window.overlayAPI.getSettings().then(setSettings);
        }}
        onClear={() => void handleClear()}
        onTogglePin={() => void handleTogglePin()}
        onHide={handleHide}
      />

      {error && (
        <ErrorBanner
          error={error}
          onDismiss={() => {
            setError(null);
            if (status === 'error') syncStatus('idle');
          }}
          onOpenSettings={() => {
            setActiveView('settings');
            setError(null);
          }}
          onOpenMicSettings={() => {
            void window.overlayAPI.openMicSettings();
          }}
        />
      )}

      <main className="overlay-main">
        {activeView === 'settings' ? (
          <SettingsView settings={settings} onSave={handleSaveSettings} onHide={handleHide} onPrivacyLock={() => void handlePrivacyLock()} />
        ) : (
          <>
            <ChatView
              messages={messages}
              hasApiKey={settings.hasApiKey}
              onQuickReadScreen={() => void handleQuickReadScreenAndSend()}
              onQuickMic={() => void handleToggleMic()}
              onOpenSettings={() => setActiveView('settings')}
            />
            <Composer
              prompt={prompt}
              onPromptChange={setPrompt}
              screenshot={screenshot}
              audio={audio}
              isRecording={recorder.isRecording}
              recordingElapsedMs={recorder.elapsedMs}
              isCapturing={status === 'capturing'}
              isStreaming={status === 'streaming'}
              onAttachScreen={() => void handleAttachScreen()}
              onRemoveScreenshot={() => setScreenshot(null)}
              onToggleMic={() => void handleToggleMic()}
              onCancelRecording={() => {
                recorder.cancelRecording();
                syncStatus('idle');
              }}
              onRemoveAudio={() => setAudio(null)}
              onSend={() => void sendRequest()}
              onStopStream={() => void handleStopStream()}
            />
          </>
        )}
      </main>
    </div>
  );
}
