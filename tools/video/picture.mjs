#!/usr/bin/env node
// tools/video/picture.mjs — style dispatcher for the picture stage (Option B, step 1).
// Renders a SILENT mp4 for any style, verifies the reel contract with ffprobe,
// and writes <silent>.picture.json next to it. The silent mp4 is an intermediate:
// the deliverable is the muxed file (voice/music/mux stages follow).
//
//   HyperFrames styles (13):
//     node tools\video\picture.mjs <style> <spec.json> [--snap 1.5,3.2]
//     e.g. node tools\video\picture.mjs minimalistic-graphics reels\steady\steady.minimal.json
//     Runs the style's build.py (kit venv python). Honours spec.out / spec.template
//     (see kit/anim.py). Output defaults to <spec>.mp4 next to the spec.
//
//   stick-figure:
//     node tools\video\picture.mjs stick-figure <reel-folder> [video-out.mp4]
//     node tools\video\picture.mjs stick-figure <reel-folder> stills 1.5,4.2,9.0
//     Delegates to tools\video\render.mjs (engine render.js, cwd = reel folder).
//
//   zach-3d-films / zach-d-films: engine-direct for now (project-copy layout);
//     see skills/animate/styles/zach-d-films/SKILL.md. Not dispatched here yet.
//
// Contract checked: 1080x1920 @ 30 fps, duration > 0, no audio stream.
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const VIDEO_DIR = path.dirname(fileURLToPath(import.meta.url));
const VENDOR = path.resolve(VIDEO_DIR, '..', '..');
const KIT = path.join(VENDOR, 'kit');
const STYLES = path.join(VENDOR, 'skills', 'animate', 'styles');
const HYPERFRAMES_STYLES = new Set([
  'anthropic', 'breakdown', 'dan-koe', 'graph', 'kurzgesagt', 'low-poly',
  'map-route', 'minecraft', 'minimalistic-graphics', 'ps2', 'roblox', 'sims', 'vox',
]);
const ZACH_STYLES = new Set(['zach-3d-films', 'zach-d-films']);

function fail(msg) { console.error(`picture: ${msg}`); process.exit(1); }

function probe(file) {
  const res = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' });
  if (res.status !== 0) fail(`ffprobe failed on ${file}\n${res.stderr || res.stdout || ''}`);
  const info = JSON.parse(res.stdout);
  const v = info.streams.find(s => s.codec_type === 'video');
  const a = info.streams.find(s => s.codec_type === 'audio');
  let fps = null;
  if (v && v.r_frame_rate && v.r_frame_rate !== '0/0') {
    const [n, d] = v.r_frame_rate.split('/').map(Number);
    if (d) fps = n / d;
  }
  return {
    duration: Number(info.format.duration),
    video: v ? { codec: v.codec_name, width: v.width, height: v.height, fps } : null,
    hasAudio: Boolean(a),
  };
}

function writeManifest(silentMp4, extra) {
  const info = probe(silentMp4);
  const problems = [];
  if (!info.video) problems.push('no video stream');
  else {
    if (info.video.width !== 1080 || info.video.height !== 1920) problems.push(`size ${info.video.width}x${info.video.height}, expected 1080x1920`);
    if (info.video.fps !== null && Math.abs(info.video.fps - 30) > 0.5) problems.push(`fps ${info.video.fps}, expected 30`);
  }
  if (!(info.duration > 0)) problems.push(`duration ${info.duration}`);
  if (info.hasAudio) problems.push('unexpected audio stream (picture stage must be silent)');
  if (problems.length) fail(`contract check failed for ${silentMp4}: ${problems.join('; ')}`);

  const sheet = silentMp4.replace(/\.mp4$/i, '.sheet.jpg');
  const manifest = {
    ...extra,
    silentMp4: path.resolve(silentMp4),
    duration: info.duration,
    width: info.video.width,
    height: info.video.height,
    fps: info.video.fps,
    hasAudio: false,
    sheet: fs.existsSync(sheet) ? path.resolve(sheet) : null,
  };
  const manifestPath = silentMp4.replace(/\.mp4$/i, '.picture.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`picture: OK ${manifestPath} (${info.duration.toFixed(2)}s, ${info.video.width}x${info.video.height}, silent)`);
  return manifestPath;
}

function pickPython() {
  const venv = path.join(KIT, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venv)) return venv;
  const probePy = spawnSync('py', ['-3.12', '-c', 'print(1)'], { encoding: 'utf8' });
  if (probePy.status === 0) return 'py -3.12';
  fail(`no Python found: kit venv missing (${venv}) and 'py -3.12' unavailable. Run kit\\setup-voice.ps1 or kit\\setup.ps1.`);
}

function runHyperframes(style, specArg, rest) {
  const styleDir = path.join(STYLES, style);
  const buildPy = path.join(styleDir, 'build.py');
  if (!fs.existsSync(buildPy)) fail(`style '${style}' has no build.py at ${buildPy}`);
  const specPath = path.resolve(specArg);
  if (!fs.existsSync(specPath)) fail(`spec not found: ${specPath}`);
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));

  const py = pickPython();
  const [pyExe, ...pyPrefix] = py.split(' ');
  const buildArgs = [...pyPrefix, buildPy, specPath, ...rest];
  console.log(`picture: ${py} ${path.relative(process.cwd(), buildPy)} ${path.relative(process.cwd(), specPath)}${rest.length ? ' ' + rest.join(' ') : ''}`);
  const res = spawnSync(pyExe, buildArgs, { stdio: 'inherit' });
  if (res.status !== 0) fail(`build.py for '${style}' exited ${res.status}`);

  if (rest.includes('--snap')) {
    console.log('picture: snap-only run, no mp4 to verify');
    return;
  }
  let silent;
  if (spec.out) {
    silent = path.isAbsolute(spec.out) ? spec.out : path.join(path.dirname(specPath), spec.out);
  } else {
    silent = specPath.replace(/\.[^.]+$/, '.mp4');
  }
  if (!fs.existsSync(silent)) fail(`expected output missing: ${silent}`);
  writeManifest(silent, { style, engine: 'hyperframes', spec: specPath });
}

function runStick(rest) {
  const [reelArg, ...renderRest] = rest;
  if (!reelArg) fail('stick-figure needs a reel folder: picture.mjs stick-figure <reel> [video-out.mp4|stills <times>]');
  const reelAbs = path.resolve(reelArg);
  const renderMjs = path.join(VIDEO_DIR, 'render.mjs');
  const mode = renderRest[0] === 'stills' ? 'stills' : 'video';
  const args = [renderMjs, mode, reelAbs];
  if (mode === 'video') {
    const out = renderRest[0] && !renderRest[0].startsWith('-') ? renderRest[0] : path.join(path.basename(reelAbs) + '-silent.mp4');
    args.push(out);
  } else {
    if (!renderRest[1]) fail('stick-figure stills needs times: picture.mjs stick-figure <reel> stills 1.5,4.2,9.0');
    args.push(renderRest[1]);
  }
  console.log(`picture: node ${path.relative(process.cwd(), renderMjs)} ${mode} ${reelArg} ${renderRest.join(' ')}`);
  const res = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (res.status !== 0) fail(`stick render exited ${res.status}`);
  if (mode === 'stills') { console.log('picture: stills written to <reel>\\stills'); return; }

  const outArg = renderRest[0] && !renderRest[0].startsWith('-') ? renderRest[0] : null;
  const silent = outArg
    ? (path.isAbsolute(outArg) ? outArg : path.join(reelAbs, outArg))
    : path.join(reelAbs, path.basename(reelAbs) + '-silent.mp4');
  if (!fs.existsSync(silent)) fail(`expected output missing: ${silent}`);
  writeManifest(silent, { style: 'stick-figure', engine: 'stick-canvas', reel: reelAbs });
}

const args = process.argv.slice(2);
if (args.length < 2 || args[0].startsWith('-')) {
  console.error('Usage:');
  console.error('  node tools\\video\\picture.mjs <hyperframes-style> <spec.json> [--snap t1,t2]');
  console.error('  node tools\\video\\picture.mjs stick-figure <reel-folder> [video-out.mp4]');
  console.error('  node tools\\video\\picture.mjs stick-figure <reel-folder> stills 1.5,4.2,9.0');
  console.error(`HyperFrames styles: ${[...HYPERFRAMES_STYLES].join(', ')}`);
  process.exit(2);
}

const [style, second, ...rest] = args;
if (HYPERFRAMES_STYLES.has(style)) {
  runHyperframes(style, second, rest);
} else if (style === 'stick-figure') {
  runStick([second, ...rest]);
} else if (ZACH_STYLES.has(style)) {
  fail(`'${style}' is engine-direct (project-copy layout) — see skills\\animate\\styles\\zach-d-films\\SKILL.md; not dispatched by picture.mjs yet.`);
} else {
  fail(`unknown style '${style}'. HyperFrames: ${[...HYPERFRAMES_STYLES].join(', ')}; stick-figure; zach-3d-films (engine-direct).`);
}
