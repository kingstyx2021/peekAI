# PeekAI Overlay

Always-on-top Windows 11 AI assistant overlay built with **Electron + TypeScript + React + Vite**, powered by a single **Gemini API key** using the REST SSE streaming endpoint (`streamGenerateContent?alt=sse`) for text, screenshots, and native audio input.

## Features

- **Native Windows 11 Glass Overlay**: Frameless, `alwaysOnTop` (`floating` level), `skipTaskbar: true`, draggable, resizable, with Windows 11 native Acrylic / Mica (`backgroundMaterial`) + CSS backdrop blur and rounded corners.
- **System Tray & Global Hotkeys**:
  - `Ctrl+Shift+Space`: Toggle Show / Hide
  - `Ctrl+Shift+S`: **Read Screen** — briefly hides overlay, captures cursor's active monitor via `desktopCapturer` (`screen.getCursorScreenPoint()` + `screen.getDisplayNearestPoint()`), restores overlay, and sends JPEG `inline_data` + prompt to Gemini.
  - `Ctrl+Shift+M`: **Listen** — toggles `MediaRecorder` (`audio/webm;codecs=opus`) and sends audio directly to Gemini as `inline_data` (combined with any attached screenshot and prompt in a single API call).
- **Streaming Markdown**: Real-time SSE rendering with `react-markdown`, `remark-gfm`, `rehype-highlight`, and one-click Copy buttons on code blocks and responses.
- **Secure Key Storage**: API key is encrypted with Electron `safeStorage` backed by **Windows DPAPI** (never stored in plain text) and all Gemini API calls run exclusively in the main process.
- **Model Selector**: Defaults to `gemini-4-hydrogen` with presets (`gemini-4-hydrogen`, `gemini-3.5-flash-lite`, `gemini-3.7-flash`, `gemini-2.5-flash`) plus custom model ID entry.
- **Live Status Badge**: Shows `Ready`, `Capturing…`, `Listening…`, `Streaming…`, or `Error` directly in the title bar.

## Development

```powershell
npm install
npm run dev
```

## Build & Package (Windows 11)

```powershell
npm run typecheck
npm run build
npm run dist:win        # Both NSIS installer & portable .exe
npm run dist:nsis       # NSIS installer only
npm run dist:portable   # Portable .exe only
```

Packaged outputs are written to `release/`.

## Microphone Permissions on Windows 11

If voice recording reports `NotAllowedError`, enable access in:
**Windows Settings → Privacy & security → Microphone → Let desktop apps access your microphone**.
