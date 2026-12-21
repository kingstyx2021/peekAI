const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createHarness } = require('./helpers/headless-electron.cjs');

for (const [platform, osRelease, support] of [
  ['win32', '10.0.22631', 'supported'],
  ['win32', '10.0.19040', 'limited'],
  ['darwin', '26.3.0', 'limited'],
  ['linux', '6.8.0', 'unsupported'],
]) {
  test(`simulated ${platform}/${osRelease}: startup ordering and native API contract`, async (t) => {
    const h = await createHarness({ platform, osRelease });
    t.after(() => h.dispose());
    const settings = await h.api.getSettings();
    assert.equal(settings.captureProtection.support, support);
    assert.equal(settings.captureProtection.enabled, true);
    assert.equal(settings.captureProtection.applied, platform !== 'linux');
    assert.equal(h.windows[0].options.show, false);
    assert.equal(h.windows[0].options.skipTaskbar, true);
    assert.equal(h.windows[0].options.hasShadow, false);
    if (platform !== 'linux') assert.ok(h.trace.indexOf('protect:true') < h.trace.indexOf('show'));
    if (platform === 'darwin') {
      assert.ok(h.trace.includes('activation:accessory'));
      assert.equal(h.windows[0].options.hiddenInMissionControl, true);
      assert.equal(h.windows[0].excludedFromShownWindowsMenu, true);
    }
    assert.equal(h.windows[0].options.webPreferences.sandbox, true);
    assert.equal(h.windows[0].options.webPreferences.contextIsolation, true);
    assert.equal(h.captureCalls, 0);
    assert.equal(h.networkCalls, 0);
  });
}

test('settings IPC rejects invalid values and persists toggles without changing neighbours', async (t) => {
  const h = await createHarness({ config: { model: 'custom-model', backgroundMaterial: 'mica' } });
  t.after(() => h.dispose());
  for (const value of [null, 0, 'false', [], {}]) {
    await assert.rejects(h.api.updateSettings({ captureProtection: value }), /Capture exclusion must be on or off/);
  }
  for (const payload of [null, [], 'invalid']) await assert.rejects(h.api.updateSettings(payload), /Settings must be an object/);
  assert.equal((await h.api.getSettings()).captureProtection.enabled, true);
  await h.api.updateSettings({ captureProtection: false });
  assert.equal(h.windows[0].isContentProtected(), false);
  const persisted = JSON.parse(fs.readFileSync(path.join(h.userData, 'settings.json'), 'utf8'));
  assert.equal(persisted.captureProtection, false);
  assert.equal(persisted.model, 'custom-model');
  assert.equal(persisted.backgroundMaterial, 'mica');
  await h.api.updateSettings({ captureProtection: true });
  assert.equal(h.windows[0].isContentProtected(), true);
});

test('capture restoration respects initially hidden windows and explicit hide during capture', async (t) => {
  const h = await createHarness();
  t.after(() => h.dispose());
  h.window.hideOverlayWindow();
  await h.window.withOverlayHidden(async () => {});
  assert.equal(h.windows[0].isVisible(), false);
  h.window.showOverlayWindow();
  await assert.rejects(h.window.withOverlayHidden(async () => { throw new Error('capture failure'); }), /capture failure/);
  assert.equal(h.windows[0].isVisible(), true);
  let release;
  let signal;
  const started = new Promise((resolve) => { signal = resolve; });
  const capture = h.window.withOverlayHidden(() => { signal(); return new Promise((resolve) => { release = resolve; }); });
  await started;
  assert.equal(h.window.showOverlayWindow(), null);
  await assert.rejects(h.window.withOverlayHidden(async () => {}), /already in progress/);
  await h.api.windowAction('hide');
  release();
  await capture;
  assert.equal(h.windows[0].isVisible(), false);
  assert.equal(h.captureCalls, 0);
});

test('lock during pending capture wins and reaches production preload code in simulation', async (t) => {
  const h = await createHarness();
  t.after(() => h.dispose());
  let release;
  let signal;
  const started = new Promise((resolve) => { signal = resolve; });
  const capture = h.window.withOverlayHidden(() => { signal(); return new Promise((resolve) => { release = resolve; }); });
  await started;
  const events = [];
  const off = h.api.onPrivacyLockChanged((locked) => events.push(locked));
  await h.api.windowAction('privacy-lock');
  release();
  await capture;
  assert.equal(h.windows[0].isVisible(), false);
  assert.deepEqual(events, [true]);
  assert.equal((await h.api.captureScreen()).ok, false);
  assert.equal(h.captureCalls, 0);
  const errors = [];
  const offError = h.api.onStreamError((event) => errors.push(event));
  await h.api.startStream({ requestId: 'locked', history: [], prompt: 'test' });
  assert.match(errors[0].error.message, /privacy-locked/);
  assert.equal(h.networkCalls, 0);
  offError();
  off();
});

test('locked startup and explicit unlock persist across independent module contexts', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'peekai-restart-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({ model: 'custom', privacyLocked: true }));
  const first = await createHarness({ userData: directory });
  assert.equal(first.windows[0].isVisible(), false);
  assert.equal(first.window.showOverlayWindow(), null);
  first.app.emit('second-instance');
  first.window.toggleOverlayWindow();
  assert.equal(first.windows[0].isVisible(), false);
  assert.equal(first.electron.tray.menu.find((item) => item.label === 'Settings').enabled, false);
  await first.api.windowAction('privacy-unlock');
  assert.equal(first.windows[0].isVisible(), true);
  first.dispose();
  const second = await createHarness({ userData: directory });
  t.after(() => second.dispose());
  assert.equal((await second.api.getSettings()).privacyLocked, false);
  assert.equal(second.windows[0].isVisible(), true);
  await second.api.windowAction('privacy-lock');
  second.setWriteFailure(true);
  await assert.rejects(second.api.windowAction('privacy-unlock'), /Simulated disk write failure/);
  assert.equal((await second.api.getSettings()).privacyLocked, true);
  assert.equal(second.windows[0].isVisible(), false);
});

test('a synthetic capture crossing a lock is discarded even if the user unlocks before it finishes', async (t) => {
  const h = await createHarness();
  t.after(() => h.dispose());
  let finish;
  let signal;
  const started = new Promise((resolve) => { signal = resolve; });
  h.setCaptureSource(() => { signal(); return new Promise((resolve) => { finish = resolve; }); });
  const capture = h.api.captureScreen();
  await started;
  await h.api.windowAction('privacy-lock');
  await h.api.windowAction('privacy-unlock');
  finish([{ display_id: '1', thumbnail: {
    toJPEG: () => Buffer.from('synthetic-test-data'),
    getSize: () => ({ width: 1920, height: 1080 }),
  } }]);
  const result = await capture;
  assert.equal(result.ok, false);
  assert.match(result.error.message, /discarded/);
  assert.equal(result.data, undefined);
  assert.equal(h.windows[0].isVisible(), false);
  assert.equal(h.networkCalls, 0);
});

test('privacy hotkey and tray cannot be bypassed by the ordinary show shortcut', async (t) => {
  const h = await createHarness();
  t.after(() => h.dispose());
  h.shortcuts.get('CommandOrControl+Shift+P')();
  h.shortcuts.get('CommandOrControl+Shift+Space')();
  assert.equal(h.windows[0].isVisible(), false);
  assert.equal((await h.api.getSettings()).privacyLocked, true);
  h.electron.tray.menu.find((item) => item.label === 'Unlock PeekAI').click();
  assert.equal(h.windows[0].isVisible(), true);
  assert.equal((await h.api.getSettings()).privacyLocked, false);
  h.window.toggleWindowPin();
  assert.equal(h.windows[0].isContentProtected(), true);
});

test('native flag rejection is exposed instead of reporting protection as active', async (t) => {
  const h = await createHarness();
  t.after(() => h.dispose());
  h.setNativeFailure(true);
  const result = await h.api.updateSettings({ captureProtection: true });
  assert.equal(result.captureProtection.applied, false);
  assert.match(result.captureProtection.error, /could not be applied/);
});
