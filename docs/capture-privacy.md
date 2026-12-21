# Capture privacy

Native capture exclusion is on by default, including for older settings files. Change it in Settings → Screen sharing privacy, then save. The title-bar shield opens privacy settings and shows on, off, pending, limited, unavailable or failure state. Exclusion is applied before initial display and reapplied on reopening. Unpinning never disables it.

| Platform | Supported behavior |
| --- | --- |
| Windows 11 / Windows 10 build 19041+ | Requests WDA_EXCLUDEFROMCAPTURE through Electron. Compatible capture paths exclude the overlay. |
| Older Windows | Limited: captures may show a black rectangle. |
| macOS | Applies the legacy window-sharing flag. Modern ScreenCaptureKit capture can ignore it, so the UI reports limited protection. |
| Linux / other systems | Native exclusion unavailable. |

The window has no native shadow. On Mac the app uses accessory activation, stays out of the Dock and application Window menu, and its window is hidden in Mission Control. Windows keeps the existing skip-taskbar behavior. These are ordinary platform window settings; the process and recovery tray icon remain visible. They do not hide the app from system inspection.

## Hide versus privacy lock

**Hide PeekAI now** hides the window until an explicit show action. Capturing while hidden no longer reveals the panel, and a hide requested during capture wins over automatic restoration. Concurrent capture attempts cannot race a show operation.

**Lock and hide** additionally persists a privacy lock. While locked, startup, second-instance activation, ordinary show shortcuts, microphone shortcuts and settings actions cannot reveal the overlay. New screen captures and AI requests are refused, active AI streams are aborted, and the renderer cancels recording. A cancelled pending microphone permission request discards and stops any subsequently returned tracks instead of starting a recorder. A screenshot finishing after the lock is discarded.

Unlock explicitly through the tray's **Unlock PeekAI** or the privacy shortcut (`Ctrl+Shift+P` on Windows, `Cmd+Shift+P` on Mac). If shortcut registration fails, Settings reports it and the tray remains available. Failed lock persistence keeps the running session locked; failed unlock persistence leaves the session locked.

Neither setting can remove visible light from an external camera, hide the process, or dictate what every independent recorder captures. For controlled sharing, select the intended content window/tab or keep PeekAI on an unshared device/display. Configure exclusion before starting a share because compositor updates are not instantaneous.

## Headless verification

The default command is:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm test
```

No Electron binary, Zoom, Teams, browser, OBS, screen-recording permission, webcam, microphone or computer-use automation is needed. The build emits JavaScript, then Node's test runner executes:

- Platform boundary, status and simulated native-failure checks.
- Production main/preload code in a strict simulated Electron environment. Filesystem persistence uses isolated temporary directories, and app/network/capture requests are trapped. Tests cover protection-before-show ordering, Windows/macOS window settings, migration, invalid inputs, saved toggles, hide/capture races, persistent lock, second-instance/show/hotkey/tray behavior, native failure reporting and failed-unlock persistence.
- The production microphone hook with React's server renderer and synthetic deferred permission results, checking cancellation before permission resolution/rejection.

These are code-contract tests. Simulating Windows and macOS branches on this Mac does not test either OS compositor, and the suite cannot observe the output of a separately running sharing or recording application.

The GitHub Actions workflow runs these same headless checks on Windows and macOS runners for pushes and pull requests. Consult [GitHub Actions](https://github.com/kingstyx2021/peekAI/actions) for each commit's results. Actions are pinned to the reviewed v7 commit SHAs. The separate `npm run test:desktop` command opens native Electron test windows and is opt-in; it was not run after the user's instruction to avoid loading apps or computer use.

## Compatibility status

| Target | Current evidence | Capture compatibility verdict |
| --- | --- | --- |
| Windows 11 | Headless simulation of API calls, lifecycle and settings | Actual Windows capture output untested |
| macOS | Headless simulation; earlier native flag checks predate the recovered checkout | Current native/recording output untested |
| Zoom | Signed official 7.2.5 Mac client installed; signed-out screen observed before desktop testing was stopped | Not tested |
| Teams | Signed official Mac client 26334.2006.5488.1498 opened to sign-in before desktop testing was stopped | Not tested |
| Google Meet | Synthetic Chrome guest fixture prepared; no meeting started | Not tested |
| OBS | Official 33.0.3 Mac client opened to permission review; screen recording access was not granted; client stopped | Not tested |

No passing Zoom, Teams, Meet or OBS output test is claimed. No microphone/camera permissions, meeting invitations or remote screen transmissions were used in the headless suite. The capture-privacy feature remains best-effort pending any future, explicitly authorized output tests.

## Primary-source research

- [Microsoft SetWindowDisplayAffinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity) limits exclusion to specific OS capture paths and explicitly disclaims strict protection.
- [Electron BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable-macos-windows) documents Windows version behavior and the macOS ScreenCaptureKit limitation.
- [Electron accessory activation](https://www.electronjs.org/docs/latest/api/app#appsetactivationpolicypolicy-macos) and [Mission Control settings](https://www.electronjs.org/docs/latest/api/browser-window#winsethiddeninmissioncontrolhidden-macos) establish the Mac window-surface settings.
- [Apple SCContentFilter](https://developer.apple.com/documentation/screencapturekit/sccontentfilter/init(display:excludingwindows:)) configures exclusions for the stream being created. It does not give a target app control over another recorder's stream.
- [OBS documentation](https://obsproject.com/kb/macos-screen-capture-source) and [OBS source](https://github.com/obsproject/obs-studio/blob/master/plugins/mac-capture/mac-sck-video-capture.m), blob 5b492d61b52601836fd911f39b777fbe7f2824aa, show recorder-controlled filtering. OBS's Hide OBS option excludes OBS itself from its own capture.
- [Zoom capture modes](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0063824) include automatic, filtered, unfiltered and legacy modes; results depend on platform and mode.
- [Teams sharing](https://support.microsoft.com/en-us/teams/meetings/present-content-in-microsoft-teams-meetings), [Meet sharing](https://support.google.com/a/users/answer/12813816?hl=en) and [Chrome capture controls](https://developer.chrome.com/docs/web-platform/screen-sharing-controls) document selected-window/tab alternatives.

Open-source examples reviewed: [Eli6Overlay](https://github.com/EliseyRotar/Eli6Overlay), MIT, copyright 2026 eli6, main.js blob 45bc621367642ff848cbacca31524559012f609d; and [Ghost AI Overlay](https://github.com/JohnnyPoks/ghost-ai-overlay), electron/main.ts blob 26b6a26a2d5881a94005c09061e1247957904a97, with no root license found. They use the same public native API. No third-party app components or assets were copied or bundled.
