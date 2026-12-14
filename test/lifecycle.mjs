// Isolated lifecycle, plugin-disable, lock safety, and teardown race tests.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  PLUGIN_DIR,
  isExpectedDaemonProcess,
  isLanternDaemonCommandLine,
  isPluginEnabledInHostConfig,
  readLockInfo,
  removeLockIfOwner,
  resolveDataDir,
  writeLockInfo,
} from '../src/cdp/port.mjs';
import { isEligibleAntigravityPage, isLoopbackDebuggerUrl } from '../src/cdp/transport.mjs';
import {
  buildConfigSyncExpression,
  buildHeartbeatExpression,
  buildInjectPayload,
  TEARDOWN_EXPRESSION,
} from '../src/compiler/build-payload.mjs';
import { syncPluginFiles } from '../src/install-plugin.mjs';

test('TEARDOWN_EXPRESSION cancels deferred DOMContentLoaded mount (no resurrection)', () => {
  const listeners = new Map();
  let stylesAdded = 0;
  let intervalsCreated = 0;

  const sandbox = {
    document: {
      readyState: 'loading',
      documentElement: {
        removeAttribute() {},
        appendChild() { stylesAdded += 1; },
      },
      head: { appendChild() { stylesAdded += 1; } },
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      removeEventListener(type, fn) {
        if (listeners.get(type) === fn) listeners.delete(type);
      },
      getElementById() { return null; },
      querySelectorAll() { return []; },
    },
    setInterval() {
      intervalsCreated += 1;
      return 1;
    },
    clearInterval() {},
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const { expression } = buildInjectPayload();
  const deferredRes = vm.runInContext(expression, ctx);
  assert.equal(deferredRes.deferred, true);
  assert.equal(listeners.has('DOMContentLoaded'), true);

  const teardownRes = vm.runInContext(TEARDOWN_EXPRESSION, ctx);
  assert.equal(teardownRes.removed, true);
  assert.equal(listeners.has('DOMContentLoaded'), false);

  // Even if the listener had been retained externally and fired late, epoch guard blocks mount.
  sandbox.document.readyState = 'complete';
  const lateListener = listeners.get('DOMContentLoaded');
  if (lateListener) lateListener();

  assert.equal(sandbox.__agCny27Voxel, undefined);
  assert.equal(stylesAdded, 0);
  assert.equal(intervalsCreated, 0);
});

test('Page-side heartbeat lease auto-destroys runtime after daemon disappears', () => {
  let now = 1000;
  let pollFn = null;
  let clearedInterval = false;
  let styleRemoved = false;
  const docListeners = [];

  const el = () => ({
    className: '',
    dataset: {},
    style: { setProperty() {}, getPropertyValue: () => '' },
    setAttribute() {},
    removeAttribute() {},
    toggleAttribute() {},
    hasAttribute: () => false,
    getAttribute: () => null,
    getContext: () => null,
    appendChild() {},
    remove() { styleRemoved = true; },
    querySelector: () => null,
    querySelectorAll: () => [],
  });

  const sandbox = {
    performance: { now: () => now },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval(fn) { pollFn = fn; return 42; },
    clearInterval() { clearedInterval = true; },
    document: {
      hidden: false,
      readyState: 'complete',
      location: { pathname: '/' },
      documentElement: el(),
      head: el(),
      body: el(),
      createElement: () => el(),
      querySelectorAll: () => [],
      addEventListener(name, fn) { docListeners.push([name, fn]); },
      removeEventListener() {},
    },
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const { expression } = buildInjectPayload();
  const mounted = vm.runInContext(expression, ctx);
  assert.equal(mounted.mounted, true);
  assert.ok(sandbox.__agCny27Voxel);

  // Without heartbeat (one-shot mode), advancing time far forward does NOT destroy.
  now += 3_600_000;
  pollFn();
  assert.ok(sandbox.__agCny27Voxel);
  assert.equal(clearedInterval, false);

  // Enable heartbeat lease (15s) -> still alive before expiry.
  const hb = vm.runInContext(buildHeartbeatExpression('tok-1', 15000), ctx);
  assert.equal(hb.ok, true);
  now += 10000;
  pollFn();
  assert.ok(sandbox.__agCny27Voxel);
  assert.equal(clearedInterval, false);

  // Config sync updates live instance in-place without remounting or losing heartbeat lease.
  const prevController = sandbox.__agCny27Voxel;
  const synced = vm.runInContext(buildConfigSyncExpression({ enabled: true, sparksEnabled: false, targetFps: 120 }), ctx);
  assert.equal(synced.ok, true);
  assert.equal(sandbox.__agCny27Voxel, prevController);

  // Full inject payload with updated config also reuses live controller when runtimeHash matches.
  const reused = vm.runInContext(buildInjectPayload({ enabled: true, sparksEnabled: false, targetFps: 90 }).expression, ctx);
  assert.equal(reused.ok, true);
  assert.equal(reused.reused, true);
  assert.equal(sandbox.__agCny27Voxel, prevController);

  // Even when paused (enabled: false), an expired lease still self-destroys cleanly.
  const paused = vm.runInContext(buildConfigSyncExpression({ enabled: false }), ctx);
  assert.equal(paused.ok, true);
  now += 6000;
  pollFn();
  assert.equal(sandbox.__agCny27Voxel, undefined);
  assert.equal(clearedInterval, true);
  assert.equal(styleRemoved, true);
});

test('Full-UI teardown cleans all full-UI attributes and owned elements without residue', () => {
  const removedAttrs = [];
  const docElAttrs = new Map();
  const makeNode = (name) => ({
    name,
    removed: false,
    remove() { this.removed = true; },
    removeAttribute(attr) { removedAttrs.push(`${name}:${attr}`); },
  });
  const ownedBackdrop = makeNode('backdrop');
  const mainNode = makeNode('main');
  const sideNode = makeNode('sidebar');
  const surfaceNode = makeNode('surface');

  const sandbox = {
    document: {
      documentElement: {
        setAttribute(k, v) { docElAttrs.set(k, v); },
        removeAttribute(k) { docElAttrs.delete(k); },
      },
      getElementById() { return null; },
      querySelectorAll(sel) {
        if (sel.includes('data-ag-cny27-owned')) return [ownedBackdrop];
        if (sel === '[data-ag-cny27-ui]') return [mainNode, sideNode];
        if (sel === '[data-ag-cny27-ui-pos]') return [mainNode];
        if (sel === '[data-ag-cny27-surface]') return [surfaceNode];
        return [];
      },
    },
  };
  docElAttrs.set('data-ag-cny27-theme', 'light');
  docElAttrs.set('data-ag-cny27-full-ui', '1');
  docElAttrs.set('data-ag-cny27-ui-state', 'thinking');
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const res = vm.runInContext(TEARDOWN_EXPRESSION, ctx);
  assert.equal(res.ok, true);
  assert.equal(res.removed, true);
  assert.equal(ownedBackdrop.removed, true);
  assert.equal(docElAttrs.size, 0);
  assert.ok(removedAttrs.includes('main:data-ag-cny27-ui'));
  assert.ok(removedAttrs.includes('sidebar:data-ag-cny27-ui'));
  assert.ok(removedAttrs.includes('main:data-ag-cny27-ui-pos'));
  assert.ok(removedAttrs.includes('surface:data-ag-cny27-surface'));
});

test('Sidecar keeps polling without a window and exits when disabled', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-wait-'));
  const host = path.join(dir, 'host.json');
  syncPluginFiles(undefined, dir);
  fs.writeFileSync(path.join(dir, 'config.json'), '{"pollIntervalMs":800}');
  const child = spawn(process.execPath, ['sidecars/daemon/main.mjs'], {
    cwd: dir, windowsHide: true, timeout: 7000, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, AG_LANTERN_DATA_DIR: dir, AG_HOST_CONFIG_PATH: host,
      AG_CDP_PORT: '', AG_DEVTOOLS_PORT_FILE: path.join(dir, 'missing-port') },
  });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk; });
  child.stdout.once('data', () => {
    fs.writeFileSync(host, JSON.stringify({ plugins: { 'antigravity-lantern-fair': { enabled: false } } }));
  });
  const [code] = await once(child, 'close');
  assert.equal(code, 0, errors);
  assert.equal(fs.existsSync(path.join(dir, 'daemon.lock.json')), false);
});

test('isPluginEnabledInHostConfig detects enabled:false and disabled:true cleanly', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-hostcfg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cfgPath = path.join(dir, 'config.json');

  assert.equal(isPluginEnabledInHostConfig({ hostConfigPath: cfgPath, rootDir: dir }), true);

  fs.writeFileSync(cfgPath, JSON.stringify({ plugins: { 'antigravity-lantern-fair': { enabled: true } } }));
  assert.equal(isPluginEnabledInHostConfig({ hostConfigPath: cfgPath, rootDir: dir }), true);

  fs.writeFileSync(cfgPath, JSON.stringify({ plugins: { 'antigravity-lantern-fair': { enabled: false } } }));
  assert.equal(isPluginEnabledInHostConfig({ hostConfigPath: cfgPath, rootDir: dir }), false);

  fs.writeFileSync(cfgPath, JSON.stringify({ plugins: { 'antigravity-lantern-fair': { disabled: true } } }));
  assert.equal(isPluginEnabledInHostConfig({ hostConfigPath: cfgPath, rootDir: dir }), false);
});

test('JSON PID lock verifies token ownership and rejects unrelated command lines', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-lock-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lockPath = path.join(dir, 'daemon.lock.json');

  writeLockInfo(lockPath, { pid: process.pid, token: 'tok-A', startedAt: Date.now(), cdpPort: 9333, rootDir: dir });
  const info = readLockInfo(lockPath);
  assert.equal(info.pid, process.pid);
  assert.equal(info.token, 'tok-A');
  assert.equal(info.cdpPort, 9333);

  // Wrong token cannot delete lock.
  removeLockIfOwner(lockPath, 'tok-B');
  assert.equal(fs.existsSync(lockPath), true);

  // Command line verification accepts our daemons (including Windows backslash paths) and rejects unrelated processes.
  assert.equal(isLanternDaemonCommandLine('/opt/homebrew/bin/node /repo/src/inject.mjs --watch'), true);
  assert.equal(isLanternDaemonCommandLine('/app/bin/agy-node /plugins/antigravity-lantern-fair/sidecars/daemon/main.mjs'), true);
  assert.equal(isLanternDaemonCommandLine('"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\demo\\.gemini\\config\\plugins\\antigravity-lantern-fair\\sidecars\\daemon\\main.mjs"'), true);
  assert.equal(isLanternDaemonCommandLine('"C:\\Program Files\\nodejs\\node.exe" main.mjs'), true);
  assert.equal(isLanternDaemonCommandLine('"C:\\Program Files\\nodejs\\node.exe" "D:\\app\\server.js"'), false);
  assert.equal(isLanternDaemonCommandLine('/usr/bin/python3 -m http.server'), false);
  assert.equal(isLanternDaemonCommandLine('Electron --type=renderer main.mjs'), false);

  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd: () => '/usr/bin/python3 unrelated.py' }), false);
  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd: () => '"C:\\Program Files\\nodejs\\node.exe" "D:\\other\\index.js"' }), false);
  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd: () => 'node sidecars/daemon/main.mjs' }), true);
  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd: () => '"C:\\Program Files\\nodejs\\node.exe" "D:\\antigravity-lantern-fair\\sidecars\\daemon\\main.mjs"' }), true);

  const queryCmd = () => '"C:/Programs/Antigravity.exe" --import=file:///lib/sidecar_sdk/register_loader.js main.mjs';
  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd, forStatus: true }), false);
  writeLockInfo(lockPath, { ...info, rootDir: PLUGIN_DIR });
  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd, forStatus: true }), true);
  assert.equal(isExpectedDaemonProcess(process.pid, lockPath, { queryCmd }), false);
  removeLockIfOwner(lockPath, 'tok-A');
  assert.equal(fs.existsSync(lockPath), false);
});

test('CDP debugger URL validation enforces loopback host and expected port', () => {
  assert.equal(isLoopbackDebuggerUrl('ws://127.0.0.1:9222/devtools/page/1', 9222), true);
  assert.equal(isLoopbackDebuggerUrl('ws://localhost:9222/devtools/page/1', 9222), true);
  assert.equal(isLoopbackDebuggerUrl('ws://127.0.0.1:9999/devtools/page/1', 9222), false);
  assert.equal(isLoopbackDebuggerUrl('ws://192.168.1.9:9222/devtools/page/1', 9222), false);
  assert.equal(isLoopbackDebuggerUrl('http://127.0.0.1:9222/devtools/page/1', 9222), false);
  assert.equal(
    isEligibleAntigravityPage({ type: 'page', webSocketDebuggerUrl: 'ws://evil.example:9222/x', url: 'app://antigravity/index.html', title: 'Antigravity' }, 9222),
    false
  );
});

test('resolveDataDir ignores foreign PLUGIN_DATA from other plugins', () => {
  const foreign = resolveDataDir({
    PLUGIN_DATA: '/tmp/plugin_data/antigravity-pulse',
    PLUGIN_ROOT: '/tmp/plugins/antigravity-pulse',
  }, '/tmp/plugins/antigravity-lantern-fair');
  assert.equal(path.basename(foreign), 'antigravity-lantern-fair');

  const own = resolveDataDir({
    PLUGIN_DATA: '/tmp/plugin_data/custom-lantern-dir',
    PLUGIN_ROOT: '/tmp/plugins/antigravity-lantern-fair',
  }, '/tmp/plugins/antigravity-lantern-fair');
  assert.equal(own, path.resolve('/tmp/plugin_data/custom-lantern-dir'));
});

test('syncPluginFiles copies lean plugin + sidecar bundle without dev/art files', (t) => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-plugin-sync-'));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));

  syncPluginFiles(undefined, target);
  assert.equal(fs.existsSync(path.join(target, 'plugin.json')), true);
  assert.equal(fs.existsSync(path.join(target, 'assets', 'logo.svg')), true);
  assert.equal(fs.existsSync(path.join(target, 'sidecars', 'daemon', 'sidecar.json')), true);
  assert.equal(fs.existsSync(path.join(target, 'sidecars', 'daemon', 'main.mjs')), true);
  assert.equal(fs.existsSync(path.join(target, 'src', 'runtime', 'lantern-composer.js')), true);
  assert.equal(fs.existsSync(path.join(target, 'install.sh')), true);
  assert.equal(fs.existsSync(path.join(target, 'install.ps1')), true);
  assert.equal(fs.existsSync(path.join(target, 'art')), false);
  assert.equal(fs.existsSync(path.join(target, 'test')), false);
});
