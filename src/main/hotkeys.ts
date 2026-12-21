import { globalShortcut } from 'electron';
import { HOTKEYS, HotkeyStatus } from '../shared/types';

export interface HotkeyHandlers {
  onToggleWindow: () => void;
  onReadScreen: () => void;
  onToggleMic: () => void;
  onTogglePrivacyLock: () => void;
}

export function registerGlobalHotkeys(handlers: HotkeyHandlers): HotkeyStatus {
  globalShortcut.unregisterAll();

  const toggle = globalShortcut.register(HOTKEYS.TOGGLE_WINDOW, handlers.onToggleWindow);
  const screen = globalShortcut.register(HOTKEYS.READ_SCREEN, handlers.onReadScreen);
  const mic = globalShortcut.register(HOTKEYS.TOGGLE_MIC, handlers.onToggleMic);
  const privacy = globalShortcut.register(HOTKEYS.PRIVACY_LOCK, handlers.onTogglePrivacyLock);

  return { toggle, screen, mic, privacy };
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll();
}
