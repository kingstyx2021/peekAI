import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppError,
  AppStatus,
  OverlayAPI,
  SafeSettings,
  ScreenshotResult,
  StreamChunkEvent,
  StreamDoneEvent,
  StreamErrorEvent,
  StreamRequest,
  UpdateSettingsPayload,
  WindowAction,
} from '../shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => {
    cb(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

function subscribeVoid(channel: string, cb: () => void): () => void {
  const listener = () => {
    cb();
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: OverlayAPI = {
  setStatus: (status: AppStatus) => {
    ipcRenderer.send('status:set', status);
  },

  windowAction: (action: WindowAction) => {
    return ipcRenderer.invoke('window:action', action) as Promise<boolean>;
  },

  getSettings: () => {
    return ipcRenderer.invoke('settings:get') as Promise<SafeSettings>;
  },

  updateSettings: (payload: UpdateSettingsPayload) => {
    return ipcRenderer.invoke('settings:update', payload) as Promise<SafeSettings>;
  },

  openExternal: (url: string) => {
    return ipcRenderer.invoke('shell:open-external', url) as Promise<void>;
  },

  openMicSettings: () => {
    return ipcRenderer.invoke('shell:open-mic-settings') as Promise<void>;
  },

  captureScreen: () => {
    return ipcRenderer.invoke('capture:screen') as Promise<
      { ok: true; data: ScreenshotResult } | { ok: false; error: AppError }
    >;
  },

  startStream: (req: StreamRequest) => {
    return ipcRenderer.invoke('gemini:stream', req) as Promise<void>;
  },

  cancelStream: (requestId: string) => {
    return ipcRenderer.invoke('gemini:cancel', requestId) as Promise<void>;
  },

  onStreamChunk: (cb: (event: StreamChunkEvent) => void) =>
    subscribe<StreamChunkEvent>('gemini:chunk', cb),

  onStreamDone: (cb: (event: StreamDoneEvent) => void) =>
    subscribe<StreamDoneEvent>('gemini:done', cb),

  onStreamError: (cb: (event: StreamErrorEvent) => void) =>
    subscribe<StreamErrorEvent>('gemini:error', cb),

  onHotkeyReadScreen: (
    cb: (result: { ok: true; data: ScreenshotResult } | { ok: false; error: AppError }) => void
  ) => subscribe('hotkey:read-screen', cb),

  onHotkeyToggleMic: (cb: () => void) => subscribeVoid('hotkey:toggle-mic', cb),

  onOpenSettings: (cb: () => void) => subscribeVoid('ui:open-settings', cb),

  onStatusChanged: (cb: (status: AppStatus) => void) => subscribe<AppStatus>('status:changed', cb),

  onWindowVisibility: (cb: (visible: boolean) => void) =>
    subscribe<boolean>('window:visibility', cb),
  onPrivacyLockChanged: (cb: (locked: boolean) => void) =>
    subscribe<boolean>('privacy:locked', cb),
};

contextBridge.exposeInMainWorld('overlayAPI', api);
