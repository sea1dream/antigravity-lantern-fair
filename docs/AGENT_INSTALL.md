# Agent Installation Guide · 上元灯市 (`antigravity-lantern-fair`)

> This document is written for external AI coding agents (Claude Code, Codex, Cursor, etc.). Follow the steps in order, use the structured checks below, and report the final status concisely to the user.
>
> **Note for agents running inside Antigravity itself**: Antigravity's built-in safety policy normally prohibits an agent from attaching to or injecting into its own host process via CDP. Do not attempt to bypass that boundary—instead, you may audit the code or run `npm test`, and give the user the one-line terminal command below to run in their own system shell.

## Overview & Safety Invariants

- **Architecture**: Standard Antigravity **Plugin + Sidecar** (`plugin.json` + `sidecars/daemon/sidecar.json` + `assets/logo.svg`), **zero** MCP servers, **zero** `hooks.json`, **zero** `rules/`, **zero** npm dependencies (do **not** run `npm install`).
- **Install & Data Paths**:
  - Plugin bundle (read-only after install): `~/.gemini/config/plugins/antigravity-lantern-fair/`
  - Writable state (lock, logs, optional `config.json`): host-provided plugin data directory, usually `~/.gemini/antigravity/plugin_data/antigravity-lantern-fair/` (legacy fallback: `~/.gemini/antigravity/sidecar_data/antigravity-lantern-fair/`)
- **No host file mutation**: Never modify Antigravity's application bundle, `.asar`, host `config.json`, or conversation SQLite databases. Telemetry is strictly read-only (`readOnly: true` + `PRAGMA query_only = ON`).
- **No unsolicited restarts**: Never kill or restart Antigravity itself unless the user explicitly asks you to.
- **Dual clean uninstall**: Disabling/uninstalling in Antigravity's Plugins UI triggers daemon teardown + page-side heartbeat lease auto-cleanup (~30s fallback even on abrupt kill). CLI uninstall (`sh ./install.sh --uninstall`) stops the verified daemon, cleans all windows, and removes the plugin directory.

---

## Step 1: Locate the Repository

- If you are already inside the repository (confirm `package.json` has `"name": "antigravity-lantern-fair"`), work in the current directory.
- Otherwise, clone the repository to a temporary or local path and `cd` into it before running the commands below. (After `install.sh` copies the lean bundle into `~/.gemini/config/plugins/antigravity-lantern-fair/`, the source clone is no longer required at runtime.)

---

## Step 2: Pre-Flight Environment Check

Run these read-only checks first:

```sh
npm test
sh ./install.sh --status
```

Evaluate the results:

1. **Node.js runtime**: `install.sh` automatically checks for `node >= 22.13.0` and falls back to Antigravity's bundled `agy-node`. If neither is found, stop and ask the user to install Node.js `>= 22.13` or launch Antigravity first.
2. **`npm test`**: Must exit with code `0` (core tests + telemetry binding + lifecycle/teardown tests). If it fails, stop and report the failure.
3. **`sh ./install.sh --status`**: Outputs structured JSON:

```json
{
  "plugin": "antigravity-lantern-fair",
  "pluginDir": ".../.gemini/config/plugins/antigravity-lantern-fair",
  "pluginInstalled": false,
  "pluginEnabledInHost": true,
  "dataDir": ".../.gemini/antigravity/plugin_data/antigravity-lantern-fair",
  "cdpPort": 9222,
  "eligibleWindows": 1,
  "daemonPid": null,
  "daemonRunning": false,
  "sqliteReadOnlyAvailable": true,
  "latestTelemetry": { ... }
}
```

Use this decision table:

| Condition | Action |
| --- | --- |
| `pluginEnabledInHost === false` | Proceed to sync files if upgrading, then tell the user to re-enable **上元灯市 · Antigravity Lantern Fair** in Antigravity's Plugins UI (never hand-edit `~/.gemini/config/config.json`). |
| `cdpPort === null` | You may still sync the plugin files, or stop and tell the user Antigravity is not running with a CDP debugging port (`--remote-debugging-port=9222` or `AG_CDP_PORT=<port>`). Offer `npm run preview` (`http://127.0.0.1:4277/`) if they only want a browser preview. |
| `cdpPort !== null` and `eligibleWindows === 0` | Ask the user to open an Antigravity workspace window, then re-run status. |
| `cdpPort !== null` and `eligibleWindows >= 1` | Proceed to Step 3. |

> If the user specified a custom CDP port, prefix commands with `AG_CDP_PORT=<port>`.

---

## Step 3: Install & Activate

### Mode A: Antigravity Plugin + Sidecar (Recommended / Default)

- **macOS / Linux (remote one-liner, no manual clone required)**:
  ```sh
  curl -fsSL https://raw.githubusercontent.com/sea1dream/antigravity-lantern-fair/main/install.sh | sh
  ```
- **macOS / Linux (from local checkout)**:
  ```sh
  sh ./install.sh
  ```
- **Windows (PowerShell)**:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  ```
  (Auto-detects Node.js `>= 22.13` or Antigravity's bundled `agy-node.exe`; equivalent to `npm run install:plugin`, status via `.\install.ps1 -Status`, uninstall via `.\install.ps1 -Uninstall`.)

This syncs the lean plugin bundle to `~/.gemini/config/plugins/antigravity-lantern-fair/`, replaces any older verified daemon, and starts the Sidecar daemon immediately so open windows get the skin right away.

### Mode B: One-Shot Inject (No Plugin Install / No Background Process)

Use only when the user explicitly asks to try once without installing a plugin:

```sh
npm run inject
```

### Mode C: Local Browser Preview Only

Use when the user only wants to preview without connecting to Antigravity:

```sh
npm run preview
```

Then report `http://127.0.0.1:4277/` (composer preview) and `http://127.0.0.1:4277/full-ui.html` (full-UI dark/light comparison) to the user.

---

## Step 4: Optional Configuration

Only create a user `config.json` if the user asks to customize settings:

```sh
mkdir -p ~/.gemini/antigravity/plugin_data/antigravity-lantern-fair
cp config.example.json ~/.gemini/antigravity/plugin_data/antigravity-lantern-fair/config.json
# On an older host that still stores sidecar data elsewhere, use that existing
# dataDir reported by `--status` instead; the plugin automatically prefers it.
```

Supported keys: `enabled`, `fullUiEnabled`, `fullUiAmbientLanterns`, `friezeAlwaysVisible`, `sparksEnabled`, `fireworksEnabled`, `contextMeterEnabled`, `cacheGlowEnabled`, `targetFps` (`15`–`120`), `pollIntervalMs` (`800`–`15000`). The running daemon hot-reloads changes automatically on the next poll tick.

---

## Step 5: Verify Installation

- **For Plugin + Sidecar (Mode A)**:
  ```sh
  sh ./install.sh --status
  tail -n 20 ~/.gemini/antigravity/plugin_data/antigravity-lantern-fair/daemon.log
  ```
  Success criteria:
  - `pluginInstalled` is `true` and `pluginEnabledInHost` is `true`.
  - `daemonRunning` is `true` and `daemonPid` is a positive integer.
  - `eligibleWindows >= 1` and `daemon.log` shows `Attached window:` with no fatal errors.

- **For One-Shot Inject (Mode B)**:
  - Command exited `0` and stdout includes `"ok":true` with `"mounted":true` or `"reused":true`.

Report to the user:
1. Plugin install path (`~/.gemini/config/plugins/antigravity-lantern-fair/`) and active window count.
2. How to disable/uninstall anytime: toggle/uninstall **上元灯市** in Antigravity's Plugins UI, or run `sh ~/.gemini/config/plugins/antigravity-lantern-fair/install.sh --uninstall` (add `--purge-data` to also clear logs/config).

---

## Uninstall / Troubleshooting

- **Complete CLI uninstall** (stops verified daemon, cleans all windows, removes plugin directory):
  ```sh
  # macOS / Linux
  sh ~/.gemini/config/plugins/antigravity-lantern-fair/install.sh --uninstall
  ```
  ```powershell
  # Windows (PowerShell)
  powershell -ExecutionPolicy Bypass -File "$HOME\.gemini\config\plugins\antigravity-lantern-fair\install.ps1" -Uninstall
  ```
- **Also purge saved config and logs**:
  ```sh
  # macOS / Linux
  sh ~/.gemini/config/plugins/antigravity-lantern-fair/install.sh --uninstall --purge-data
  ```
  ```powershell
  # Windows (PowerShell)
  powershell -ExecutionPolicy Bypass -File "$HOME\.gemini\config\plugins\antigravity-lantern-fair\install.ps1" -Uninstall -PurgeData
  ```
- **Custom port file path**: Set `AG_DEVTOOLS_PORT_FILE=/path/to/DevToolsActivePort` or `AG_CDP_PORT=<port>`.
