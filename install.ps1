# 上元灯市 (Antigravity Lantern Fair) — Windows PowerShell Plugin + Sidecar Installer (Zero Dependencies)
# Usage:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1                  # Install & start daemon
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Status          # Inspect plugin/CDP/daemon status
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall       # Stop daemon, restore UI, remove plugin
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall -PurgeData
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Once            # One-shot inject without installing
param(
  [switch]$Uninstall,
  [switch]$PurgeData,
  [switch]$Status,
  [switch]$Once,
  [switch]$Help
)

$ErrorActionPreference = 'Stop'

function Test-ValidNode([string]$ExePath) {
  if (-not $ExePath -or -not (Test-Path -LiteralPath $ExePath)) { return $false }
  try {
    $ok = & $ExePath -p "const [maj,min]=process.versions.node.split('.').map(Number); maj>22||(maj===22&&min>=13)" 2>$null
    return ($ok -eq 'true')
  } catch {
    return $false
  }
}

function Find-NodeRuntime {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and (Test-ValidNode $cmd.Source)) {
    return $cmd.Source
  }
  $appData = if ($env:ANTIGRAVITY_USER_DATA_DIR) { $env:ANTIGRAVITY_USER_DATA_DIR } else { Join-Path $env:APPDATA 'Antigravity' }
  $candidates = @(
    (Join-Path $appData 'bin\agy-node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\bin\agy-node.exe')
  )
  foreach ($candidate in $candidates) {
    if (Test-ValidNode $candidate) { return $candidate }
  }
  return $null
}

$runtime = Find-NodeRuntime
if (-not $runtime) {
  Write-Error '[lantern-fair] Node.js >= 22.13 or Antigravity bundled agy-node.exe not found. Please install Node.js 22.13+ first.'
  exit 1
}

$rootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$installer = Join-Path $rootDir 'src\install-plugin.mjs'
$injector = Join-Path $rootDir 'src\inject.mjs'

if ($Help) {
  & $runtime $installer --help
} elseif ($Status) {
  & $runtime $installer --status
} elseif ($Once) {
  & $runtime $injector
} elseif ($Uninstall) {
  $argsList = @($installer, '--uninstall')
  if ($PurgeData) { $argsList += '--purge-data' }
  & $runtime @argsList
} else {
  & $runtime $installer --install
}
exit $LASTEXITCODE
