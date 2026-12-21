import { app, BrowserWindow, screen, session } from 'electron';
import path from 'node:path';
import { getBackgroundMaterial, getCaptureProtectionEnabled, getPrivacyLocked, setPrivacyLocked } from './secretStore';
import { applyCaptureProtection } from './captureProtection';

const isDev = process.env.NODE_ENV === 'development' || Boolean(process.env.VITE_DEV_SERVER_URL);

let mainWindow: BrowserWindow | null = null;
let isPinned = true;
let isQuitting = false;
let permissionsConfigured = false;
let visibilityRevision = 0;
let captureInProgress = false;

export function setAppQuitting(value: boolean): void {
  isQuitting = value;
}

export function getMainWindow(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  return null;
}

export function isWindowPinned(): boolean {
  return isPinned;
}

export function toggleWindowPin(): boolean {
  const win = getMainWindow();
  isPinned = !isPinned;
  if (win) {
    win.setAlwaysOnTop(isPinned, isPinned ? 'floating' : 'normal');
  }
  return isPinned;
}

export function applyBackgroundMaterial(material: 'acrylic' | 'mica'): void {
  const win = getMainWindow();
  if (!win || process.platform !== 'win32') return;
  try {
    win.setBackgroundMaterial(material);
  } catch {
    // Older Windows builds may ignore backgroundMaterial
  }
}

function configureSessionPermissionsAndCSP(): void {
  if (permissionsConfigured) return;
  permissionsConfigured = true;

  const ses = session.defaultSession;

  // Allow microphone ('media') for our overlay window only; deny unrelated permissions
  ses.setPermissionCheckHandler((webContents, permission) => {
    if (!webContents || webContents.isDestroyed()) return false;
    const win = getMainWindow();
    if (!win || webContents.id !== win.webContents.id) return false;
    return permission === 'media' || permission === 'clipboard-sanitized-write';
  });

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const win = getMainWindow();
    const isOurWindow = Boolean(win && !win.isDestroyed() && webContents.id === win.webContents.id);
    if (isOurWindow && (permission === 'media' || permission === 'clipboard-sanitized-write')) {
      callback(true);
      return;
    }
    callback(false);
  });

  // Strict CSP in production; allow Vite HMR in development
  ses.webRequest.onHeadersReceived((details, callback) => {
    const csp = isDev
      ? "default-src 'self' http://localhost:5173; script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:5173; style-src 'self' 'unsafe-inline' http://localhost:5173; img-src 'self' data: blob: http://localhost:5173; media-src 'self' blob: data:; connect-src 'self' http://localhost:5173 ws://localhost:5173;"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'none';";

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

function getInitialBounds() {
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { x, y, width, height } = display.workArea;
  const winWidth = 430;
  const winHeight = 620;
  const margin = 20;

  return {
    width: winWidth,
    height: winHeight,
    x: Math.round(x + width - winWidth - margin),
    y: Math.round(y + Math.max(margin, Math.min(height - winHeight - margin, 60))),
  };
}

export function createOverlayWindow(onVisibilityChange: (visible: boolean) => void): BrowserWindow {
  configureSessionPermissionsAndCSP();

  const bounds = getInitialBounds();
  const preloadPath = path.join(__dirname, '../preload/index.js');
  const material = getBackgroundMaterial();

  const win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 340,
    minHeight: 420,
    frame: false,
    show: false,
    resizable: true,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    hiddenInMissionControl: true,
    roundedCorners: true,
    backgroundColor: '#00000000',
    ...(process.platform === 'win32' ? { backgroundMaterial: material } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
      spellcheck: false,
    },
  });

  applyCaptureProtection(win, getCaptureProtectionEnabled());
  if (process.platform === 'darwin') {
    win.excludedFromShownWindowsMenu = true;
  }

  // Ensure floating always-on-top level
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Deny unexpected popup windows
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Hide to tray instead of destroying on close unless quitting
  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hideOverlayWindow();
    }
  });

  win.on('show', () => {
    if (getPrivacyLocked() || captureInProgress) {
      win.hide();
      return;
    }
    applyCaptureProtection(win, getCaptureProtectionEnabled());
    win.setAlwaysOnTop(isPinned, isPinned ? 'floating' : 'normal');
    onVisibilityChange(true);
  });

  win.on('hide', () => {
    onVisibilityChange(false);
  });

  win.once('ready-to-show', () => {
    showOverlayWindow();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist/renderer/index.html'));
  }

  mainWindow = win;
  return win;
}

export function showOverlayWindow(): BrowserWindow | null {
  const win = getMainWindow();
  if (!win || getPrivacyLocked() || captureInProgress) return null;
  applyCaptureProtection(win, getCaptureProtectionEnabled());
  if (win.isMinimized()) win.restore();
  win.show();
  win.setAlwaysOnTop(isPinned, isPinned ? 'floating' : 'normal');
  win.focus();
  return win;
}

export function hideOverlayWindow(): void {
  visibilityRevision++;
  const win = getMainWindow();
  if (win && win.isVisible()) {
    win.hide();
  }
}

export function setOverlayPrivacyLocked(locked: boolean): void {
  hideOverlayWindow();
  setPrivacyLocked(locked);
  if (!locked) showOverlayWindow();
}

export function toggleOverlayWindow(): void {
  const win = getMainWindow();
  if (!win) return;
  if (win.isVisible() && win.isFocused()) {
    win.hide();
  } else {
    showOverlayWindow();
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withOverlayHidden<T>(fn: () => Promise<T>): Promise<T> {
  if (getPrivacyLocked()) throw new Error('PeekAI is privacy-locked. Unlock it before capturing.');
  if (captureInProgress) throw new Error('A screen capture is already in progress.');
  const win = getMainWindow();
  const wasVisible = Boolean(win && win.isVisible());
  const revision = visibilityRevision;
  captureInProgress = true;

  try {
    if (win && wasVisible) {
      win.hide();
      // Let the compositor remove the overlay before reading the display.
      await delay(180);
    }
    return await fn();
  } finally {
    captureInProgress = false;
    if (wasVisible && visibilityRevision === revision && !getPrivacyLocked()) {
      showOverlayWindow();
    }
  }
}
