# One-shot Windows installer for this repo (the single maintained copy of the vidgen pipeline).
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1                 # everything
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipVoice      # picture + audio only
#
# What it does, in order:
#   1. Backs up any pre-existing REAL copies of the animate / vidgen-pipeline skills (and a real
#      vidgen\tools dir) into .opencode\skills\bck\ as incrementing zips. Junctions already
#      pointing at this repo are left alone, so re-running backs up nothing.
#   2. Runs kit\setup.ps1 (picture), kit\setup-voice.ps1 and kit\setup-audio.ps1.
#   3. Junctions .opencode\skills\animate, .opencode\kit and vidgen\tools into this repo.
#      (vidgen-pipeline is merged into animate + AGENTS.md, so its real dir is removed after backup.)
#   4. Runs tools\doctor.mjs and prints a summary.
# Designed for this layout: <vidgen>\.opencode\_vendor\claude-animation-skills\
param([switch]$SkipPicture, [switch]$SkipVoice, [switch]$SkipAudio)
$ErrorActionPreference = 'Stop'
$Vendor = $PSScriptRoot
$Vidgen = [IO.Path]::GetFullPath((Join-Path $Vendor '..\..\..'))
$SkillsDir = Join-Path $Vidgen '.opencode\skills'
$BckDir = Join-Path $SkillsDir 'bck'
function Say($m) { Write-Host $m -ForegroundColor Cyan }
function Warn($m) { Write-Host $m -ForegroundColor Yellow }

function Test-IsLink($path) {
  $item = Get-Item $path -Force -ErrorAction SilentlyContinue
  return ($item -and ($item.LinkType -eq 'Junction' -or $item.LinkType -eq 'SymbolicLink'))
}
function Test-LinkPointsTo($path, $target) {
  if (-not (Test-IsLink $path)) { return $false }
  $linkTarget = [IO.Path]::GetFullPath((Get-Item $path -Force).Target[0])
  $want = [IO.Path]::GetFullPath($target)
  return ($linkTarget.TrimEnd('\') -ieq $want.TrimEnd('\'))
}
function Next-BackupPath($base) {
  New-Item -ItemType Directory -Force $BckDir | Out-Null
  $candidate = Join-Path $BckDir "$base.zip"
  $n = 1
  while (Test-Path $candidate) { $candidate = Join-Path $BckDir "$base$n.zip"; $n++ }
  return $candidate
}
function Backup-RealDir($path, $base) {
  # Robocopy staging with /XJ so junctions inside (the old junctioned styles) are not followed.
  $stage = Join-Path $env:TEMP ("vidgen-backup-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $stage | Out-Null
  $oldPref = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  & robocopy $path $stage /E /XJ /XD node_modules bck /NFL /NDL /NJH /NJS | Out-Null
  $rc = $LASTEXITCODE
  $ErrorActionPreference = $oldPref
  if ($rc -ge 8) { Remove-Item $stage -Recurse -Force; throw "backup robocopy failed for $path (code $rc)" }
  $dest = Next-BackupPath $base
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $dest
  Remove-Item $stage -Recurse -Force
  Say "backed up $path -> $dest"
  return $dest
}
function Ensure-Junction($path, $target) {
  if (Test-LinkPointsTo $path $target) { Say "ok (already linked): $path"; return }
  if (Test-IsLink $path) {
    Say "replacing wrong link $path"
    cmd /c rmdir "$path" | Out-Null
  } elseif (Test-Path $path) {
    $full = [IO.Path]::GetFullPath($path)
    $parent = [IO.Path]::GetFullPath((Split-Path $path -Parent))
    if (-not $full.StartsWith($parent, [StringComparison]::OrdinalIgnoreCase)) { throw "refusing to remove unexpected path $full" }
    Say "removing real dir (already backed up): $path"
    Remove-Item $full -Recurse -Force
  }
  New-Item -ItemType Directory -Force (Split-Path $path -Parent) | Out-Null
  New-Item -ItemType Junction -Path $path -Target $target | Out-Null
  Say "linked: $path -> $target"
}

Set-Location $Vendor
Say "vendor: $Vendor"
Say "vidgen: $Vidgen"

# 1) Backups of real dirs that the junctions would replace.
$animatePath = Join-Path $SkillsDir 'animate'
if ((Test-Path $animatePath) -and -not (Test-LinkPointsTo $animatePath (Join-Path $Vendor 'skills\animate'))) {
  Backup-RealDir $animatePath 'animate-skills' | Out-Null
}
$pipelinePath = Join-Path $SkillsDir 'vidgen-pipeline'
if ((Test-Path $pipelinePath) -and -not (Test-LinkPointsTo $pipelinePath $Vendor)) {
  Backup-RealDir $pipelinePath 'vidgen-pipeline' | Out-Null
}
$toolsPath = Join-Path $Vidgen 'tools'
if ((Test-Path $toolsPath) -and -not (Test-LinkPointsTo $toolsPath (Join-Path $Vendor 'tools'))) {
  Backup-RealDir $toolsPath 'tools' | Out-Null
}

# 2) Dependencies.
if (-not $SkipPicture) { & powershell -ExecutionPolicy Bypass -File (Join-Path $Vendor 'kit\setup.ps1'); if ($LASTEXITCODE -ne 0) { throw 'kit\setup.ps1 failed' } }
if (-not $SkipVoice)   { & powershell -ExecutionPolicy Bypass -File (Join-Path $Vendor 'kit\setup-voice.ps1'); if ($LASTEXITCODE -ne 0) { throw 'kit\setup-voice.ps1 failed' } }
if (-not $SkipAudio)   { & powershell -ExecutionPolicy Bypass -File (Join-Path $Vendor 'kit\setup-audio.ps1'); if ($LASTEXITCODE -ne 0) { throw 'kit\setup-audio.ps1 failed' } }

# 3) Junctions (the only "installed" state; everything editable lives in this repo).
Ensure-Junction $animatePath (Join-Path $Vendor 'skills\animate')
Ensure-Junction (Join-Path $Vidgen '.opencode\kit') (Join-Path $Vendor 'kit')
Ensure-Junction $toolsPath (Join-Path $Vendor 'tools')
if ((Test-Path $pipelinePath) -and -not (Test-IsLink $pipelinePath)) {
  Say 'removing merged vidgen-pipeline skill dir (content now in skills\animate\SKILL.md + AGENTS.md)'
  Remove-Item $pipelinePath -Recurse -Force
}

# 4) Health check.
Say 'running doctor'
& node (Join-Path $Vidgen 'tools\doctor.mjs')
if ($LASTEXITCODE -ne 0) { Warn 'doctor reported FAIL items above; fix them or re-run the matching kit\setup*.ps1' }
Say 'install complete. Next: node tools\doctor.mjs, then make a reel per AGENTS.md.'
