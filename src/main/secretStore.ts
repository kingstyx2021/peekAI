import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { AVAILABLE_MODELS, DEFAULT_MODEL, HotkeyStatus, SafeSettings, UpdateSettingsPayload } from '../shared/types';
import { getCaptureProtectionState } from './captureProtection';

interface StoredConfig {
  encryptedApiKey?: string; // base64 of safeStorage DPAPI buffer
  model: string;
  backgroundMaterial: 'acrylic' | 'mica';
  captureProtection: boolean;
  privacyLocked: boolean;
}

const DEFAULT_CONFIG: StoredConfig = {
  model: DEFAULT_MODEL,
  backgroundMaterial: 'acrylic',
  captureProtection: true,
  privacyLocked: false,
};

let inMemoryApiKey: string | null = null;
let cachedConfig: StoredConfig | null = null;
let hotkeyStatus: HotkeyStatus = { toggle: false, screen: false, mic: false, privacy: false };

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadConfig(): StoredConfig {
  if (cachedConfig) return cachedConfig;

  try {
    const filePath = getConfigPath();
    if (!fs.existsSync(filePath)) {
      cachedConfig = { ...DEFAULT_CONFIG };
      return cachedConfig;
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoredConfig>;

    const model =
      typeof parsed.model === 'string' && parsed.model.trim().length > 0
        ? parsed.model.trim()
        : DEFAULT_MODEL;

    const backgroundMaterial = parsed.backgroundMaterial === 'mica' ? 'mica' : 'acrylic';

    cachedConfig = {
      encryptedApiKey: typeof parsed.encryptedApiKey === 'string' ? parsed.encryptedApiKey : undefined,
      model,
      backgroundMaterial,
      captureProtection: parsed.captureProtection !== false,
      privacyLocked: parsed.privacyLocked === true,
    };
    return cachedConfig;
  } catch {
    cachedConfig = { ...DEFAULT_CONFIG };
    return cachedConfig;
  }
}

function saveConfig(config: StoredConfig): void {
  const filePath = getConfigPath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
  cachedConfig = config;
}

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `••••${key.slice(-4)}`;
}

export function setHotkeyStatus(status: HotkeyStatus): void {
  hotkeyStatus = status;
}

export function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

/**
 * Returns the decrypted API key strictly inside the main process.
 * Never send the return value of this function over IPC.
 */
export function getDecryptedApiKey(): string | null {
  if (inMemoryApiKey) return inMemoryApiKey;

  const config = loadConfig();
  if (!config.encryptedApiKey) return null;
  if (!isEncryptionAvailable()) return null;

  try {
    const buffer = Buffer.from(config.encryptedApiKey, 'base64');
    const decrypted = safeStorage.decryptString(buffer);
    inMemoryApiKey = decrypted;
    return decrypted;
  } catch {
    return null;
  }
}

export function getActiveModel(): string {
  const config = loadConfig();
  return config.model || DEFAULT_MODEL;
}

export function getBackgroundMaterial(): 'acrylic' | 'mica' {
  const config = loadConfig();
  return config.backgroundMaterial;
}

export function getCaptureProtectionEnabled(): boolean {
  return loadConfig().captureProtection;
}

export function getPrivacyLocked(): boolean {
  return loadConfig().privacyLocked;
}

export function setPrivacyLocked(locked: boolean): void {
  const next = { ...loadConfig(), privacyLocked: locked };
  if (locked) cachedConfig = next;
  saveConfig(next);
}

export function getSafeSettings(): SafeSettings {
  const config = loadConfig();
  const key = getDecryptedApiKey();
  const encryptionAvailable = isEncryptionAvailable();

  return {
    hasApiKey: Boolean(key && key.length > 0),
    keyMasked: key ? maskKey(key) : '',
    model: config.model || AVAILABLE_MODELS[0].id,
    encryptionAvailable,
    backgroundMaterial: config.backgroundMaterial,
    hotkeys: hotkeyStatus,
    captureProtection: getCaptureProtectionState(),
    privacyLocked: getPrivacyLocked(),
  };
}

export function updateSettings(payload: UpdateSettingsPayload): SafeSettings {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('Settings must be an object.');
  }
  if (payload.captureProtection !== undefined && typeof payload.captureProtection !== 'boolean') {
    throw new TypeError('Capture exclusion must be on or off.');
  }
  const current = { ...loadConfig() };

  if (payload.clearApiKey) {
    current.encryptedApiKey = undefined;
    inMemoryApiKey = null;
  } else if (typeof payload.apiKey === 'string') {
    const trimmed = payload.apiKey.trim();
    if (trimmed.length === 0) {
      current.encryptedApiKey = undefined;
      inMemoryApiKey = null;
    } else {
      inMemoryApiKey = trimmed;
      if (isEncryptionAvailable()) {
        // Encrypted via Windows DPAPI (Electron safeStorage) — never plaintext.
        const encrypted = safeStorage.encryptString(trimmed);
        current.encryptedApiKey = encrypted.toString('base64');
      } else {
        // Refuse to write plaintext key to disk.
        current.encryptedApiKey = undefined;
      }
    }
  }

  if (typeof payload.model === 'string' && payload.model.trim().length > 0) {
    current.model = payload.model.trim();
  }

  if (payload.backgroundMaterial === 'acrylic' || payload.backgroundMaterial === 'mica') {
    current.backgroundMaterial = payload.backgroundMaterial;
  }

  if (typeof payload.captureProtection === 'boolean') {
    current.captureProtection = payload.captureProtection;
  }

  saveConfig(current);
  return getSafeSettings();
}
