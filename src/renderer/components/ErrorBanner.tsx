import { AlertCircle, KeyRound, MicOff, WifiOff, X } from 'lucide-react';
import type { AppError } from '../../shared/types';

interface ErrorBannerProps {
  error: AppError;
  onDismiss: () => void;
  onOpenSettings: () => void;
  onOpenMicSettings: () => void;
}

export function ErrorBanner({
  error,
  onDismiss,
  onOpenSettings,
  onOpenMicSettings,
}: ErrorBannerProps) {
  const Icon =
    error.code === 'mic_error'
      ? MicOff
      : error.code === 'missing_api_key' || error.code === 'invalid_api_key'
        ? KeyRound
        : error.code === 'network_error'
          ? WifiOff
          : AlertCircle;

  const showSettingsBtn =
    error.code === 'missing_api_key' ||
    error.code === 'invalid_api_key' ||
    error.code === 'rate_limited' ||
    error.code === 'bad_request';

  const showMicSettingsBtn = error.code === 'mic_error';

  return (
    <div className="error-banner" role="alert">
      <div className="error-banner-icon">
        <Icon size={15} />
      </div>
      <div className="error-banner-body">
        <p className="error-banner-message">{error.message}</p>
        {error.hint && <p className="error-banner-hint">{error.hint}</p>}
        {(showSettingsBtn || showMicSettingsBtn) && (
          <div className="error-banner-actions">
            {showSettingsBtn && (
              <button type="button" className="banner-action-btn" onClick={onOpenSettings}>
                Open Settings
              </button>
            )}
            {showMicSettingsBtn && (
              <button type="button" className="banner-action-btn" onClick={onOpenMicSettings}>
                Windows Mic Settings
              </button>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        className="icon-btn error-dismiss"
        onClick={onDismiss}
        aria-label="Dismiss error"
      >
        <X size={13} />
      </button>
    </div>
  );
}
