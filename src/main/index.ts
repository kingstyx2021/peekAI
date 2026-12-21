import { app, ipcMain, shell } from 'electron';
import {
  AppStatus,
  StreamRequest,
  UpdateSettingsPayload,
  WindowAction,
} from '../shared/types';
import { cancelAllGeminiStreams, cancelGeminiStream, streamGeminiResponse } from './gemini';
import { applyCaptureProtection } from './captureProtection';
import { registerGlobalHotkeys, unregisterGlobalHotkeys } from './hotkeys';
import { captureActiveMonitor } from './screenCapture';
import { getCaptureProtectionEnabled, getPrivacyLocked, getSafeSettings, setHotkeyStatus, updateSettings } from './secretStore';
import { createTray, destroyTray, updateTrayState } from './tray';
import {
  applyBackgroundMaterial,
  createOverlayWindow,
  getMainWindow,
  hideOverlayWindow,
  setAppQuitting,
  setOverlayPrivacyLocked,
  showOverlayWindow,
  toggleOverlayWindow,
  toggleWindowPin,
  withOverlayHidden,
} from './window';

// Enforce single instance so global shortcuts don't conflict
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let currentVisible = true;
let currentStatus: AppStatus = 'idle';
let readScreenBusy = false;
let privacyRevision = 0;

function broadcastStatus(status: AppStatus): void {
  currentStatus = status;
  updateTrayState(currentVisible, currentStatus);
  const win = getMainWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send('status:changed', status);
  }
}

async function runReadScreenFlow(sendToRendererEvent: boolean) {
  if (getPrivacyLocked() || readScreenBusy) {
    return { ok: false as const, error: { code: 'capture_error' as const, message: getPrivacyLocked() ? 'PeekAI is privacy-locked. Unlock it before capturing.' : 'A screen capture is already in progress.' } };
  }
  readScreenBusy = true;
  const revision = privacyRevision;
  broadcastStatus('capturing');
  let result: Awaited<ReturnType<typeof captureActiveMonitor>>;
  try {
    result = await withOverlayHidden(() => captureActiveMonitor());
  } catch (error) {
    result = { ok: false, error: { code: 'capture_error', message: error instanceof Error ? error.message : 'Screen capture failed.' } };
  } finally {
    readScreenBusy = false;
  }
  if (getPrivacyLocked() || privacyRevision !== revision) {
    return { ok: false as const, error: { code: 'capture_error' as const, message: 'Capture discarded because PeekAI was privacy-locked.' } };
  }
  broadcastStatus(result.ok ? 'idle' : 'error');

  if (sendToRendererEvent) {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('hotkey:read-screen', result);
    }
  }
  return result;
}

function applyPrivacyLock(locked: boolean): boolean {
  if (locked) privacyRevision++;
  try {
    setOverlayPrivacyLocked(locked);
  } finally {
    const active = getPrivacyLocked();
    if (active) {
      cancelAllGeminiStreams();
      broadcastStatus('idle');
    }
    const win = getMainWindow();
    win?.webContents.send('privacy:locked', active);
    updateTrayState(Boolean(win?.isVisible()));
  }
  return getPrivacyLocked();
}

function togglePrivacyLock(): void {
  try {
    applyPrivacyLock(!getPrivacyLocked());
  } catch {
    console.error('PeekAI could not persist the privacy lock preference.');
  }
}

function triggerOpenSettings(): void {
  const win = showOverlayWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send('ui:open-settings');
  }
}

function triggerToggleMic(): void {
  const win = showOverlayWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send('hotkey:toggle-mic');
  }
}

function registerIpcHandlers(): void {
  ipcMain.on('status:set', (_event, status: AppStatus) => {
    currentStatus = status;
    updateTrayState(currentVisible, status);
  });

  ipcMain.handle('window:action', (_event, action: WindowAction) => {
    const win = getMainWindow();
    switch (action) {
      case 'hide':
        hideOverlayWindow();
        return true;
      case 'minimize':
        win?.minimize();
        return true;
      case 'pin-toggle':
        return toggleWindowPin();
      case 'privacy-lock':
      case 'privacy-unlock':
        return applyPrivacyLock(action === 'privacy-lock');
      case 'quit':
        setAppQuitting(true);
        app.quit();
        return true;
      default:
        return false;
    }
  });

  ipcMain.handle('settings:get', () => getSafeSettings());

  ipcMain.handle('settings:update', (_event, payload: UpdateSettingsPayload) => {
    updateSettings(payload);
    const win = getMainWindow();
    if (win) applyCaptureProtection(win, getCaptureProtectionEnabled());
    if (payload.backgroundMaterial) {
      applyBackgroundMaterial(payload.backgroundMaterial);
    }
    return getSafeSettings();
  });

  ipcMain.handle('shell:open-external', async (_event, url: string) => {
    if (typeof url !== 'string') return;
    if (url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('shell:open-mic-settings', async () => {
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:privacy-microphone');
    }
  });

  ipcMain.handle('capture:screen', async () => {
    return runReadScreenFlow(false);
  });

  ipcMain.handle('gemini:stream', async (event, req: StreamRequest) => {
    const sender = event.sender;
    if (getPrivacyLocked()) {
      sender.send('gemini:error', { requestId: req.requestId, error: { code: 'bad_request', message: 'PeekAI is privacy-locked. Unlock it before sending.' } });
      return;
    }
    broadcastStatus('streaming');

    await streamGeminiResponse(req, {
      onChunk: (delta) => {
        if (!sender.isDestroyed()) {
          sender.send('gemini:chunk', { requestId: req.requestId, delta });
        }
      },
      onDone: (finishReason) => {
        if (!sender.isDestroyed()) {
          sender.send('gemini:done', { requestId: req.requestId, finishReason });
        }
        broadcastStatus('idle');
      },
      onError: (error) => {
        if (!sender.isDestroyed()) {
          sender.send('gemini:error', { requestId: req.requestId, error });
        }
        broadcastStatus(error.code === 'aborted' ? 'idle' : 'error');
      },
    });
  });

  ipcMain.handle('gemini:cancel', (_event, requestId: string) => {
    cancelGeminiStream(requestId);
    broadcastStatus('idle');
  });
}

app.on('second-instance', () => {
  showOverlayWindow();
});

app.whenReady().then(() => {
  if (!gotLock) return;

  if (process.platform === 'darwin') app.setActivationPolicy('accessory');

  registerIpcHandlers();

  createOverlayWindow((visible) => {
    currentVisible = visible;
    updateTrayState(visible);
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('window:visibility', visible);
    }
  });

  const hotkeys = registerGlobalHotkeys({
    onToggleWindow: toggleOverlayWindow,
    onReadScreen: () => {
      void runReadScreenFlow(true);
    },
    onToggleMic: triggerToggleMic,
    onTogglePrivacyLock: togglePrivacyLock,
  });
  setHotkeyStatus(hotkeys);

  createTray({
    onToggleWindow: toggleOverlayWindow,
    onReadScreen: () => {
      void runReadScreenFlow(true);
    },
    onOpenSettings: triggerOpenSettings,
    onTogglePrivacyLock: togglePrivacyLock,
    onQuit: () => {
      setAppQuitting(true);
      app.quit();
    },
  });
});

app.on('before-quit', () => {
  setAppQuitting(true);
  cancelAllGeminiStreams();
  unregisterGlobalHotkeys();
  destroyTray();
});

app.on('window-all-closed', () => {
  // Stay alive in the system tray on Windows unless explicitly quit
  if (process.platform !== 'win32') {
    app.quit();
  }
});
