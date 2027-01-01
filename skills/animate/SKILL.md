---
name: animate
description: Makes a code-rendered animation reel in one of many styles (minecraft, roblox, ps2, sims, vox, kurzgesagt, anthropic, low-poly, stick-figure, graph, map-route, breakdown, dan-koe, minimalistic-graphics, zach-d-films, zach-3d-films). Use when the user runs /animate and specifies a style, e.g. "/animate create a 20s vid in minecraft style". Route to the matching style folder under styles/<name>/ and follow its SKILL.md.
---

# /animate

One animation skill, many styles. Each style lives in `styles/<name>/` with its own `SKILL.md`, `build.py`, and templates. Pick the style the user named, then follow that style's `SKILL.md` exactly, treating `styles/<name>/` as the skill's base directory.

## Available styles
- anthropic
- breakdown
- dan-koe
- graph
- kurzgesagt
- low-poly
- map-route
- minecraft
- minimalistic-graphics
- ps2
- roblox
- sims
- stick-figure
- vox
- zach-3d-films
- zach-d-films

## Routing
1. Parse the requested style from the prompt (e.g. "in minecraft style" → minecraft).
2. If no style is specified or it is ambiguous, ask the user which style to use, listing the available styles above. Do not proceed until a style is chosen.
3. Set `SKILL_DIR` to `<base directory of this skill>/styles/<style>`.
4. Read and follow `styles/<style>/SKILL.md` from there, with that folder as base directory.
5. The kit is at `<base directory of this skill>/../../../kit` (repo-root `kit\`, also reachable as `.opencode/kit` in the vidgen layout).

## Pipeline override — the silent mp4 is NOT the deliverable (supersedes every style's "hand over the mp4")

Every style engine renders **silent** picture (1080x1920, 30 fps, no audio stream). Where a style's `SKILL.md` says to hand over its mp4 as the finished reel, that ending is superseded here: the style mp4 is a silent intermediate, and the deliverable is the muxed file produced by the shared pipeline. A finished reel always ends with `tools\audio\mux.mjs`.

Run from the vidgen repo root (`D:\source\vidgen`) in PowerShell:

0. Health check first: `node tools\doctor.mjs` — fix any FAIL before rendering.
1. Picture: `node tools\video\picture.mjs <style> <spec.json>` (HyperFrames styles) or `node tools\video\picture.mjs stick-figure <reel-dir>` — produces the silent mp4 plus a `<name>.picture.json` manifest (style, engine, duration, 1080x1920@30, no audio). Preview stick-figure with `node tools\video\render.mjs stills <reel-dir> 1.5,4.2,9.0` before a full render. (zach-* styles: follow the style's engine-direct flow for now.)
2. Voice (optional per reel): `node tools\voice\voice.mjs say --script <reel>\script.json --voice am_michael --speed 1.12 --out <reel>\voice\audio --align`
3. Music/SFX: `node tools\audio\render.mjs <reel>\<name>.audio.json --out <reel>\audio`
4. Mix voice over the bed (skip if no voiceover): `node tools\voice\voice.mjs mix --bed <reel>\audio\mix.wav --voice <reel>\voice\audio\vo.wav --out <reel>\audio\voiced-mix.wav --start 0.45 --duration <seconds>`
5. Mux (always last): `node tools\audio\mux.mjs --cue <reel>\<name>.audio.json --video <silent.mp4> --audio <reel>\audio\voiced-mix.wav --out <reel>\<name>.mp4`

Voice is optional (music-only or voice-only reels are valid); a truly silent final mp4 is not. Never present silence as a style/aesthetic choice.

## Windows prerequisites (merged from the former vidgen-pipeline skill)

- This repo is Windows/PowerShell only. **Do not use `make.sh`, `install.sh`, `kit/setup.sh`, or the stick-figure engine's `audio.py` / `tts_kokoro.py`** — they describe a POSIX flow that does not match this machine. The supported entry points are `install.ps1` and the `kit\setup*.ps1` scripts.
- All generated output goes under `reels\<name>\` (with `audio/`, `voice/`, `stills/`, `script.json`, `<name>.audio.json`). `output\` is legacy/smoke-test only.
- A stick-figure reel folder holds its source (`web\`, `script.json`, captions) copied from `styles/stick-figure/engine/template/`; `render.js` must run with cwd = the reel folder (`tools\video\render.mjs` / `picture.mjs` handle this).
- Setup/repair: run `install.ps1` at the repo root, or the individual `kit\setup.ps1` (picture), `kit\setup-voice.ps1` (voice), `kit\setup-audio.ps1` (audio). Verify with `node tools\doctor.mjs`.
