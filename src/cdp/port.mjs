// Cross-platform Antigravity CDP port discovery, plugin state & verified PID lock (zero dependencies).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const PLUGIN_NAME = 'antigravity-lantern-fair';
export const PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', PLUGIN_NAME);

function samePath(a, b) {
  if (!a || !b) return false;
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function resolveDataDir(env = process.env, rootDir = ROOT_DIR) {
  if (env.AG_LANTERN_DATA_DIR) return path.resolve(env.AG_LANTERN_DATA_DIR);
  if (env.PLUGIN_DATA) {
    const resolved = path.resolve(env.PLUGIN_DATA);
    if ((env.PLUGIN_ROOT && samePath(env.PLUGIN_ROOT, rootDir)) || path.basename(resolved) === PLUGIN_NAME) {
      return resolved;
    }
  }
  const base = path.join(os.homedir(), '.gemini', 'antigravity');
  // The host sets PLUGIN_DATA for its sidecar, but a standalone CLI has no such variable.
  const hostData = path.join(base, 'plugin_data', PLUGIN_NAME);
  if (fs.existsSync(path.join(hostData, 'daemon.lock.json')) ||
      fs.existsSync(path.join(hostData, 'config.json'))) return hostData;
  return path.join(base, 'sidecar_data', PLUGIN_NAME);
}

export const DATA_DIR = resolveDataDir();
export const PID_FILE = path.join(DATA_DIR, 'daemon.lock.json');
export const LEGACY_PID_FILE = path.join(ROOT_DIR, '.daemon.pid');
export const LOG_FILE = path.join(DATA_DIR, 'daemon.log');
export const HOST_CONFIG_PATH = path.resolve(
  process.env.AG_HOST_CONFIG_PATH || path.join(os.homedir(), '.gemini', 'config', 'config.json')
);

const DEFAULT_CONFIG_PATH = path.join(ROOT_DIR, 'config.example.json');
const USER_CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const LOCAL_CONFIG_PATH = path.join(ROOT_DIR, 'config.json');

export function resolvePortFile(env = process.env) {
  if (env.AG_DEVTOOLS_PORT_FILE) return path.resolve(env.AG_DEVTOOLS_PORT_FILE);
  const home = os.homedir();
  const appData =
    process.platform === 'darwin'
      ? path.join(home, 'Library', 'Application Support')
      : process.platform === 'win32'
        ? env.APPDATA || path.join(home, 'AppData', 'Roaming')
        : env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(appData, 'Antigravity', 'DevToolsActivePort');
}

export function readCdpPort(portFile = resolvePortFile(), env = process.env, fallbackPort = null) {
  if (env.AG_CDP_PORT) {
    const p = Number.parseInt(env.AG_CDP_PORT, 10);
    if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
  }
  try {
    const raw = fs.readFileSync(portFile, 'utf8');
    const firstLine = raw.split(/\r?\n/)[0]?.trim() || '';
    const p = Number.parseInt(firstLine, 10);
    if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
  } catch {}
  const fb = Number(fallbackPort);
  return Number.isInteger(fb) && fb > 0 && fb <= 65535 ? fb : null;
}

const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  fullUiEnabled: true,
  fullUiAmbientLanterns: true,
  friezeAlwaysVisible: false,
  sparksEnabled: true,
  fireworksEnabled: true,
  contextMeterEnabled: true,
  cacheGlowEnabled: true,
  targetFps: 30,
  pollIntervalMs: 2000,
});

const configCache = new Map();

function statKey(filePath) {
  try {
    const s = fs.statSync(filePath);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return 'missing';
  }
}

export function readConfig(configPath = null) {
  const candidates = configPath
    ? [DEFAULT_CONFIG_PATH, configPath]
    : [DEFAULT_CONFIG_PATH, USER_CONFIG_PATH, LOCAL_CONFIG_PATH];
  const cacheId = candidates.join('|');
  const key = candidates.map(statKey).join('|');
  const hit = configCache.get(cacheId);
  if (hit && hit.key === key) return { ...hit.value };

  let base = { ...DEFAULT_CONFIG };
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        base = { ...base, ...parsed };
      }
    } catch {
      // Ignore malformed optional override and fall back cleanly
    }
  }
  base.targetFps = Math.max(15, Math.min(120, Number(base.targetFps) || 30));
  base.pollIntervalMs = Math.max(800, Math.min(15000, Number(base.pollIntervalMs) || 2000));
  if (configCache.size > 16) configCache.clear();
  configCache.set(cacheId, { key, value: base });
  return { ...base };
}

export function isInstalledUnderPluginsDir(rootDir = ROOT_DIR) {
  const pluginsRoot = path.resolve(path.join(os.homedir(), '.gemini', 'config', 'plugins'));
  const resolved = path.resolve(rootDir);
  const cmpRoot = process.platform === 'win32' ? pluginsRoot.toLowerCase() : pluginsRoot;
  const cmpDir = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  return cmpDir.startsWith(cmpRoot + path.sep);
}

/**
 * Strictly read-only check of Antigravity's host config.json to detect when the
 * user disables or uninstalls this plugin from the Plugins UI.
 */
export function isPluginEnabledInHostConfig({
  hostConfigPath = HOST_CONFIG_PATH,
  rootDir = ROOT_DIR,
  pluginKeys = null,
} = {}) {
  // If running from an installed plugin directory that has been removed on disk, treat as uninstalled.
  if (isInstalledUnderPluginsDir(rootDir) && !fs.existsSync(path.join(rootDir, 'plugin.json'))) {
    return false;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(hostConfigPath, 'utf8'));
  } catch {
    return true;
  }
  const plugins = parsed?.plugins;
  if (!plugins || typeof plugins !== 'object') return true;
  const dirKey = path.basename(path.resolve(rootDir));
  const keys = pluginKeys || [...new Set([PLUGIN_NAME, dirKey])];
  for (const key of keys) {
    const entry = plugins[key];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.enabled === false || entry.disabled === true) return false;
  }
  return true;
}

export function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

export function writeFileAtomicSync(filePath, content, mode = 0o600) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode });
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    if (process.platform === 'win32' && (err?.code === 'EPERM' || err?.code === 'EBUSY')) {
      try {
        fs.writeFileSync(filePath, content, { encoding: 'utf8', mode });
        try { fs.unlinkSync(tmp); } catch {}
        return;
      } catch {}
    }
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

export function readLockInfo(lockPath = PID_FILE) {
  try {
    const st = fs.lstatSync(lockPath);
    if (st.isSymbolicLink() || !st.isFile()) return null;
    const raw = fs.readFileSync(lockPath, 'utf8').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      const pid = Number(parsed?.pid);
      if (!Number.isInteger(pid) || pid <= 0) return null;
      return {
        pid,
        token: typeof parsed.token === 'string' ? parsed.token : '',
        startedAt: Number(parsed.startedAt) || 0,
        cdpPort: Number.isInteger(Number(parsed.cdpPort)) && Number(parsed.cdpPort) > 0 ? Number(parsed.cdpPort) : null,
        rootDir: typeof parsed.rootDir === 'string' ? parsed.rootDir : '',
        legacy: false,
      };
    }
    const pid = Number.parseInt(raw, 10);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    return { pid, token: '', startedAt: 0, cdpPort: null, rootDir: '', legacy: true };
  } catch {
    return null;
  }
}

export function readPidFile(pidFile = PID_FILE) {
  return readLockInfo(pidFile)?.pid ?? null;
}

export function writeLockInfo(lockPath, info) {
  writeFileAtomicSync(lockPath, JSON.stringify(info), 0o600);
}

export function removeLockIfOwner(lockPath, ownerToken) {
  try {
    const cur = readLockInfo(lockPath);
    if (!cur) return;
    if (!ownerToken || !cur.token || cur.token === ownerToken) {
      fs.unlinkSync(lockPath);
    }
  } catch {}
}

export function isLanternDaemonCommandLine(commandLine) {
  const cmd = String(commandLine || '').replace(/\\/g, '/').trim().toLowerCase();
  if (!cmd) return false;
  if (/--type=/.test(cmd)) return false;
  if (/(?:src\/inject\.mjs|sidecars\/daemon\/main\.mjs)\b/.test(cmd)) return true;
  if (/(?:^|[\s"'=])main\.mjs(?:$|[\s"'])/.test(cmd) && /(?:^|\s|\/)(?:node|nodejs|agy-node)(?:\.exe)?(?:\s|"|'|$)/.test(cmd)) {
    return true;
  }
  return false;
}

function queryProcessCommandLineSync(pid, execFn = execFileSync) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return null;
  try {
    if (process.platform === 'linux') {
      const raw = fs.readFileSync(`/proc/${n}/cmdline`);
      return raw?.length ? raw.toString('utf8').replace(/\0+/g, ' ').trim() : '';
    }
    if (process.platform === 'win32') {
      const psCmd = `[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);(Get-CimInstance Win32_Process -Filter 'ProcessId=${n}').CommandLine`;
      const out = execFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 4000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return String(out || '').trim();
    }
    const out = execFn('ps', ['-p', String(n), '-o', 'command='], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return String(out || '').trim();
  } catch {
    return null;
  }
}

export function isExpectedDaemonProcess(pid, lockPath = PID_FILE, { queryCmd = queryProcessCommandLineSync, forStatus = false } = {}) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || !isPidAlive(n)) return false;
  const cmd = queryCmd(n);
  if (cmd == null) return false;
  // The host runs multiple plugins with the same relative entry point.
  // Allow this form for status only, never as authority to stop a process.
  if (forStatus && /[/\\]Antigravity\.exe"?\s+--import=\S+\/sidecar_sdk\/register_loader\.js\s+main\.mjs$/i.test(cmd)) {
    const lock = readLockInfo(lockPath);
    return Boolean(lock?.pid === n && lock.token && samePath(lock.rootDir, PLUGIN_DIR));
  }
  return isLanternDaemonCommandLine(cmd);
}

export async function waitForProcessExit(pid, timeoutMs = 4000, pollMs = 50) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return !isPidAlive(pid);
}
