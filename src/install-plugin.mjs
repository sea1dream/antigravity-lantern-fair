#!/usr/bin/env node
// Zero-dependency Antigravity Plugin + Sidecar installer/uninstaller for 上元灯市.
// Usage:
//   node src/install-plugin.mjs --install              # Sync into ~/.gemini/config/plugins/antigravity-lantern-fair and start daemon
//   node src/install-plugin.mjs --uninstall [--purge-data]
//   node src/install-plugin.mjs --status

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  LOG_FILE,
  PID_FILE,
  PLUGIN_DIR,
  PLUGIN_NAME,
  ROOT_DIR,
  isExpectedDaemonProcess,
  isPluginEnabledInHostConfig,
  readLockInfo,
  waitForProcessExit,
} from './cdp/port.mjs';
import { getStatus } from './inject.mjs';
import { removeSkinAndDaemon } from './remove.mjs';

const SYNC_FILES = [
  'plugin.json',
  'package.json',
  'LICENSE',
  'config.example.json',
  'install.sh',
  'install.ps1',
  'README.md',
  path.join('assets', 'logo.svg'),
  path.join('docs', 'AGENT_INSTALL.md'),
  path.join('sidecars', 'daemon', 'sidecar.json'),
  path.join('sidecars', 'daemon', 'main.mjs'),
];

const SYNC_DIRS = [
  'src',
];

function copyTree(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function samePath(a, b) {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function syncPluginFiles(sourceDir = ROOT_DIR, targetDir = PLUGIN_DIR) {
  if (samePath(sourceDir, targetDir)) return targetDir;
  fs.mkdirSync(targetDir, { recursive: true });

  for (const rel of SYNC_FILES) {
    const src = path.join(sourceDir, rel);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    if (rel === 'install.sh' || rel.endsWith('main.mjs')) {
      try { fs.chmodSync(dst, 0o755); } catch {}
    }
  }

  for (const relDir of SYNC_DIRS) {
    const src = path.join(sourceDir, relDir);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(targetDir, relDir);
    fs.rmSync(dst, { recursive: true, force: true });
    copyTree(src, dst);
  }
  return targetDir;
}

export async function installPlugin({ sourceDir = ROOT_DIR, targetDir = PLUGIN_DIR, startDaemon = true } = {}) {
  // 1. Stop any running daemon cleanly first so we replace it deterministically.
  const prev = readLockInfo(PID_FILE);
  if (prev && isExpectedDaemonProcess(prev.pid, PID_FILE)) {
    try {
      process.kill(prev.pid, 'SIGTERM');
      await waitForProcessExit(prev.pid, 3500);
    } catch {}
  }

  // 2. Sync runtime + Sidecar bundle into Antigravity's plugins directory.
  syncPluginFiles(sourceDir, targetDir);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const localCfg = path.join(sourceDir, 'config.json');
  const userCfg = path.join(DATA_DIR, 'config.json');
  if (fs.existsSync(localCfg) && !fs.existsSync(userCfg)) {
    fs.copyFileSync(localCfg, userCfg);
    console.log(`[lantern-fair] Seeded initial user config to ${userCfg}`);
  }
  console.log(`[lantern-fair] Synced plugin bundle to ${targetDir}`);

  const hostEnabled = isPluginEnabledInHostConfig({ rootDir: targetDir });
  if (!hostEnabled) {
    console.log('[lantern-fair] Note: This plugin is currently disabled in Antigravity host config.');
    console.log('[lantern-fair] Re-enable "上元灯市 · Antigravity Lantern Fair" in Antigravity Plugins settings to activate it.');
    return { ok: true, targetDir, started: false, hostEnabled: false };
  }

  if (!startDaemon) {
    return { ok: true, targetDir, started: false, hostEnabled: true };
  }

  // 3. Start detached sidecar daemon from the installed plugin dir for immediate effect.
  const entry = path.join(targetDir, 'sidecars', 'daemon', 'main.mjs');
  const logFd = fs.openSync(LOG_FILE, 'a');
  try {
    const child = spawn(process.execPath, [entry], {
      cwd: path.dirname(entry),
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env, PLUGIN_ROOT: targetDir, PLUGIN_DATA: DATA_DIR },
    });
    child.unref();
  } finally {
    fs.closeSync(logFd);
  }

  // Give the daemon a brief moment to acquire its lock and inject open windows.
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 150));
    const cur = readLockInfo(PID_FILE);
    if (cur && isExpectedDaemonProcess(cur.pid, PID_FILE)) break;
  }

  const status = await getStatus();
  console.log(JSON.stringify(status, null, 2));
  const uninstallCmd = process.platform === 'win32'
    ? `powershell -ExecutionPolicy Bypass -File "${path.join(targetDir, 'install.ps1')}" -Uninstall`
    : `sh "${path.join(targetDir, 'install.sh')}" --uninstall`;
  console.log(`[lantern-fair] Ready! Plugin: ${targetDir}`);
  console.log(`[lantern-fair] Data & logs: ${DATA_DIR}`);
  console.log(`[lantern-fair] Uninstall anytime via Antigravity Plugins UI or: ${uninstallCmd}`);
  return { ok: true, targetDir, started: status.daemonRunning, status };
}

export async function uninstallPlugin({ targetDir = PLUGIN_DIR, purgeData = false } = {}) {
  const removed = await removeSkinAndDaemon();
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
    console.log(`[lantern-fair] Removed plugin directory: ${targetDir}`);
  }
  if (purgeData && fs.existsSync(DATA_DIR)) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    console.log(`[lantern-fair] Purged data directory: ${DATA_DIR}`);
  }
  return { ok: removed.ok, removed, targetDir, purged: purgeData };
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMain()) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--help') || args.has('-h')) {
    console.log(`Usage: node src/install-plugin.mjs [--install | --uninstall [--purge-data] | --status]`);
  } else if (args.has('--status')) {
    console.log(JSON.stringify(await getStatus(), null, 2));
  } else if (args.has('--uninstall')) {
    const res = await uninstallPlugin({ purgeData: args.has('--purge-data') });
    if (!res.ok) process.exitCode = 1;
  } else {
    const res = await installPlugin();
    if (!res.ok) process.exitCode = 1;
  }
}
