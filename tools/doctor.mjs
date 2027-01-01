#!/usr/bin/env node
// tools/doctor.mjs — one-command environment check for the vidgen pipeline.
// Run from the vidgen repo root: node tools\doctor.mjs
// Exits 0 when everything PASSes, 1 if anything FAILs.
// All paths derive from this file's real location inside the vendor repo.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const VENDOR = path.resolve(TOOLS_DIR, '..');
const KIT = path.join(VENDOR, 'kit');
const STYLES = path.join(VENDOR, 'skills', 'animate', 'styles');
const VENV_PY = path.join(KIT, '.venv', 'Scripts', 'python.exe');
const NODE_MODS = path.join(KIT, 'node_modules');
const PLAYWRIGHT = path.join(NODE_MODS, 'playwright');
const MODELS = path.join(KIT, 'models');
const STICK_RENDER_JS = path.join(STYLES, 'stick-figure', 'engine', 'tools', 'render.js');
const ZACH_ENGINE = path.join(STYLES, 'zach-d-films', 'engine');
const VOICE_MJS = path.join(TOOLS_DIR, 'voice', 'voice.mjs');
const AUDIO_RENDER_MJS = path.join(TOOLS_DIR, 'audio', 'render.mjs');
const AUDIO_MUX_MJS = path.join(TOOLS_DIR, 'audio', 'mux.mjs');
const AUDIO_NODE_MODS = path.join(TOOLS_DIR, 'audio', 'node_modules');
const PICTURE_MJS = path.join(TOOLS_DIR, 'video', 'picture.mjs');
const SETUP_PS1 = path.join(KIT, 'setup.ps1');
const SETUP_VOICE_PS1 = path.join(KIT, 'setup-voice.ps1');
const SETUP_AUDIO_PS1 = path.join(KIT, 'setup-audio.ps1');
const HYPERFRAMES_PIN = 'hyperframes@0.8.34';

let fails = 0;

function check(name, ok, hint = '') {
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`${mark.padEnd(7)} ${name}` + (ok ? '' : `  — ${hint}`));
  if (!ok) fails++;
}

function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }

function which(cmd) {
  try { execFileSync('where', [cmd], { stdio: 'pipe' }); return true; } catch { return false; }
}

function majorVersion(cmd, args) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    const m = out.match(/(\d+)\./);
    return m ? Number(m[1]) : null;
  } catch { return null; }
}

// --- Node / ffmpeg -------------------------------------------------
check('Node on PATH', which('node'), 'install Node >= 22 and add to PATH');
const nodeMajor = majorVersion('node', ['--version']);
check(`Node >= 22 (found ${nodeMajor ?? '?'})`, nodeMajor !== null && nodeMajor >= 22,
  'HyperFrames 0.8.34 needs Node >= 22.19; install OpenJS.NodeJS.LTS via winget');
check('ffmpeg on PATH', which('ffmpeg'), 'install ffmpeg 9.1 and add to PATH (kit\\setup.ps1 does this)');
check('ffprobe on PATH', which('ffprobe'), 'install ffmpeg and add to PATH');

// --- Kit / Playwright / browser ------------------------------------
check('kit exists', exists(KIT), `expected ${KIT}`);
check('kit node_modules exists', exists(NODE_MODS), `run powershell -ExecutionPolicy Bypass -File "${SETUP_PS1}"`);
check('playwright installed', exists(PLAYWRIGHT), 'npm install playwright in kit (kit\\setup.ps1)');
check('three.js installed', exists(path.join(NODE_MODS, 'three', 'build', 'three.module.js')), 'npm install three in kit (kit\\setup.ps1)');

function chromeCandidates() {
  const list = [
    process.env.CHROME,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  try {
    for (const d of fs.readdirSync(base)) {
      if (!d.startsWith('chromium_headless_shell-')) continue;
      list.push(path.join(base, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'));
      list.push(path.join(base, d, 'chrome-win', 'chrome.exe'));
    }
  } catch {}
  return list;
}
check('usable browser (CHROME env / Chrome / headless shell)', chromeCandidates().some(c => exists(c)),
  'set CHROME env, install Chrome, or run kit\\setup.ps1 for Playwright Chromium');
check('GSAP vendored', exists(path.join(KIT, 'vendor', 'gsap.min.js')), 'run kit\\setup.ps1');

// npx resolves the pinned HyperFrames CLI (cached after first run; needs network once)
function hyperframesOk() {
  try {
    if (process.platform === 'win32') {
      // Node >= 20.12 refuses to spawn .cmd shims without a shell; go through cmd /c.
      execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npx --yes ${HYPERFRAMES_PIN} --version`], { stdio: 'pipe', timeout: 120000 });
    } else {
      execFileSync('npx', ['--yes', HYPERFRAMES_PIN, '--version'], { stdio: 'pipe', timeout: 120000 });
    }
    return true;
  } catch { return false; }
}
check(`HyperFrames ${HYPERFRAMES_PIN} runnable via npx`, hyperframesOk(),
  `run npx --yes ${HYPERFRAMES_PIN} --version once (network needed first time)`);

// --- Picture engines -------------------------------------------------
check('stick-figure engine render.js', exists(STICK_RENDER_JS), 'vendor skills\\animate\\styles\\stick-figure missing');
check('zach-d-films engine', exists(path.join(ZACH_ENGINE, 'render.mjs')) && exists(path.join(ZACH_ENGINE, 'src', 'shots.js')),
  'vendor skills\\animate\\styles\\zach-d-films\\engine missing');
check('picture dispatcher (tools/video/picture.mjs)', exists(PICTURE_MJS), 'tools\\video\\picture.mjs missing');
const hyperStyles = ['minimalistic-graphics', 'low-poly', 'kurzgesagt', 'graph', 'vox', 'minecraft', 'ps2', 'sims', 'roblox', 'anthropic', 'breakdown', 'dan-koe', 'map-route'];
const missingHyper = hyperStyles.filter(s => !exists(path.join(STYLES, s, 'build.py')));
check('HyperFrames style build.py files (13 styles)', missingHyper.length === 0,
  missingHyper.length ? `missing: ${missingHyper.join(', ')}` : '');

// --- Voice venv + models -------------------------------------------
function pyCheck() {
  if (!exists(VENV_PY)) return { ok: false, hint: `venv python missing: ${VENV_PY}` };
  const script = `
import importlib
for m in ["numpy","scipy","soundfile","kokoro_onnx","sherpa_onnx","espeakng_loader"]:
    try:
        importlib.import_module(m)
    except Exception as e:
        raise SystemExit(f"MISSING {m}: {e}")
print("ALL_IMPORTS_OK")
`;
  try {
    const out = execFileSync(VENV_PY, ['-c', script], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return { ok: out.includes('ALL_IMPORTS_OK'), hint: out.trim() };
  } catch (e) {
    const tail = (e.stderr ? e.stderr.toString().trim().split('\n').slice(-3).join(' | ') : e.message);
    return { ok: false, hint: tail };
  }
}
const py = pyCheck();
check('voice venv python + imports', py.ok, py.hint || `run powershell -ExecutionPolicy Bypass -File "${SETUP_VOICE_PS1}"`);

check('kokoro model kokoro-v1.0.onnx', exists(path.join(MODELS, 'kokoro-v1.0.onnx')), 'run kit\\setup-voice.ps1');
check('kokoro voices voices-v1.0.bin', exists(path.join(MODELS, 'voices-v1.0.bin')), 'run kit\\setup-voice.ps1');
check('parakeet model dir', exists(path.join(MODELS, 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8')), 'run kit\\setup-voice.ps1');

// --- Tool files ------------------------------------------------------
check('tools/voice/voice.mjs', exists(VOICE_MJS), 'voice CLI missing');
check('tools/audio/render.mjs', exists(AUDIO_RENDER_MJS), 'audio render missing');
check('tools/audio/mux.mjs', exists(AUDIO_MUX_MJS), 'audio mux missing');
check('kit/setup.ps1', exists(SETUP_PS1), 'picture setup script missing');
check('kit/setup-voice.ps1', exists(SETUP_VOICE_PS1), 'voice setup script missing');
check('kit/setup-audio.ps1', exists(SETUP_AUDIO_PS1), 'audio setup script missing');

// --- Audio deps ------------------------------------------------------
check('audio node_modules', exists(AUDIO_NODE_MODS), `run powershell -ExecutionPolicy Bypass -File "${SETUP_AUDIO_PS1}"`);
check('tone package', exists(path.join(AUDIO_NODE_MODS, 'tone')), 'npm install tone in tools\\audio (kit\\setup-audio.ps1)');
check('node-web-audio-api', exists(path.join(AUDIO_NODE_MODS, 'node-web-audio-api')), 'npm install node-web-audio-api in tools\\audio');
check('jsfxr', exists(path.join(AUDIO_NODE_MODS, 'jsfxr')), 'npm install jsfxr in tools\\audio');

console.log('');
if (fails === 0) {
  console.log('doctor: all checks PASS');
  process.exit(0);
} else {
  console.log(`doctor: ${fails} check(s) FAIL — fix the FAIL items above before rendering`);
  process.exit(1);
}
