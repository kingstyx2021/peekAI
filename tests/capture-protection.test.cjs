const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getCaptureProtectionSupport, applyCaptureProtection, getCaptureProtectionState } = require('../dist/main/captureProtection');
const { describeCaptureProtection } = require('../dist/shared/captureProtection');

test('Windows exclusion starts at build 19041; macOS is limited and Linux unsupported', () => {
  assert.equal(getCaptureProtectionSupport('win32', '10.0.19040'), 'limited');
  assert.equal(getCaptureProtectionSupport('win32', '10.0.19041'), 'supported');
  assert.equal(getCaptureProtectionSupport('win32', '10.0.22631'), 'supported');
  assert.equal(getCaptureProtectionSupport('win32', '6.1.7601'), 'limited');
  assert.equal(getCaptureProtectionSupport('win32', 'unknown'), 'limited');
  assert.equal(getCaptureProtectionSupport('darwin', '25.1.0'), 'limited');
  assert.equal(getCaptureProtectionSupport('linux', '6.8.0'), 'unsupported');
});

test('a native failure is reported without claiming capture exclusion is active', (t) => {
  if (getCaptureProtectionSupport() === 'unsupported') return t.skip('No native capture flag on this platform');
  const failed = applyCaptureProtection({ setContentProtection() { throw new Error('test failure'); } }, true);
  assert.equal(failed.enabled, true);
  assert.equal(failed.applied, false);
  assert.match(failed.error, /could not be applied/);
  assert.equal(describeCaptureProtection(failed).tone, 'warn');
  const snapshot = getCaptureProtectionState();
  snapshot.applied = true;
  assert.equal(getCaptureProtectionState().applied, false);
});

test('a rejected native flag is reported and a successful retry clears the error', (t) => {
  if (getCaptureProtectionSupport() === 'unsupported') return t.skip('No native capture flag on this platform');
  const refused = applyCaptureProtection({ setContentProtection() {}, isContentProtected() { return false; } }, true);
  assert.match(refused.error, /did not apply/);
  const recovered = applyCaptureProtection({ setContentProtection() {}, isContentProtected() { return true; } }, true);
  assert.equal(recovered.error, undefined);
  assert.equal(recovered.applied, true);
});

test('UI distinguishes off, unavailable, pending, limited and supported protection', () => {
  const active = { enabled: true, applied: true, support: 'supported' };
  assert.equal(describeCaptureProtection(active).label, 'Capture exclusion on');
  assert.equal(describeCaptureProtection({ ...active, enabled: false, applied: false }).label, 'Capture exclusion off');
  assert.equal(describeCaptureProtection({ ...active, support: 'unknown' }).label, 'Checking capture privacy');
  assert.equal(describeCaptureProtection({ ...active, support: 'unsupported' }).label, 'Capture exclusion unavailable');
  assert.equal(describeCaptureProtection({ ...active, applied: false }).label, 'Capture exclusion pending');
  const limited = describeCaptureProtection({ ...active, support: 'limited' });
  assert.equal(limited.tone, 'warn');
  assert.match(limited.detail, /macOS.*ignore/);
  assert.match(limited.detail, /hide PeekAI/);
});
