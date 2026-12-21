import { app, Menu, nativeImage, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { AppStatus, HOTKEY_LABELS } from '../shared/types';
import { getPrivacyLocked } from './secretStore';

export interface TrayCallbacks {
  onToggleWindow: () => void;
  onReadScreen: () => void;
  onOpenSettings: () => void;
  onQuit: () => void;
  onTogglePrivacyLock: () => void;
}

let tray: Tray | null = null;
let currentVisible = true;
let currentStatus: AppStatus = 'idle';

function createFallbackTrayIcon() {
  // Crisp 16x16 RGBA glowing diamond badge so the tray icon is always visible even without PNG asset
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - cy);
      const dist = dx + dy;
      const ring = Math.hypot(x - cx, y - cy);

      if (ring <= 7.0) {
        // Dark slate circular backdrop (BGRA on Windows Electron createFromBitmap)
        if (dist <= 3.6) {
          // Cyan/indigo luminous core
          const t = Math.min(1, dist / 3.6);
          const b = Math.round(255 - t * 30);
          const g = Math.round(212 - t * 90);
          const r = Math.round(96 + t * 40);
          buf[idx] = b;
          buf[idx + 1] = g;
          buf[idx + 2] = r;
          buf[idx + 3] = 255;
        } else {
          buf[idx] = 42; // B
          buf[idx + 1] = 24; // G
          buf[idx + 2] = 18; // R
          buf[idx + 3] = ring <= 6.2 ? 245 : 160;
        }
      }
    }
  }

  return nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 1 });
}

function loadTrayIcon() {
  const candidates = [
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.join(process.resourcesPath ?? '', 'icon.png'),
  ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) {
        return img.resize({ width: 16, height: 16, quality: 'best' });
      }
    }
  }

  return createFallbackTrayIcon();
}

const STATUS_LABEL: Record<AppStatus, string> = {
  idle: 'Ready',
  capturing: 'Capturing screen…',
  recording: 'Listening…',
  streaming: 'Streaming response…',
  error: 'Needs attention',
};

function rebuildMenu(callbacks: TrayCallbacks): void {
  if (!tray) return;
  const locked = getPrivacyLocked();

  const menu = Menu.buildFromTemplate([
    {
      label: `PeekAI — ${STATUS_LABEL[currentStatus]}`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: locked ? 'Unlock PeekAI' : 'Lock and Hide PeekAI',
      accelerator: HOTKEY_LABELS.privacy,
      click: callbacks.onTogglePrivacyLock,
    },
    {
      label: `${currentVisible ? 'Hide' : 'Show'} Overlay`,
      accelerator: HOTKEY_LABELS.toggle,
      click: callbacks.onToggleWindow,
      enabled: !locked,
    },
    {
      label: 'Read Screen',
      accelerator: HOTKEY_LABELS.screen,
      click: callbacks.onReadScreen,
      enabled: !locked,
    },
    {
      label: 'Settings',
      click: callbacks.onOpenSettings,
      enabled: !locked,
    },
    { type: 'separator' },
    {
      label: 'Quit PeekAI',
      click: callbacks.onQuit,
    },
  ]);

  tray.setContextMenu(menu);
  tray.setToolTip(locked ? 'PeekAI — privacy locked' : `PeekAI Overlay (${STATUS_LABEL[currentStatus]})`);
}

let savedCallbacks: TrayCallbacks | null = null;

export function createTray(callbacks: TrayCallbacks): Tray {
  savedCallbacks = callbacks;
  tray = new Tray(loadTrayIcon());
  tray.on('click', callbacks.onToggleWindow);
  rebuildMenu(callbacks);
  return tray;
}

export function updateTrayState(visible: boolean, status?: AppStatus): void {
  currentVisible = visible;
  if (status) currentStatus = status;
  if (savedCallbacks) {
    rebuildMenu(savedCallbacks);
  }
}

export function destroyTray(): void {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}
