const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow } = require('electron');

const root = path.resolve(__dirname, '..');
const userData = process.argv[2];
const phase = process.argv[3];
app.setPath('userData', userData);
app.setPath('sessionData', userData);
process.env.VITE_DEV_SERVER_URL = pathToFileURL(path.join(root, 'dist/renderer/index.html')).href;
require('../dist/main/index');

app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0];
  const windows = require('../dist/main/window');
  const store = require('../dist/main/secretStore');
  const { getCaptureProtectionSupport } = require('../dist/main/captureProtection');
  const supported = getCaptureProtectionSupport() !== 'unsupported';
  const initialEnabled = phase !== 'restart';
  assert.equal(win.isContentProtected(), supported && initialEnabled);
  if (process.platform === 'darwin') {
    assert.equal(win.isHiddenInMissionControl(), true);
    assert.equal(win.excludedFromShownWindowsMenu, true);
    assert.equal(app.dock.isVisible(), false);
  }
  assert.equal(win.hasShadow(), false);
  await new Promise((resolve, reject) => {
    win.webContents.once('did-finish-load', resolve);
    win.webContents.once('did-fail-load', (_event, code, description) => reject(new Error(`${code}: ${description}`)));
  });
  const invoke = (payload) => win.webContents.executeJavaScript(`window.overlayAPI.updateSettings(${JSON.stringify(payload)})`);
  const settings = () => win.webContents.executeJavaScript('window.overlayAPI.getSettings()');
  const action = (name) => win.webContents.executeJavaScript(`window.overlayAPI.windowAction(${JSON.stringify(name)})`);

  assert.equal((await settings()).captureProtection.enabled, initialEnabled);
  assert.equal((await settings()).privacyLocked, phase === 'locked-restart');
  if (phase === 'locked-restart') {
    assert.equal(win.isVisible(), false);
    assert.equal(windows.showOverlayWindow(), null);
    await action('privacy-unlock');
    assert.equal(win.isVisible(), true);
  }
  if (phase === 'initial') {
    for (const value of ['false', 0, null]) {
      await assert.rejects(invoke({ captureProtection: value }), /Capture exclusion must be on or off/);
    }
    await assert.rejects(invoke([]), /Settings must be an object/);
    assert.equal(win.isContentProtected(), supported);
    assert.equal((await invoke({ captureProtection: false })).captureProtection.enabled, false);
    assert.equal(win.isContentProtected(), false);
  }

  const enabled = await invoke({ captureProtection: true });
  assert.equal(enabled.captureProtection.enabled, true);
  assert.equal(enabled.captureProtection.applied, supported);
  assert.equal(win.isContentProtected(), supported);
  windows.hideOverlayWindow();
  windows.showOverlayWindow();
  assert.equal(win.isContentProtected(), supported);
  await assert.rejects(windows.withOverlayHidden(async () => { throw new Error('capture failed'); }), /capture failed/);
  assert.equal(win.isContentProtected(), supported);
  assert.equal(win.isVisible(), true);
  windows.toggleWindowPin();
  assert.equal(win.isContentProtected(), supported);
  windows.toggleWindowPin();

  windows.hideOverlayWindow();
  await windows.withOverlayHidden(async () => {});
  assert.equal(win.isVisible(), false, 'capturing while hidden must not reveal the overlay');
  windows.showOverlayWindow();
  let releaseCapture;
  let captureStarted;
  const started = new Promise((resolve) => { captureStarted = resolve; });
  const pending = windows.withOverlayHidden(() => {
    captureStarted();
    return new Promise((resolve) => { releaseCapture = resolve; });
  });
  await started;
  assert.equal(windows.showOverlayWindow(), null);
  await assert.rejects(windows.withOverlayHidden(async () => {}), /already in progress/);
  await action('hide');
  releaseCapture();
  await pending;
  assert.equal(win.isVisible(), false, 'explicit hide wins over capture restoration');

  windows.showOverlayWindow();
  await action('privacy-lock');
  assert.equal(win.isVisible(), false);
  assert.equal(windows.showOverlayWindow(), null);
  windows.toggleOverlayWindow();
  assert.equal(win.isVisible(), false);
  const blockedCapture = await win.webContents.executeJavaScript('window.overlayAPI.captureScreen()');
  assert.equal(blockedCapture.ok, false);
  assert.match(blockedCapture.error.message, /privacy-locked/);
  await assert.rejects(windows.withOverlayHidden(async () => {}), /privacy-locked/);
  const blockedStream = await win.webContents.executeJavaScript(`new Promise(async (resolve) => {
    const off = window.overlayAPI.onStreamError((event) => { off(); resolve(event.error); });
    await window.overlayAPI.startStream({ requestId: 'locked-test', history: [], prompt: 'test' });
  })`);
  assert.match(blockedStream.message, /privacy-locked/);

  const rename = fs.renameSync;
  try {
    fs.renameSync = () => { throw new Error('test write failure'); };
    assert.throws(() => store.setPrivacyLocked(false), /test write failure/);
    assert.equal(store.getPrivacyLocked(), true, 'failed persistence must not unlock the app');
  } finally {
    fs.renameSync = rename;
  }
  if (phase !== 'restart') await action('privacy-unlock');
  if (phase === 'initial') await invoke({ captureProtection: false });
  const persisted = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  assert.equal(persisted.captureProtection, phase !== 'initial');
  assert.equal(persisted.model, 'gemini-4-hydrogen');
  assert.equal(persisted.backgroundMaterial, 'acrylic');
  assert.equal(persisted.privacyLocked, phase === 'restart');
  assert.equal((await settings()).hasApiKey, false);
  console.log(`PASS desktop ${phase}: IPC, native flag, window surfaces, persistence, capture races and privacy lock`);
  app.quit();
}).catch((error) => { console.error(error); app.exit(1); });
