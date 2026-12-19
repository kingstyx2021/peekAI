import type { OverlayAPI } from '../shared/types';

declare global {
  interface Window {
    overlayAPI: OverlayAPI;
  }
}

export {};
