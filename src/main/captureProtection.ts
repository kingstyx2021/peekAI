import type { BrowserWindow } from 'electron';
import { release } from 'node:os';
import type { CaptureProtectionState } from '../shared/types';

export function getCaptureProtectionSupport(
  platform: NodeJS.Platform = process.platform,
  osRelease = release()
): CaptureProtectionState['support'] {
  if (platform === 'darwin') return 'limited';
  if (platform !== 'win32') return 'unsupported';
  const [major, , build] = osRelease.split('.').map(Number);
  return major >= 10 && build >= 19041 ? 'supported' : 'limited';
}

let state: CaptureProtectionState = {
  enabled: true,
  applied: false,
  support: getCaptureProtectionSupport(),
};

export function getCaptureProtectionState(): CaptureProtectionState {
  return { ...state };
}

export function applyCaptureProtection(win: BrowserWindow, enabled: boolean): CaptureProtectionState {
  state = { enabled, applied: false, support: getCaptureProtectionSupport() };
  if (state.support === 'unsupported') return getCaptureProtectionState();

  try {
    win.setContentProtection(enabled);
    state.applied = win.isContentProtected();
    if (state.applied !== enabled) {
      state.error = 'The system did not apply the capture setting. Hide PeekAI before sharing.';
    }
  } catch {
    state.error = 'The capture setting could not be applied. Hide PeekAI before sharing.';
  }
  return getCaptureProtectionState();
}
