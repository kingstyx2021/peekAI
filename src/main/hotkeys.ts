import { globalShortcut } from 'electron';
import { HOTKEYS, HotkeyStatus } from '../shared/types';

export interface HotkeyHandlers {
  onToggleWindow: () => void;
  onReadScreen: () => void;
  onToggleMic: () => void;
}

export function registerGlobalHotkeys(handlers: HotkeyHandlers): HotkeyStatus {
  globalShortcut.unregisterAll();

  const toggle = globalShortcut.register(HOTKEYS.TOGGLE_WINDOW, handlers.onToggleWindow);
  const screen = globalShortcut.register(HOTKEYS.READ_SCREEN, handlers.onReadScreen);
  const mic = globalShortcut.register(HOTKEYS.TOGGLE_MIC, handlers.onToggleMic);

  return { toggle, screen, mic };
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll();
}
