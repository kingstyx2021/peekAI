import type { CaptureProtectionState } from './types';

export function describeCaptureProtection(state: CaptureProtectionState) {
  if (state.error) {
    return { label: 'Capture setting failed', detail: state.error, tone: 'warn' } as const;
  }
  if (state.support === 'unknown') {
    return { label: 'Checking capture privacy', detail: 'Checking system support…', tone: 'muted' } as const;
  }
  if (!state.enabled) {
    return {
      label: 'Capture exclusion off',
      detail: 'PeekAI can appear in screen shares, screenshots and recordings.',
      tone: 'muted',
    } as const;
  }
  if (state.support === 'unsupported') {
    return {
      label: 'Capture exclusion unavailable',
      detail: 'This system cannot exclude PeekAI. Share a specific application window, or hide PeekAI before sharing or recording.',
      tone: 'warn',
    } as const;
  }
  if (!state.applied) {
    return { label: 'Capture exclusion pending', detail: 'The capture setting has not been applied yet.', tone: 'warn' } as const;
  }
  if (state.support === 'limited') {
    return {
      label: 'Capture exclusion limited',
      detail: 'Some capture tools can still show PeekAI. Modern macOS screen sharing can ignore this setting; older Windows may show a black rectangle. Share a specific application window or hide PeekAI for reliable privacy.',
      tone: 'warn',
    } as const;
  }
  return {
    label: 'Capture exclusion on',
    detail: 'PeekAI requests exclusion from compatible screen shares and recordings. Check your sharing preview before relying on it; capture tools may differ.',
    tone: 'ok',
  } as const;
}
