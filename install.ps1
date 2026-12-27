<#
.SYNOPSIS
  Sporos Viewport — Zero-Dependency Windows Internet Installer (PowerShell)

.DESCRIPTION
  Downloads Sporos Viewport, installs the offline-first viewer + demo .sporos bundles
  using Windows' built-in .NET HttpListener (zero Node.js, Python, or compiler required),
  adds sporos-viewport.cmd to your User PATH, and creates Start Menu & Desktop shortcuts.

.EXAMPLE
  irm https://raw.githubusercontent.com/yargnad/Sporos/main/install.ps1 | iex

.EXAMPLE
  .\install.ps1 -Source "C:\Downloads\sporos-viewport.zip"
  .\install.ps1 -Uninstall
#>
param(
  [string]$Source = $(if ($env:SPOROS_ARCHIVE_URL) { $env:SPOROS_ARCHIVE_URL } else { "https://github.com/yargnad/Sporos/releases/latest/download/sporos-viewport.zip" }),
  [string]$Prefix = "$env:LOCALAPPDATA\SporosViewport",
  [int]$Port = 41730,
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$AppVersion = "0.5.0"

function Write-Info($msg) { Write-Host "[sporos] $msg" -ForegroundColor Yellow }
function Write-Ok($msg)   { Write-Host "[sporos] $msg" -ForegroundColor Green }

$ProgramsDir       = [Environment]::GetFolderPath("Programs")
$DesktopDir        = [Environment]::GetFolderPath("Desktop")
$StartMenuShortcut = Join-Path $ProgramsDir "Sporos Viewport.lnk"
$DesktopShortcut   = if ($DesktopDir) { Join-Path $DesktopDir "Sporos Viewport.lnk" } else { "" }

if ($Uninstall) {
  Write-Info "Uninstalling Sporos Viewport..."
  if (Test-Path $Prefix) { Remove-Item -Recurse -Force $Prefix }
  if (Test-Path $StartMenuShortcut) { Remove-Item -Force $StartMenuShortcut }
  if ($DesktopShortcut -and (Test-Path $DesktopShortcut)) { Remove-Item -Force $DesktopShortcut }
  Write-Ok "Sporos Viewport uninstalled cleanly."
  exit 0
}

Write-Info "Installing Sporos Viewport v$AppVersion (Windows — Zero Dependencies) into $Prefix ..."

$WorkDir = Join-Path $env:TEMP ("sporos-install-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $WorkDir -Force | Out-Null

try {
  $ArchivePath = Join-Path $WorkDir "sporos.zip"
  if (Test-Path $Source) {
    Write-Info "Using local archive: $Source"
    Copy-Item $Source $ArchivePath
  } else {
    Write-Info "Downloading $Source ..."
    try {
      Invoke-WebRequest -Uri $Source -OutFile $ArchivePath -UseBasicParsing
    } catch {
      $Fallback = "https://github.com/yargnad/Sporos/archive/refs/heads/main.zip"
      Write-Info "Release archive unavailable; falling back to $Fallback ..."
      Invoke-WebRequest -Uri $Fallback -OutFile $ArchivePath -UseBasicParsing
    }
  }

  $ExtractDir = Join-Path $WorkDir "src"
  Expand-Archive -Path $ArchivePath -DestinationPath $ExtractDir -Force

  $ViewportIndex = Get-ChildItem -Path $ExtractDir -Recurse -Filter "index.html" |
    Where-Object { $_.Directory.Name -eq "viewport" } |
    Select-Object -First 1
  if (-not $ViewportIndex) {
    $ManifestFile = Get-ChildItem -Path $ExtractDir -Recurse -Filter "manifest.webmanifest" | Select-Object -First 1
    if ($ManifestFile) { $ViewportIndex = Get-Item (Join-Path $ManifestFile.Directory.FullName "index.html") }
  }
  if (-not $ViewportIndex -or -not (Test-Path $ViewportIndex.FullName)) {
    throw "Could not locate Sporos Viewport (index.html) inside the archive."
  }

  $ViewportSrc = $ViewportIndex.Directory.FullName
  $SrcRoot     = $ViewportIndex.Directory.Parent.FullName

  if (Test-Path "$Prefix\viewport") { Remove-Item -Recurse -Force "$Prefix\viewport" }
  New-Item -ItemType Directory -Path "$Prefix\viewport" -Force | Out-Null
  Copy-Item -Recurse -Force "$ViewportSrc\*" "$Prefix\viewport\"

  # Optional CLI & spec files if present in full repo archive
  if ((Test-Path "$SrcRoot\cli") -and (Test-Path "$SrcRoot\lib")) {
    New-Item -ItemType Directory -Path "$Prefix\cli", "$Prefix\lib" -Force | Out-Null
    Copy-Item -Recurse -Force "$SrcRoot\cli\*" "$Prefix\cli\"
    Copy-Item -Recurse -Force "$SrcRoot\lib\*" "$Prefix\lib\"
    if (Test-Path "$SrcRoot\spec") {
      New-Item -ItemType Directory -Path "$Prefix\spec" -Force | Out-Null
      Copy-Item -Recurse -Force "$SrcRoot\spec\*" "$Prefix\spec\"
    }
    $CliCmd = @"
@echo off
where node >nul 2>&1
if errorlevel 1 (
  echo The sporos authoring CLI requires Node.js 20+. The Sporos Viewport app itself needs NO Node.js!
  exit /b 1
)
node "%~dp0cli\sporos.mjs" %*
"@
    Set-Content -Path "$Prefix\sporos.cmd" -Value $CliCmd -Encoding ASCII
  }

  if (Test-Path "$Prefix\viewport\favicon.ico") {
    Copy-Item "$Prefix\viewport\favicon.ico" "$Prefix\sporos.ico" -Force
  }

  # Zero-dependency PowerShell .NET HttpListener server for Sporos Viewport
  $ServerScript = @'
param(
  [int]$Port = 41730,
  [switch]$NoOpen
)

$ErrorActionPreference = "Stop"
$Root = Join-Path $PSScriptRoot "viewport"
$Url  = "http://127.0.0.1:$Port/"

try {
  $Probe = Invoke-WebRequest -Uri "${Url}version.json" -UseBasicParsing -TimeoutSec 1
  if ($Probe.StatusCode -eq 200) {
    Write-Host "[sporos] Sporos Viewport is already running at $Url" -ForegroundColor Green
    if (-not $NoOpen) { Start-Process $Url }
    exit 0
  }
} catch {}

$Mime = @{
  ".html"        = "text/html; charset=utf-8"
  ".js"          = "text/javascript; charset=utf-8"
  ".mjs"         = "text/javascript; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".svg"         = "image/svg+xml"
  ".png"         = "image/png"
  ".ico"         = "image/x-icon"
  ".sporos"      = "application/zip"
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Url)
$Listener.Start()

Write-Host "[sporos] Serving Sporos Viewport at $Url (Ctrl+C to stop)" -ForegroundColor Green
if (-not $NoOpen) { Start-Process $Url }

try {
  while ($Listener.IsListening) {
    $Ctx = $Listener.GetContext()
    $ReqPath = [System.Uri]::UnescapeDataString($Ctx.Request.Url.AbsolutePath).TrimStart("/")
    if ([string]::IsNullOrWhiteSpace($ReqPath)) { $ReqPath = "index.html" }
    $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $ReqPath))
    $RootFull = [System.IO.Path]::GetFullPath($Root)
    if ($FullPath.StartsWith($RootFull, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path -Path $FullPath -PathType Leaf)) {
      $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
      $Ctx.Response.ContentType = if ($Mime.ContainsKey($Ext)) { $Mime[$Ext] } else { "application/octet-stream" }
      $Ctx.Response.Headers.Add("Cache-Control", "no-store")
      $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
      $Ctx.Response.ContentLength64 = $Bytes.Length
      $Ctx.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    } else {
      $Ctx.Response.StatusCode = 404
    }
    $Ctx.Response.OutputStream.Close()
  }
} finally {
  $Listener.Stop()
  $Listener.Close()
}
'@
  Set-Content -Path "$Prefix\serve-viewport.ps1" -Value $ServerScript -Encoding UTF8

  $LauncherCmd = @"
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve-viewport.ps1" -Port $Port %*
"@
  Set-Content -Path "$Prefix\sporos-viewport.cmd" -Value $LauncherCmd -Encoding ASCII

  # Add to User PATH if not present
  $UserPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
  if ($UserPath -notlike "*$Prefix*") {
    $NewPath = if ([string]::IsNullOrWhiteSpace($UserPath)) { $Prefix } else { "$UserPath;$Prefix" }
    [System.Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
  }

  # Create Start Menu & Desktop Shortcuts (OneDrive-aware & non-fatal, with Sporos icon!)
  $WshShell = New-Object -ComObject WScript.Shell
  $IconLoc = if (Test-Path "$Prefix\sporos.ico") { "$Prefix\sporos.ico,0" } else { "shell32.dll,21" }
  foreach ($LinkPath in @($StartMenuShortcut, $DesktopShortcut)) {
    if (-not $LinkPath) { continue }
    $ParentDir = Split-Path -Parent $LinkPath
    if (-not (Test-Path $ParentDir)) { continue }
    try {
      $Shortcut = $WshShell.CreateShortcut($LinkPath)
      $Shortcut.TargetPath = "powershell.exe"
      $Shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$Prefix\serve-viewport.ps1`" -Port $Port"
      $Shortcut.WorkingDirectory = $Prefix
      $Shortcut.IconLocation = $IconLoc
      $Shortcut.Description = "Sporos Viewport — Post-Quantum Offline Knowledge Viewer"
      $Shortcut.Save()
    } catch {
      Write-Info "Skipped shortcut $LinkPath ($($_.Exception.Message))"
    }
  }

  Write-Ok "============================================================"
  Write-Ok " Sporos Viewport v$AppVersion installed successfully!"
  Write-Ok "============================================================"
  Write-Host "  Start Menu / Desktop : Sporos Viewport"
  Write-Host "  CLI Command          : sporos-viewport"
  Write-Host "  Online PWA           : https://yargnad.github.io/Sporos/"
  Write-Host "  Uninstall            : irm https://raw.githubusercontent.com/yargnad/Sporos/main/install.ps1 | iex -Uninstall"
} finally {
  if (Test-Path $WorkDir) { Remove-Item -Recurse -Force $WorkDir }
}
