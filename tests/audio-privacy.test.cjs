const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('cancelling a pending microphone request stops the returned tracks without starting recording', async () => {
  let grant;
  let stoppedTracks = 0;
  let startedRecorders = 0;
  const errors = [];
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/hooks/useAudioRecorder.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  const context = {
    exports: module.exports, module,
    require(name) { if (name === 'react') return React; throw new Error(name); },
    navigator: { mediaDevices: { getUserMedia: () => new Promise((resolve) => { grant = resolve; }) } },
    MediaRecorder: class {
      static isTypeSupported() { return true; }
      state = 'inactive';
      start() { this.state = 'recording'; startedRecorders++; }
      stop() { this.state = 'inactive'; }
    },
    window: { setInterval: () => 1, clearInterval() {} },
    Date,
  };
  vm.runInNewContext(compiled, context);
  let recorder;
  function Harness() {
    recorder = module.exports.useAudioRecorder((error) => errors.push(error));
    return null;
  }
  renderToStaticMarkup(React.createElement(Harness));
  const pending = recorder.startRecording();
  recorder.cancelRecording();
  grant({ getTracks: () => [{ stop() { stoppedTracks++; } }] });
  assert.equal(await pending, false);
  assert.equal(stoppedTracks, 1);
  assert.equal(startedRecorders, 0);
  assert.equal(errors.length, 0);
});

test('a permission rejection after cancellation is ignored without a stale error', async () => {
  let rejectPermission;
  const errors = [];
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/hooks/useAudioRecorder.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    require(name) { if (name === 'react') return React; throw new Error(name); },
    navigator: { mediaDevices: { getUserMedia: () => new Promise((_resolve, reject) => { rejectPermission = reject; }) } },
    MediaRecorder: class {}, window: {},
  });
  let recorder;
  function Harness() { recorder = module.exports.useAudioRecorder((error) => errors.push(error)); return null; }
  renderToStaticMarkup(React.createElement(Harness));
  const pending = recorder.startRecording();
  recorder.cancelRecording();
  rejectPermission(new Error('permission denied after cancel'));
  assert.equal(await pending, false);
  assert.equal(errors.length, 0);
});
