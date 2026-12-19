import { desktopCapturer, screen } from 'electron';
import { AppError, ScreenshotResult } from '../shared/types';

const MAX_CAPTURE_WIDTH = 1920;
const JPEG_QUALITY = 82;

export async function captureActiveMonitor(): Promise<
  { ok: true; data: ScreenshotResult } | { ok: false; error: AppError }
> {
  try {
    const cursor = screen.getCursorScreenPoint();
    const targetDisplay = screen.getDisplayNearestPoint(cursor);
    const displays = screen.getAllDisplays();
    const targetIndex = Math.max(
      0,
      displays.findIndex((d) => d.id === targetDisplay.id)
    );

    const scaleFactor = targetDisplay.scaleFactor || 1;
    const rawWidth = Math.round(targetDisplay.bounds.width * scaleFactor);
    const rawHeight = Math.round(targetDisplay.bounds.height * scaleFactor);

    let thumbWidth = rawWidth;
    let thumbHeight = rawHeight;
    if (rawWidth > MAX_CAPTURE_WIDTH) {
      const ratio = MAX_CAPTURE_WIDTH / rawWidth;
      thumbWidth = MAX_CAPTURE_WIDTH;
      thumbHeight = Math.round(rawHeight * ratio);
    }

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: thumbWidth, height: thumbHeight },
      fetchWindowIcons: false,
    });

    if (sources.length === 0) {
      return {
        ok: false,
        error: {
          code: 'capture_error',
          message: 'No display sources were returned by Windows.',
          hint: 'Make sure a display is active and try again.',
        },
      };
    }

    const targetId = String(targetDisplay.id);
    const matched =
      sources.find((s) => s.display_id === targetId) ??
      sources[targetIndex] ??
      sources[0];

    const jpegBuffer = matched.thumbnail.toJPEG(JPEG_QUALITY);
    if (!jpegBuffer || jpegBuffer.length === 0) {
      return {
        ok: false,
        error: {
          code: 'capture_error',
          message: 'Captured screenshot was empty.',
          hint: 'Try again or check if the active app blocks screen capture (DRM).',
        },
      };
    }

    const size = matched.thumbnail.getSize();
    const base64 = jpegBuffer.toString('base64');
    const displayLabel =
      displays.length > 1 ? `Display ${targetIndex + 1}` : 'Primary Display';

    return {
      ok: true,
      data: {
        base64,
        dataUrl: `data:image/jpeg;base64,${base64}`,
        mimeType: 'image/jpeg',
        displayLabel,
        width: size.width,
        height: size.height,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to capture screen.';
    return {
      ok: false,
      error: {
        code: 'capture_error',
        message: `Screen capture failed: ${message}`,
        hint: 'Check Windows display permissions or try pressing Ctrl+Shift+S again.',
      },
    };
  }
}
