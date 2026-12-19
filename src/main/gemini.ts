import { AppError, ChatTurnInput, StreamRequest } from '../shared/types';
import { getActiveModel, getDecryptedApiKey } from './secretStore';

interface GeminiPart {
  text?: string;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiPayload {
  system_instruction?: {
    parts: GeminiPart[];
  };
  contents: GeminiContent[];
  generationConfig?: {
    temperature?: number;
  };
}

interface StreamCallbacks {
  onChunk: (delta: string) => void;
  onDone: (finishReason?: string) => void;
  onError: (error: AppError) => void;
}

const DEFAULT_SYSTEM_INSTRUCTION = [
  'You are PeekAI, a concise, helpful desktop AI overlay assistant on Windows 11.',
  'You can see screenshots and hear direct voice audio when attached.',
  'Respond in clear Markdown with well-labeled fenced code blocks when sharing code.',
  'Be direct and scannable so answers read comfortably inside a compact floating panel.',
].join(' ');

const activeControllers = new Map<string, AbortController>();

function buildPartsFromTurn(turn: ChatTurnInput): GeminiPart[] {
  const parts: GeminiPart[] = [];
  if (turn.image) {
    parts.push({
      inline_data: {
        mime_type: turn.image.mimeType,
        data: turn.image.data,
      },
    });
  }
  if (turn.audio) {
    parts.push({
      inline_data: {
        mime_type: turn.audio.mimeType,
        data: turn.audio.data,
      },
    });
  }
  if (turn.text && turn.text.trim().length > 0) {
    parts.push({ text: turn.text.trim() });
  }
  return parts;
}

function buildRequestBody(req: StreamRequest): GeminiPayload {
  const contents: GeminiContent[] = [];

  // Include recent session history (limit inline media on older turns already stripped by renderer)
  for (const turn of req.history) {
    const parts = buildPartsFromTurn(turn);
    if (parts.length > 0) {
      contents.push({ role: turn.role, parts });
    }
  }

  // Current user turn
  const currentParts: GeminiPart[] = [];
  if (req.image) {
    currentParts.push({
      inline_data: {
        mime_type: req.image.mimeType,
        data: req.image.data,
      },
    });
  }
  if (req.audio) {
    currentParts.push({
      inline_data: {
        mime_type: req.audio.mimeType,
        data: req.audio.data,
      },
    });
  }

  const trimmedPrompt = req.prompt?.trim() ?? '';
  if (trimmedPrompt.length > 0) {
    currentParts.push({ text: trimmedPrompt });
  } else if (req.audio && req.image) {
    currentParts.push({
      text: 'Listen to the attached audio and look at the screenshot, then respond directly to what the user is asking.',
    });
  } else if (req.audio) {
    currentParts.push({
      text: 'Listen to the attached voice message and respond directly and concisely to what the user asked.',
    });
  } else if (req.image) {
    currentParts.push({
      text: 'Analyze what is on my screen and help me with anything relevant. Be concise.',
    });
  }

  if (currentParts.length > 0) {
    contents.push({ role: 'user', parts: currentParts });
  }

  return {
    system_instruction: {
      parts: [{ text: req.systemInstruction || DEFAULT_SYSTEM_INSTRUCTION }],
    },
    contents,
    generationConfig: {
      temperature: 0.7,
    },
  };
}

function extractApiErrorMessage(rawText: string): string {
  try {
    const parsed = JSON.parse(rawText) as { error?: { message?: string; status?: string } };
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // fall through
  }
  return rawText.slice(0, 240).trim();
}

function mapHttpError(status: number, rawBody: string, model: string): AppError {
  const detail = extractApiErrorMessage(rawBody);
  const lower = detail.toLowerCase();

  if (status === 401 || status === 403 || lower.includes('api key') || lower.includes('api_key_invalid')) {
    return {
      code: 'invalid_api_key',
      message: detail || 'Your Gemini API key was rejected.',
      hint: 'Open Settings to verify your API key is valid and active in Google AI Studio.',
    };
  }

  if (status === 429) {
    return {
      code: 'rate_limited',
      message: 'Rate limit reached for the Gemini API.',
      hint: `Wait a moment and retry, or switch from "${model}" to a faster model like gemini-3.5-flash-lite in Settings.`,
    };
  }

  if (status === 404) {
    return {
      code: 'bad_request',
      message: detail || `Model "${model}" was not found or is unavailable for this key.`,
      hint: 'Open Settings and choose another model (e.g., gemini-4-hydrogen or gemini-3.5-flash-lite).',
    };
  }

  if (status >= 400 && status < 500) {
    return {
      code: 'bad_request',
      message: detail || `Gemini rejected the request (HTTP ${status}).`,
      hint: 'Try shortening the prompt, clearing history, or checking your selected model in Settings.',
    };
  }

  return {
    code: 'server_error',
    message: detail || `Gemini service returned HTTP ${status}.`,
    hint: 'This is usually temporary. Try sending your request again.',
  };
}

export function cancelGeminiStream(requestId: string): void {
  const controller = activeControllers.get(requestId);
  if (controller) {
    controller.abort();
    activeControllers.delete(requestId);
  }
}

export function cancelAllGeminiStreams(): void {
  for (const controller of activeControllers.values()) {
    controller.abort();
  }
  activeControllers.clear();
}

export async function streamGeminiResponse(
  req: StreamRequest,
  callbacks: StreamCallbacks
): Promise<void> {
  const apiKey = getDecryptedApiKey();
  if (!apiKey) {
    callbacks.onError({
      code: 'missing_api_key',
      message: 'No Gemini API key configured yet.',
      hint: 'Click the gear icon to open Settings and save your Gemini API key securely with Windows DPAPI.',
    });
    return;
  }

  const model = getActiveModel();
  const encodedModel = encodeURIComponent(model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:streamGenerateContent?alt=sse`;

  // Cancel any prior stream with same id
  cancelGeminiStream(req.requestId);
  const controller = new AbortController();
  activeControllers.set(req.requestId, controller);

  try {
    const body = buildRequestBody(req);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      callbacks.onError(mapHttpError(response.status, errText, model));
      return;
    }

    if (!response.body) {
      callbacks.onError({
        code: 'network_error',
        message: 'Gemini returned an empty response stream.',
        hint: 'Check your network connection and try again.',
      });
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let lastFinishReason: string | undefined;

    const processEventBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      const dataLines: string[] = [];

      for (const line of lines) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }

      if (dataLines.length === 0) return;
      const payloadText = dataLines.join('\n').trim();
      if (!payloadText || payloadText === '[DONE]') return;

      try {
        const parsed = JSON.parse(payloadText) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
            finishReason?: string;
          }>;
          error?: { message?: string; code?: number };
        };

        if (parsed.error?.message) {
          throw new Error(parsed.error.message);
        }

        const candidate = parsed.candidates?.[0];
        if (candidate?.finishReason) {
          lastFinishReason = candidate.finishReason;
        }
        const parts = candidate?.content?.parts;
        if (parts && parts.length > 0) {
          const textDelta = parts
            .map((p) => (typeof p.text === 'string' ? p.text : ''))
            .join('');
          if (textDelta.length > 0) {
            callbacks.onChunk(textDelta);
          }
        }
      } catch (parseErr) {
        // Ignore partial/comment SSE keep-alive chunks unless it was an explicit API error
        if (parseErr instanceof Error && payloadText.includes('"error"')) {
          callbacks.onError({
            code: 'server_error',
            message: parseErr.message,
          });
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // SSE events are separated by blank line (\n\n or \r\n\r\n)
      let boundaryIndex = buffer.search(/\r?\n\r?\n/);
      while (boundaryIndex !== -1) {
        const match = buffer.slice(boundaryIndex).match(/^\r?\n\r?\n/);
        const sepLen = match ? match[0].length : 2;
        const block = buffer.slice(0, boundaryIndex);
        buffer = buffer.slice(boundaryIndex + sepLen);
        if (block.trim().length > 0) {
          processEventBlock(block);
        }
        boundaryIndex = buffer.search(/\r?\n\r?\n/);
      }
    }

    // Flush trailing bytes
    buffer += decoder.decode();
    if (buffer.trim().length > 0) {
      processEventBlock(buffer);
    }

    callbacks.onDone(lastFinishReason);
  } catch (err) {
    if (controller.signal.aborted) {
      callbacks.onError({
        code: 'aborted',
        message: 'Generation stopped.',
      });
      return;
    }

    const msg = err instanceof Error ? err.message : String(err);
    callbacks.onError({
      code: 'network_error',
      message: `Network error: ${msg}`,
      hint: 'Verify your internet connection, VPN, or firewall rules for generativelanguage.googleapis.com.',
    });
  } finally {
    if (activeControllers.get(req.requestId) === controller) {
      activeControllers.delete(req.requestId);
    }
  }
}
