import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppError, AudioAttachment } from '../../shared/types';

interface UseAudioRecorderResult {
  isRecording: boolean;
  elapsedMs: number;
  startRecording: () => Promise<boolean>;
  stopRecording: () => Promise<AudioAttachment | null>;
  cancelRecording: () => void;
}

function getPreferredMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Failed to encode audio recording.'));
        return;
      }
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Audio read error.'));
    reader.readAsDataURL(blob);
  });
}

function mapMicError(err: unknown): AppError {
  const domErr = err as { name?: string; message?: string };
  const name = domErr?.name ?? '';
  const msg = domErr?.message ?? 'Unable to access microphone.';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      code: 'mic_error',
      message: 'Microphone access is blocked.',
      hint: 'Allow microphone access in Windows Settings → Privacy & security → Microphone (and enable "Let desktop apps access your microphone").',
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'mic_error',
      message: 'No microphone was detected.',
      hint: 'Connect a microphone or select a default input device in Windows Sound settings.',
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'mic_error',
      message: 'Microphone is busy or unavailable.',
      hint: 'Close other apps that may have exclusive access to your microphone and try again.',
    };
  }

  return {
    code: 'mic_error',
    message: `Microphone error: ${msg}`,
    hint: 'Check Windows Settings → Privacy & security → Microphone.',
  };
}

export function useAudioRecorder(onError: (error: AppError) => void): UseAudioRecorderResult {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const recordingGenerationRef = useRef(0);

  const cleanupStream = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      recordingGenerationRef.current++;
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupStream();
    };
  }, [cleanupStream]);

  const startRecording = useCallback(async (): Promise<boolean> => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      return true;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError({
        code: 'mic_error',
        message: 'Audio recording is not supported in this runtime.',
      });
      return false;
    }

    const generation = ++recordingGenerationRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (generation !== recordingGenerationRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }

      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;

      const mimeType = getPreferredMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        onError({
          code: 'mic_error',
          message: 'Recording stopped unexpectedly due to an audio error.',
          hint: 'Check your microphone connection and try again.',
        });
        cleanupStream();
        setIsRecording(false);
        setElapsedMs(0);
      };

      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - startedAtRef.current);
      }, 150);

      recorder.start(200);
      return true;
    } catch (err) {
      if (generation !== recordingGenerationRef.current) return false;
      cleanupStream();
      setIsRecording(false);
      setElapsedMs(0);
      onError(mapMicError(err));
      return false;
    }
  }, [cleanupStream, onError]);

  const stopRecording = useCallback(async (): Promise<AudioAttachment | null> => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupStream();
      setIsRecording(false);
      setElapsedMs(0);
      return null;
    }

    const durationMs = Date.now() - startedAtRef.current;
    const rawMimeType = recorder.mimeType || 'audio/webm;codecs=opus';
    // Gemini inline_data prefers clean base MIME type (audio/webm or audio/ogg)
    const normalizedMime = rawMimeType.split(';')[0] || 'audio/webm';

    const blob = await new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => {
        if (cancelledRef.current || chunksRef.current.length === 0) {
          resolve(null);
          return;
        }
        resolve(new Blob(chunksRef.current, { type: rawMimeType }));
      };
      try {
        recorder.stop();
      } catch {
        resolve(null);
      }
    });

    cleanupStream();
    setIsRecording(false);
    setElapsedMs(0);
    chunksRef.current = [];

    if (!blob || blob.size < 256) {
      onError({
        code: 'mic_error',
        message: 'Recording was too short to send.',
        hint: 'Hold or leave the microphone active while speaking, then press Ctrl+Shift+M again.',
      });
      return null;
    }

    try {
      const base64 = await blobToBase64(blob);
      return {
        base64,
        mimeType: normalizedMime,
        durationMs,
      };
    } catch (err) {
      onError({
        code: 'mic_error',
        message: err instanceof Error ? err.message : 'Failed to process recorded audio.',
      });
      return null;
    }
  }, [cleanupStream, onError]);

  const cancelRecording = useCallback(() => {
    recordingGenerationRef.current++;
    cancelledRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    cleanupStream();
    chunksRef.current = [];
    setIsRecording(false);
    setElapsedMs(0);
  }, [cleanupStream]);

  return useMemo(
    () => ({
      isRecording,
      elapsedMs,
      startRecording,
      stopRecording,
      cancelRecording,
    }),
    [isRecording, elapsedMs, startRecording, stopRecording, cancelRecording]
  );
}
