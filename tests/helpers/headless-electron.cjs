const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

async function createHarness({ platform = 'win32', osRelease = '10.0.22631', config = {}, userData } = {}) {
  const root = path.resolve(__dirname, '../..');
  const ownedDirectory = !userData;
  userData ||= fs.mkdtempSync(path.join(os.tmpdir(), 'peekai-headless-'));
  if (ownedDirectory) fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify(config));
  const trace = [];
  const windows = [];
  const shortcuts = new Map();
  const handlers = new Map();
  const ipcMain = new EventEmitter();
  const ipcRenderer = new EventEmitter();
  const app = new EventEmitter();
  let api;
  let failWrite = false;
  let captureCalls = 0;
  let networkCalls = 0;
  let nativeFailure = false;
  let captureSource;
  const image = { isEmpty: () => false, resize() { return this; } };
  const display = {
    id: 1, scaleFactor: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  };

  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.visible = Boolean(options.show);
      this.protected = false;
      this.destroyed = false;
      this.focused = false;
      this.hiddenInMissionControl = Boolean(options.hiddenInMissionControl);
      this.webContents = new EventEmitter();
      this.webContents.id = windows.length + 1;
      this.webContents.isDestroyed = () => this.destroyed;
      this.webContents.setWindowOpenHandler = (callback) => { this.popupHandler = callback; };
      this.webContents.send = (channel, payload) => ipcRenderer.emit(channel, {}, structuredClone(payload));
      windows.push(this);
    }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    isFocused() { return this.focused; }
    isMinimized() { return false; }
    restore() { this.show(); }
    minimize() { this.hide(); }
    focus() { this.focused = true; }
    show() {
      trace.push('show');
      if (this.visible) return;
      this.visible = true;
      this.emit('show');
    }
    hide() {
      trace.push('hide');
      this.focused = false;
      if (!this.visible) return;
      this.visible = false;
      this.emit('hide');
    }
    setContentProtection(enabled) {
      trace.push(`protect:${enabled}`);
      if (nativeFailure) throw new Error('Simulated native failure');
      this.protected = enabled;
    }
    isContentProtected() { return this.protected; }
    setAlwaysOnTop(value) { this.pinned = value; }
    setVisibleOnAllWorkspaces(value) { this.allWorkspaces = value; }
    setBackgroundMaterial(value) { this.material = value; }
    loadURL(url) { return this.loadFile(url); }
    loadFile(file) {
      this.loaded = file;
      queueMicrotask(() => {
        this.webContents.emit('did-finish-load');
        this.emit('ready-to-show');
      });
      return Promise.resolve();
    }
  }

  Object.assign(app, {
    requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(),
    getPath(name) { if (name !== 'userData') throw new Error(`Unexpected path ${name}`); return userData; },
    getAppPath: () => root,
    setActivationPolicy(policy) { trace.push(`activation:${policy}`); },
    quit() { app.emit('before-quit'); },
  });
  ipcMain.handle = (channel, callback) => {
    if (handlers.has(channel)) throw new Error(`Duplicate IPC handler ${channel}`);
    handlers.set(channel, callback);
  };
  ipcRenderer.invoke = async (channel, payload) => {
    await Promise.resolve();
    if (!handlers.has(channel)) throw new Error(`Unknown IPC channel ${channel}`);
    return structuredClone(await handlers.get(channel)({ sender: windows[0].webContents }, structuredClone(payload)));
  };
  ipcRenderer.send = (channel, payload) => ipcMain.emit(channel, {}, structuredClone(payload));
  const electron = {
    app, BrowserWindow, ipcMain, ipcRenderer,
    contextBridge: { exposeInMainWorld(name, exposed) { if (name !== 'overlayAPI') throw new Error(name); api = exposed; } },
    safeStorage: { isEncryptionAvailable: () => false },
    globalShortcut: {
      register(key, callback) { shortcuts.set(key, callback); return true; },
      unregisterAll() { shortcuts.clear(); },
    },
    screen: {
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
      getDisplayNearestPoint: () => display,
      getAllDisplays: () => [display],
    },
    desktopCapturer: { async getSources(options) {
      captureCalls++;
      if (captureSource) return captureSource(options);
      throw new Error('No real screen capture allowed in headless tests');
    } },
    session: { defaultSession: {
      setPermissionCheckHandler(callback) { this.permissionCheck = callback; },
      setPermissionRequestHandler(callback) { this.permissionRequest = callback; },
      webRequest: { onHeadersReceived() {} },
    } },
    shell: { async openExternal() { throw new Error('No external applications allowed in headless tests'); } },
    Menu: { buildFromTemplate: (template) => template },
    nativeImage: { createFromPath: () => image, createFromBitmap: () => image },
    Tray: class extends EventEmitter {
      setContextMenu(menu) { this.menu = menu; electron.tray = this; }
      setToolTip(value) { this.tooltip = value; }
      destroy() { this.destroyed = true; }
    },
  };
  const fakeFs = { ...fs, renameSync(...args) {
    if (failWrite) throw new Error('Simulated disk write failure');
    return fs.renameSync(...args);
  } };
  const context = vm.createContext({
    process: { platform, env: { NODE_ENV: 'test' }, resourcesPath: root },
    Buffer, TextDecoder, AbortController, setTimeout, clearTimeout, queueMicrotask,
    console: { error: (...args) => trace.push(['error', ...args]) },
    fetch: async () => { networkCalls++; throw new Error('No network allowed in headless tests'); },
  });
  const modules = new Map();
  function load(file) {
    file = path.resolve(file);
    if (!file.endsWith('.js')) file += '.js';
    if (modules.has(file)) return modules.get(file).exports;
    const module = { exports: {} };
    modules.set(file, module);
    function requireFixture(name) {
      if (name === 'electron') return electron;
      if (name === 'node:fs') return fakeFs;
      if (name === 'node:os') return { release: () => osRelease };
      if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name));
      if (name === 'node:path') return path;
      throw new Error(`Unmodelled import: ${name}`);
    }
    const run = vm.runInContext(`(function(exports, require, module, __filename, __dirname) {\n${fs.readFileSync(file, 'utf8')}\n})`, context, { filename: file });
    run(module.exports, requireFixture, module, file, path.dirname(file));
    return module.exports;
  }
  load(path.join(root, 'dist/main/index.js'));
  load(path.join(root, 'dist/preload/index.js'));
  await Promise.resolve();
  await Promise.resolve();

  return {
    api, app, windows, shortcuts, trace, electron, userData,
    window: load(path.join(root, 'dist/main/window.js')),
    store: load(path.join(root, 'dist/main/secretStore.js')),
    setWriteFailure(value) { failWrite = value; },
    setNativeFailure(value) { nativeFailure = value; },
    setCaptureSource(callback) { captureSource = callback; },
    get captureCalls() { return captureCalls; },
    get networkCalls() { return networkCalls; },
    dispose() { app.quit(); if (ownedDirectory) fs.rmSync(userData, { recursive: true, force: true }); },
  };
}

module.exports = { createHarness };
