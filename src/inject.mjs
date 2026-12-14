#!/usr/bin/env node
// Antigravity Lantern Fair (上元灯市) — CDP Injector & Watch/Sidecar Daemon.
// Usage:
//   node src/inject.mjs           # One-shot inject into active Antigravity windows
//   node src/inject.mjs --watch   # Background daemon: auto-inject new windows + heartbeat lease + read-only telemetry
//   node src/inject.mjs --status  # Inspect CDP port, plugin status, daemon PID, and latest read-only telemetry

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  LEGACY_PID_FILE,
  PID_FILE,
  PLUGIN_DIR,
  PLUGIN_NAME,
  ROOT_DIR,
  isExpectedDaemonProcess,
  isPidAlive,
  isPluginEnabledInHostConfig,
  readCdpPort,
  readConfig,
  readLockInfo,
  removeLockIfOwner,
  resolvePortFile,
  waitForProcessExit,
  writeLockInfo,
} from './cdp/port.mjs';
import { CdpSession, listEligiblePages } from './cdp/transport.mjs';
import { readActiveTelemetry, isSqliteAvailable } from './telemetry/context-reader.mjs';
import {
  buildConfigSyncExpression,
  buildHeartbeatExpression,
  buildInjectPayload,
  buildTelemetryPushExpression,
  READ_ACTIVE_CONV_EXPRESSION,
  TEARDOWN_EXPRESSION,
} from './compiler/build-payload.mjs';

function log(...parts) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[lantern-fair ${ts}]`, ...parts);
}

export async function getStatus() {
  const portFile = resolvePortFile();
  const lock = readLockInfo(PID_FILE) || readLockInfo(LEGACY_PID_FILE);
  const lockPath = readLockInfo(PID_FILE) ? PID_FILE : LEGACY_PID_FILE;
  const pid = lock?.pid ?? null;
  const alive = pid ? isExpectedDaemonProcess(pid, lockPath, { forStatus: true }) : false;
  const port = readCdpPort(portFile, process.env, alive ? lock?.cdpPort : null);
  const telemetry = readActiveTelemetry();

  let pages = [];
  if (port) {
    try {
      pages = await listEligiblePages(port);
    } catch {}
  }

  return {
    plugin: PLUGIN_NAME,
    pluginDir: PLUGIN_DIR,
    pluginInstalled: fs.existsSync(path.join(PLUGIN_DIR, 'plugin.json')),
    pluginEnabledInHost: isPluginEnabledInHostConfig({ rootDir: fs.existsSync(path.join(PLUGIN_DIR, 'plugin.json')) ? PLUGIN_DIR : ROOT_DIR }),
    dataDir: DATA_DIR,
    cdpPortFile: portFile,
    cdpPort: port,
    eligibleWindows: pages.length,
    daemonPid: alive ? pid : null,
    daemonRunning: alive,
    sqliteReadOnlyAvailable: isSqliteAvailable(),
    latestTelemetry: {
      conversationId: telemetry.conversationId ? `${telemetry.conversationId.slice(0, 8)}...` : '',
      contextPct: telemetry.contextPct,
      cacheHitPct: telemetry.cacheHitPct,
    },
  };
}

// The window may change conversations between the DOM lookup and SQLite
// read. Check again in the same JS turn as the update before painting it.
function boundPush(telemetry) {
  return `(${READ_ACTIVE_CONV_EXPRESSION} === ${JSON.stringify(telemetry.conversationId)}
    ? ${buildTelemetryPushExpression(telemetry)}
    : { ok: false, changed: true })`;
}

export async function runOnce() {
  const port = readCdpPort();
  if (!port) {
    console.error('[lantern-fair] Antigravity CDP port not found. Make sure Antigravity is running with remote debugging enabled (or set AG_CDP_PORT).');
    process.exitCode = 1;
    return { ok: false, injected: 0 };
  }

  const pages = await listEligiblePages(port);
  if (!pages.length) {
    log(`Connected to CDP port ${port}, but no eligible Antigravity window found.`);
    return { ok: true, injected: 0 };
  }

  const cfg = readConfig();
  let injected = 0;

  for (const page of pages) {
    let session = null;
    try {
      session = await CdpSession.connect(page.webSocketDebuggerUrl);
      const conversationId = await session.evaluate(READ_ACTIVE_CONV_EXPRESSION, 2500);
      let telemetry = readActiveTelemetry({ conversationId, allowLatest: false });
      const { expression, codeHash } = buildInjectPayload(cfg, telemetry);
      const res = await session.evaluate(expression, 8000);
      const pushed = await session.evaluate(boundPush(telemetry), 4000);
      if (pushed?.changed) {
        const current = await session.evaluate(READ_ACTIVE_CONV_EXPRESSION, 2500);
        telemetry = readActiveTelemetry({ conversationId: current, allowLatest: false });
        await session.evaluate(boundPush(telemetry), 4000);
      }
      if (res?.ok) injected += 1;
      log(`Injected "${(page.title || 'Antigravity').slice(0, 48)}" ->`, JSON.stringify(res), `(hash=${codeHash}, ctx=${telemetry.contextPct}%)`);
    } catch (err) {
      log(`Failed on target "${page.title || page.id}":`, err.message);
    } finally {
      session?.close();
    }
  }
  return { ok: injected > 0, injected };
}

export async function runWatchDaemon({ managedBySidecar = false, replaceExisting = managedBySidecar } = {}) {
  const ownerToken = crypto.randomBytes(12).toString('hex');

  // Check existing lock files (new DATA_DIR lock + legacy ROOT_DIR lock).
  for (const lockPath of [PID_FILE, LEGACY_PID_FILE]) {
    const existing = readLockInfo(lockPath);
    if (!existing || existing.pid === process.pid) continue;
    if (isExpectedDaemonProcess(existing.pid, lockPath)) {
      if (!replaceExisting) {
        log(`Daemon already running (PID ${existing.pid}).`);
        return;
      }
      try {
        process.kill(existing.pid, 'SIGTERM');
        await waitForProcessExit(existing.pid, 3500);
      } catch {}
    }
    if (lockPath === LEGACY_PID_FILE && !isPidAlive(existing.pid)) {
      try { fs.unlinkSync(lockPath); } catch {}
    }
  }

  let currentPort = readCdpPort();
  const writeOwnLock = () => {
    writeLockInfo(PID_FILE, {
      pid: process.pid,
      token: ownerToken,
      startedAt: Date.now(),
      cdpPort: currentPort,
      rootDir: ROOT_DIR,
    });
  };
  writeOwnLock();

  const isCurrentOwner = () => {
    const cur = readLockInfo(PID_FILE);
    return !cur || !cur.token || cur.token === ownerToken;
  };

  const sessions = new Map(); // targetId -> { session, scriptId, lastRuntimeHash, lastConfigKey, lastPushKey, lastLeaseAt }
  let stopping = false;
  let sleepResolve = null;

  const wakeSleep = () => {
    if (sleepResolve) {
      const fn = sleepResolve;
      sleepResolve = null;
      fn();
    }
  };

  const cleanup = async ({ teardownPages = false, exitCode = 0 } = {}) => {
    if (stopping) return;
    stopping = true;
    wakeSleep();
    const entries = [...sessions.values()];
    sessions.clear();

    const perSession = entries.map(async (entry) => {
      try {
        if (entry.scriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }, 1500).catch(() => {});
        }
        if (teardownPages && !entry.session.closed) {
          await entry.session.evaluate(TEARDOWN_EXPRESSION, 1800).catch(() => {});
        }
      } catch {} finally {
        entry.session.close();
      }
    });

    // Bounded overall shutdown deadline so signal exit never hangs on a frozen tab.
    await Promise.race([
      Promise.allSettled(perSession),
      new Promise((r) => setTimeout(r, 2500)),
    ]);

    removeLockIfOwner(PID_FILE, ownerToken);
    process.exit(exitCode);
  };

  const handleSignal = () => {
    const disabled = !isPluginEnabledInHostConfig({ rootDir: ROOT_DIR });
    void cleanup({ teardownPages: disabled });
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    try { process.on(sig, handleSignal); } catch {}
  }
  let stdinIsPipe = false;
  if (managedBySidecar && !process.stdin.isTTY) {
    try {
      const st = fs.fstatSync(0);
      stdinIsPipe = st.isFIFO() || st.isSocket();
    } catch {}
  }
  if (stdinIsPipe) {
    process.stdin.resume();
    process.stdin.once('end', handleSignal);
    process.stdin.once('close', handleSignal);
  }

  log(`Watch daemon started (PID ${process.pid}, mode=${managedBySidecar ? 'sidecar' : 'cli'}). Polling Antigravity CDP & read-only context telemetry...`);

  while (!stopping) {
    if (!isCurrentOwner()) {
      log('Another daemon instance claimed ownership; exiting cleanly without tearing down active windows.');
      await cleanup({ teardownPages: false, exitCode: 0 });
      return;
    }

    if (!isPluginEnabledInHostConfig({ rootDir: ROOT_DIR })) {
      log('Plugin disabled or uninstalled in Antigravity host config; tearing down open windows and exiting.');
      await cleanup({ teardownPages: true, exitCode: 0 });
      return;
    }

    const cfg = readConfig();
    const pollMs = cfg.pollIntervalMs || 2000;
    const leaseMs = Math.max(30000, pollMs * 15);
    const leaseRenewInterval = Math.max(6000, Math.floor(leaseMs / 3));
    const port = readCdpPort();
    if (port && port !== currentPort) {
      currentPort = port;
      writeOwnLock();
    }

    if (port) {
      try {
        const pages = await listEligiblePages(port);
        const liveIds = new Set(pages.map((p) => p.id));

        // Close stale sessions
        for (const [id, entry] of sessions.entries()) {
          if (!liveIds.has(id) || entry.session.closed) {
            entry.session.close();
            sessions.delete(id);
          }
        }

        // This script is shared across windows and future navigations. Start
        // empty and only push config/data belonging to the active document.
        const { expression, runtimeHash, cfgJson } = buildInjectPayload(cfg);
        const configSyncExpr = buildConfigSyncExpression(cfg);
        const heartbeatExpr = buildHeartbeatExpression(ownerToken, leaseMs);

        for (const page of pages) {
          if (stopping) break;
          let entry = sessions.get(page.id);
          if (!entry) {
            try {
              const session = await CdpSession.connect(page.webSocketDebuggerUrl);
              entry = { session, scriptId: null, lastRuntimeHash: '', lastConfigKey: '', lastPushKey: '', lastLeaseAt: 0 };
              session.onClose = () => sessions.delete(page.id);
              sessions.set(page.id, entry);
              log(`Attached window: "${(page.title || 'Antigravity').slice(0, 48)}"`);
            } catch {
              continue;
            }
          }

          try {
            if (entry.lastRuntimeHash !== runtimeHash) {
              if (entry.scriptId) {
                await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
                entry.scriptId = null;
              }
              const added = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: expression }).catch(() => null);
              entry.scriptId = added?.identifier || null;
              await entry.session.evaluate(expression, 8000);
              entry.lastRuntimeHash = runtimeHash;
              entry.lastConfigKey = '';
              entry.lastPushKey = '';
              entry.lastLeaseAt = 0;
            }

            // Renew page-side heartbeat lease independently of telemetry changes.
            const now = Date.now();
            if (now - entry.lastLeaseAt >= leaseRenewInterval) {
              const hb = await entry.session.evaluate(heartbeatExpr, 2500);
              if (hb && hb.unmounted) {
                entry.lastRuntimeHash = '';
                continue;
              }
              if (hb?.ok) entry.lastLeaseAt = now;
            }

            // A page reload can keep the target ID but create a fresh controller.
            const [documentStart, conversationId] = await entry.session.evaluate(
              `[performance.timeOrigin, ${READ_ACTIVE_CONV_EXPRESSION}]`, 2500
            );
            const configKey = `${documentStart}\0${cfgJson}`;
            if (configKey !== entry.lastConfigKey) {
              const synced = await entry.session.evaluate(configSyncExpr, 3000);
              if (synced && synced.unmounted) {
                entry.lastRuntimeHash = '';
                continue;
              }
              if (synced?.ok) entry.lastConfigKey = configKey;
            }

            const telemetry = readActiveTelemetry({ conversationId, allowLatest: false });
            const pushKey = JSON.stringify([documentStart, telemetry]);
            if (pushKey !== entry.lastPushKey) {
              const res = await entry.session.evaluate(boundPush(telemetry), 3000);
              if (res && res.unmounted) {
                entry.lastRuntimeHash = '';
              } else if (res?.ok) {
                entry.lastPushKey = pushKey;
              }
            }
          } catch {
            entry.session.close();
            sessions.delete(page.id);
          }
        }
      } catch {
        // Antigravity may be restarting; retry smoothly next tick
      }
    }

    if (stopping) break;
    await new Promise((resolve) => {
      sleepResolve = resolve;
      // While waiting for the first window this may be the only live handle.
      setTimeout(() => {
        sleepResolve = null;
        resolve();
      }, pollMs);
    });
  }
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
  if (args.has('--status')) {
    console.log(JSON.stringify(await getStatus(), null, 2));
  } else if (args.has('--watch')) {
    await runWatchDaemon({ managedBySidecar: false });
  } else {
    await runOnce();
  }
}
