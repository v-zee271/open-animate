#!/usr/bin/env node
// tools/video/render.mjs — wrapper around the stick-figure engine renderer.
// Run from the vidgen repo root:
//   node tools\video\render.mjs stills reels\myreel 1.5,4.2,9.0
//   node tools\video\render.mjs video reels\myreel myreel-silent.mp4
// It sets NODE_PATH, resolves a browser (CHROME env -> system Chrome -> Playwright shell),
// and runs the engine's render.js from inside the reel folder so web/ loads correctly.
// Engine/kit paths are derived from this file's real location (vendor repo), not cwd.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const CWD = path.resolve('.');
const VIDEO_DIR = path.dirname(fileURLToPath(import.meta.url));
const VENDOR = path.resolve(VIDEO_DIR, '..', '..');
const KIT = path.join(VENDOR, 'kit');
const NODE_MODS = path.join(KIT, 'node_modules');
const STYLE = 'stick-figure';
const ENGINE_RENDER_JS = path.join(VENDOR, 'skills', 'animate', 'styles', STYLE, 'engine', 'tools', 'render.js');

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('Usage: node tools\\video\\render.mjs <stills|segments|video> <reel-folder> [<render-args>...]');
  console.error('  e.g. node tools\\video\\render.mjs stills reels\\myreel 1.5,4.2,9.0');
  console.error('       node tools\\video\\render.mjs video   reels\\myreel myreel-silent.mp4');
  process.exit(2);
}

const [mode, reel, ...renderArgs] = args;
const reelAbs = path.resolve(CWD, reel);
if (!fs.existsSync(reelAbs)) { console.error(`reel folder not found: ${reelAbs}`); process.exit(1); }
if (!fs.existsSync(path.join(reelAbs, 'web', 'index.html'))) { console.error(`reel ${reelAbs} has no web/index.html`); process.exit(1); }

// NODE_PATH so Playwright (and kit deps) resolve from kit\node_modules
process.env.NODE_PATH = NODE_MODS;

// Resolve browser: CHROME env -> system Chrome -> Playwright headless shell
const chromeCandidates = [
  process.env.CHROME,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
].filter(Boolean);
for (let i = chromeCandidates.length - 1; i >= 0; i--) {
  if (chromeCandidates[i].endsWith('ms-playwright')) {
    const base = chromeCandidates[i];
    let shell = null;
    try {
      for (const d of fs.readdirSync(base)) {
        if (!d.startsWith('chromium_headless_shell-')) continue;
        const p = path.join(base, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
        if (fs.existsSync(p)) shell = p;
      }
    } catch {}
    if (shell) chromeCandidates[i] = shell; else chromeCandidates.splice(i, 1);
  }
}
const chrome = chromeCandidates.find(c => fs.existsSync(c));
if (!chrome) { console.error('No usable browser found. Set CHROME env to a Chrome/Chromium executable.'); process.exit(1); }
process.env.CHROME = chrome;

if (!fs.existsSync(ENGINE_RENDER_JS)) { console.error(`engine render.js not found: ${ENGINE_RENDER_JS}`); process.exit(1); }

const result = spawnSync(process.execPath, [ENGINE_RENDER_JS, mode, ...renderArgs], {
  cwd: reelAbs,
  env: process.env,
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
