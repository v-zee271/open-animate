# Windows picture-engine setup. Safe to run again (everything present is skipped).
#   powershell -ExecutionPolicy Bypass -File kit\setup.ps1
# Installs: ffmpeg, kit\node_modules (three.js + Playwright), a Chrome/Chromium,
# GSAP, and warms up HyperFrames. Voice lives in setup-voice.ps1, audio in setup-audio.ps1.
$ErrorActionPreference = 'Stop'
$KIT = $PSScriptRoot
function Say($m) { Write-Host $m -ForegroundColor Cyan }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }
Refresh-Path
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Say 'ffmpeg missing: installing with winget'
  winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
  if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { throw 'ffmpeg installed but not on PATH yet: open a new terminal and run this again' }
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'Node.js 22+ is missing: winget install OpenJS.NodeJS.LTS' }
$nodeMajor = ((node --version) -replace '^v','' -split '\.')[0]
if ([int]$nodeMajor -lt 22) { throw "Node $nodeMajor found; HyperFrames needs Node >= 22 (22.19+ recommended): winget upgrade OpenJS.NodeJS.LTS" }

# Real Python 3.12 for the HyperFrames build.py files (skip the Microsoft Store stub;
# `py -3` may resolve to a newer Python without wheels for this stack).
$pyExe = $null; $pyArgs = @()
$ErrorActionPreference = 'Continue'
foreach ($c in @(@('py', '-3.12'), @('python'))) {
  if (Get-Command $c[0] -ErrorAction SilentlyContinue) {
    $rest = @($c | Select-Object -Skip 1)
    $v = (& $c[0] @rest '-c' 'import sys;print(sys.version_info[:2])' 2>$null | Out-String).Trim()
    if ($v -match '\(3, 12\)' -or $v -match '\(3, 1[1-3]\)') { $pyExe = $c[0]; $pyArgs = $rest; break }
    if (-not $pyExe -and $v -match '^\(') { $pyExe = $c[0]; $pyArgs = $rest }
  }
}
$ErrorActionPreference = 'Stop'
if (-not $pyExe) {
  Say 'Python missing: installing 3.12 with winget'
  winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
  $pyExe = 'py'; $pyArgs = @('-3.12')
  $v = (& $pyExe @pyArgs '-c' 'import sys;print(sys.version_info[1])' 2>$null | Out-String).Trim()
  if ($v -notmatch '^\d+$') { throw 'Python 3.12 installed but not usable yet: open a new terminal and run this again' }
}

Push-Location $KIT
try {
  Say 'installing three.js and Playwright into kit\node_modules'
  npm install --silent --no-audit --no-fund
  if (Test-Path "$env:ProgramFiles\Google\Chrome\Application\chrome.exe") {
    Say 'using your installed Chrome (skipping Playwright Chromium download)'
  } else {
    Say "installing Playwright's Chromium"
    npx --yes playwright install chromium
  }

  New-Item -ItemType Directory -Force "$KIT\vendor" | Out-Null
  if (-not (Test-Path "$KIT\vendor\gsap.min.js") -or (Get-Item "$KIT\vendor\gsap.min.js").Length -eq 0) {
    Say 'fetching GSAP'
    curl.exe -fsSL https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js -o "$KIT\vendor\gsap.min.js"
  }
  Say 'warming up HyperFrames'
  $ErrorActionPreference = 'Continue'
  npx --yes hyperframes@0.8.34 --version 2>$null | Out-Null
  $ErrorActionPreference = 'Stop'
} finally { Pop-Location }
Say 'picture engine ready (voice: kit\setup-voice.ps1, audio: kit\setup-audio.ps1)'
