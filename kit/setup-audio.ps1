# Windows audio setup: tools\audio\node_modules (Tone.js + node-web-audio-api + jsfxr).
# Safe to run again. Runs the offline smoke test once at the end.
#   powershell -ExecutionPolicy Bypass -File kit\setup-audio.ps1
$ErrorActionPreference = 'Stop'
$KIT = $PSScriptRoot
$VENDOR = Split-Path $KIT -Parent
$AUDIO = Join-Path $VENDOR 'tools\audio'
function Say($m) { Write-Host $m -ForegroundColor Cyan }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }
Refresh-Path
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'Node.js 22+ is missing: winget install OpenJS.NodeJS.LTS' }
$nodeMajor = ((node --version) -replace '^v','' -split '\.')[0]
if ([int]$nodeMajor -lt 22) { throw "Node $nodeMajor found; node-web-audio-api needs Node >= 22: winget upgrade OpenJS.NodeJS.LTS" }
if (-not (Test-Path "$AUDIO\package.json")) { throw "audio tooling not found at $AUDIO (expected tools\audio\package.json in this repo)" }

Push-Location $AUDIO
try {
  Say 'installing Tone.js, node-web-audio-api and jsfxr into tools\audio\node_modules'
  npm install --silent --no-audit --no-fund
  Say 'running the offline audio smoke test'
  node smoke-offline.mjs
} finally { Pop-Location }
Say 'audio ready'
