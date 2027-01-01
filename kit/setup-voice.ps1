# Windows voice setup: kit\.venv (Python 3.12) + Kokoro-82M + Parakeet word timings.
# Safe to run again (everything present is skipped; models are ~1 GB, downloaded once).
#   powershell -ExecutionPolicy Bypass -File kit\setup-voice.ps1
# Python is PINNED to 3.12: `py -3` can pick a newer Python (e.g. 3.15) that has no
# kokoro-onnx / sherpa-onnx wheels. The venv in kit\.venv is used by tools\voice\voice.mjs.
$ErrorActionPreference = 'Continue'
$KIT = $PSScriptRoot
function Say($m) { Write-Host $m -ForegroundColor Cyan }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }
Refresh-Path

$VPY = "$KIT\.venv\Scripts\python.exe"
if (-not (Test-Path $VPY)) {
  $pyArgs = $null
  if (Get-Command py -ErrorAction SilentlyContinue) {
    $v = (& py -3.12 -c 'import sys;print(sys.version_info[1])' 2>$null | Out-String).Trim()
    if ($v -match '^\d+$') { $pyArgs = @('-3.12') }
  }
  if (-not $pyArgs) {
    Say 'Python 3.12 missing: installing with winget'
    winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
    Refresh-Path
    $v = (& py -3.12 -c 'import sys;print(sys.version_info[1])' 2>$null | Out-String).Trim()
    if ($v -notmatch '^\d+$') { throw 'Python 3.12 installed but not usable yet: open a new terminal and run this again' }
    $pyArgs = @('-3.12')
  }
  Say 'making kit\.venv with Python 3.12'
  & py @pyArgs -m venv "$KIT\.venv"
  if (-not (Test-Path $VPY)) { throw "venv creation failed (looked for $VPY)" }
}
$ErrorActionPreference = 'Stop'
Say 'installing voice packages into kit\.venv'
& $VPY -m pip install -q --upgrade pip
& $VPY -m pip install -q numpy scipy soundfile kokoro-onnx sherpa-onnx espeakng-loader

$M = "$KIT\models"; New-Item -ItemType Directory -Force $M | Out-Null
Say 'downloading the voice and word-timing models (about 1 GB, once; skipped if present)'
if (-not (Test-Path "$M\kokoro-v1.0.onnx")) { curl.exe -fL -o "$M\kokoro-v1.0.onnx" https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx }
if (-not (Test-Path "$M\voices-v1.0.bin"))  { curl.exe -fL -o "$M\voices-v1.0.bin"  https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin }
if (-not (Get-ChildItem $M -Directory -Filter 'sherpa-onnx-nemo-parakeet*' -ErrorAction SilentlyContinue)) {
  curl.exe -fL -o "$M\p.tar.bz2" https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2
  & $VPY -c "import tarfile,sys; tarfile.open(sys.argv[1]).extractall(sys.argv[2])" "$M\p.tar.bz2" $M
  Remove-Item "$M\p.tar.bz2"
}
Say 'voice ready'
