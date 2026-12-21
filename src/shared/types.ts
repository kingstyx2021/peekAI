export type AppStatus = 'idle' | 'capturing' | 'recording' | 'streaming' | 'error';

export type ModelOption = {
  id: string;
  label: string;
  description: string;
};

export const DEFAULT_MODEL = 'gemini-4-hydrogen';

export const AVAILABLE_MODELS: ModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description: 'Default multimodal reasoning model (text, vision, audio)',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    description: 'Ultra-fast, lightweight model for instant answers',
  },
  {
    id: 'gemini-3.7-flash',
    label: 'Gemini 3.7 Flash',
    description: 'Balanced speed and capability for everyday tasks',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    description: 'Fast multimodal fallback model',
  },
];

export const HOTKEYS = {
  TOGGLE_WINDOW: 'CommandOrControl+Shift+Space',
  READ_SCREEN: 'CommandOrControl+Shift+S',
  TOGGLE_MIC: 'CommandOrControl+Shift+M',
  PRIVACY_LOCK: 'CommandOrControl+Shift+P',
} as const;

export const HOTKEY_LABELS = {
  toggle: 'Ctrl+Shift+Space',
  screen: 'Ctrl+Shift+S',
  mic: 'Ctrl+Shift+M',
  privacy: 'Ctrl+Shift+P',
} as const;

export interface HotkeyStatus {
  toggle: boolean;
  screen: boolean;
  mic: boolean;
  privacy: boolean;
}

export interface SafeSettings {
  hasApiKey: boolean;
  keyMasked: string;
  model: string;
  encryptionAvailable: boolean;
  backgroundMaterial: 'acrylic' | 'mica';
  hotkeys: HotkeyStatus;
  captureProtection: CaptureProtectionState;
  privacyLocked: boolean;
}

export interface CaptureProtectionState {
  enabled: boolean;
  applied: boolean;
  support: 'supported' | 'limited' | 'unsupported' | 'unknown';
  error?: string;
}

export interface UpdateSettingsPayload {
  apiKey?: string;
  clearApiKey?: boolean;
  model?: string;
  backgroundMaterial?: 'acrylic' | 'mica';
  captureProtection?: boolean;
}

export interface ScreenshotResult {
  base64: string;
  dataUrl: string;
  mimeType: 'image/jpeg';
  displayLabel: string;
  width: number;
  height: number;
}

export interface AudioAttachment {
  base64: string;
  mimeType: string;
  durationMs: number;
}

export interface InlineMediaInput {
  mimeType: string;
  data: string; // raw base64 without data: prefix
}

export interface ChatTurnInput {
  role: 'user' | 'model';
  text?: string;
  image?: InlineMediaInput;
  audio?: InlineMediaInput;
}

export interface StreamRequest {
  requestId: string;
  history: ChatTurnInput[];
  prompt?: string;
  image?: InlineMediaInput;
  audio?: InlineMediaInput;
  systemInstruction?: string;
}

export type StreamErrorCode =
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'rate_limited'
  | 'network_error'
  | 'bad_request'
  | 'server_error'
  | 'aborted'
  | 'unknown';

export interface AppError {
  code: StreamErrorCode | 'capture_error' | 'mic_error' | 'storage_error';
  message: string;
  hint?: string;
}

export interface StreamChunkEvent {
  requestId: string;
  delta: string;
}

export interface StreamDoneEvent {
  requestId: string;
  finishReason?: string;
}

export interface StreamErrorEvent {
  requestId: string;
  error: AppError;
}

export type WindowAction = 'hide' | 'minimize' | 'pin-toggle' | 'privacy-lock' | 'privacy-unlock' | 'quit';

export interface OverlayAPI {
  // Window & app status
  setStatus: (status: AppStatus) => void;
  windowAction: (action: WindowAction) => Promise<boolean>;
  getSettings: () => Promise<SafeSettings>;
  updateSettings: (payload: UpdateSettingsPayload) => Promise<SafeSettings>;
  openExternal: (url: string) => Promise<void>;
  openMicSettings: () => Promise<void>;

  // Capture
  captureScreen: () => Promise<{ ok: true; data: ScreenshotResult } | { ok: false; error: AppError }>;

  // Gemini SSE Streaming (key never leaves main process)
  startStream: (req: StreamRequest) => Promise<void>;
  cancelStream: (requestId: string) => Promise<void>;

  // Event subscriptions from main process
  onStreamChunk: (cb: (event: StreamChunkEvent) => void) => () => void;
  onStreamDone: (cb: (event: StreamDoneEvent) => void) => () => void;
  onStreamError: (cb: (event: StreamErrorEvent) => void) => () => void;
  onHotkeyReadScreen: (cb: (result: { ok: true; data: ScreenshotResult } | { ok: false; error: AppError }) => void) => () => void;
  onHotkeyToggleMic: (cb: () => void) => () => void;
  onOpenSettings: (cb: () => void) => () => void;
  onStatusChanged: (cb: (status: AppStatus) => void) => () => void;
  onWindowVisibility: (cb: (visible: boolean) => void) => () => void;
  onPrivacyLockChanged: (cb: (locked: boolean) => void) => () => void;
}
