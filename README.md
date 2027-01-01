# Claude animation skills

Type `/animate create a 20s vid in ps2 style: grandma outruns the cops` in OpenCode and get a finished vertical animation. No footage, no editing app, and everything renders on your own computer.

![All the styles, looping: ps2, sims, roblox, anthropic, vox, low-poly, minecraft, zach-3d-films, kurzgesagt, dan-koe, stick-figure, map-route, breakdown, graph, minimalistic-graphics](docs/all-styles.gif)

## The styles

All styles are invoked through the single `/animate` skill by naming the style. If you forget the style, `/animate` asks you which one to use. Styles live in `skills/animate/styles/<name>/`:

| Style | What it makes | Try it with |
|---|---|---|
| `ps2` | A PlayStation-2-era game scene with a radar, wanted stars and MISSION PASSED | `/animate ... in ps2 style: grandma outruns the cops` |
| `sims` | A 2004 life-sim: cut-away house, floating crystal, need bars | `/animate ... in sims style: my Sim tries to make toast` |
| `roblox` | A blocky game-world story with one-word captions | `/animate ... in roblox style: the floor is lava, at school` |
| `anthropic` | A quiet launch film: one locked horizon, whole worlds cutting around it | `/animate ... in anthropic style: every horizon humans have crossed` |
| `vox` | A paper-collage explainer: pop-up map, red yarn, highlighter | `/animate ... in vox style: why planes avoid Tibet` |
| `low-poly` | PS1-era 3D with chunky pixels and wobbly edges | `/animate ... in low-poly style: the dog who waited at the station for 10 years` |
| `minecraft` | A voxel build that puts itself together block by block | `/animate ... in minecraft style: build a tiny cottage block by block` |
| `zach-3d-films` | A 3D cartoon "what if" explainer, timed to your voiceover (also `zach-d-films`) | `/animate ... in zach-3d-films style: could ancient armour stop an arrow?` |
| `kurzgesagt` | Flat-vector space with glowing planets and label tags | `/animate ... in kurzgesagt style: do all the planets fit between Earth and the Moon?` |
| `dan-koe` | Black-and-white line art: one dot grows into a tree | `/animate ... in dan-koe style: one choice, then the next` |
| `stick-figure` | A stick-figure explainer with music and sound effects | `/animate ... in stick-figure style: why did pirates wear eye patches?` |
| `map-route` | A 3D city map with a route that draws itself | `/animate ... in map-route style: home to the gym, 2.8 km` |
| `breakdown` | A phone that comes apart, every part labelled | `/animate ... in breakdown style: my phone, every part labelled` |
| `graph` | One line and one big number that counts up | `/animate ... in graph style: 0 to 100K followers in 9 months` |
| `minimalistic-graphics` | Hairline steps and one white dot | `/animate ... in minimalistic-graphics style: every step feels small until you look back` |

## Install (Windows)

This fork is Windows-only. It is meant to live inside the vidgen repo at
`.opencode\_vendor\claude-animation-skills`, but it also works cloned anywhere — one
`install.ps1` sets up dependencies and junctions the skills/tools into place.

```powershell
git clone https://github.com/v-zee271/claude-animation-skills.git
cd claude-animation-skills
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

`install.ps1` runs `kit\setup.ps1` (picture engines), `kit\setup-voice.ps1` (Kokoro +
Parakeet, ~1 GB, Python pinned to 3.12) and `kit\setup-audio.ps1` (Tone.js music/SFX),
then junctions `skills\animate`, `kit\` and `tools\` into the vidgen layout
(`.opencode\skills\animate`, `.opencode\kit`, `<vidgen>\tools`). Any pre-existing real
copies of those are backed up first to `.opencode\skills\bck\` as incrementing zips.
Safe to re-run: everything present is skipped and nothing is backed up twice.
Use `-SkipPicture` / `-SkipVoice` / `-SkipAudio` to skip a part.

Then open OpenCode in the vidgen repo and type `/animate` with your idea.
**Update:** `git pull` in this repo, then re-run `.\install.ps1`.

## The sound rule (read this)

Every picture engine renders a **silent** mp4 (1080x1920, 30 fps, no audio stream).
That silent file is an intermediate, never the deliverable. A finished reel always goes
through the shared audio layer in `tools\`:

1. `tools\video\picture.mjs <style> <spec-or-reel>` → silent mp4 + `<name>.picture.json` manifest
2. `tools\voice\voice.mjs say --align ...` → voiceover + word timings (voice is optional per reel)
3. `tools\audio\render.mjs <name>.audio.json` → music/SFX bed from a cue sheet
4. `tools\voice\voice.mjs mix ...` → voice over the bed (skip when no voice)
5. `tools\audio\mux.mjs ...` → final mp4 (fade + loudnorm -14 LUFS + AAC; video stream copied)

A music-only or voice-only reel is fine; a truly silent final mp4 is not.
Run `node tools\doctor.mjs` first whenever tools seem broken.

## What to expect

- **Most styles are quick for picture.** You get a silent mp4 (1080x1920, 30 fps) and a contact sheet with Instagram's safe area marked. The 2D ones render in about 10 seconds, the 3D ones in about 1.5 to 2.5 minutes. Add voice/music/mux (above) to finish.
- **The new five come with a kit of parts:** people, cars, rooms, worlds and paper, listed in each `SKILL.md`. Changing the words is quick. For your own story, the agent keeps the kit and writes a new scene, so plan on a few rounds.
- **`/stick-figure` and `/zach-3d-films` are full explainer reels** with a script, a voiceover and timed captions. Plan on a working session, not one command.

<details>
<summary>How it's built, and how to add your own</summary>

```
skills/animate/SKILL.md          routing: pick a style, then follow its SKILL.md
skills/animate/styles/<name>/SKILL.md   what the agent follows: steps, the spec, taste rules
skills/animate/styles/<name>/build.py   spec.json -> template.html -> HyperFrames -> silent mp4 (the quick skills)
skills/animate/styles/<name>/template.html  the animation (GSAP, or three.js for the 3D ones)
skills/animate/styles/stick-figure/engine/  canvas engine + the pirate reel as the template
skills/animate/styles/zach-d-films/engine/  three.js engine (people, props, effects, renderer) and the armour short as the example
tools/video/picture.mjs          style dispatcher: any style -> silent mp4 + manifest
tools/voice/, tools/audio/       shared voiceover, music/SFX, mix and final mux
kit/anim.py                      shared: fill a template, render, snapshots, contact sheet
kit/words.py                     word timings for a voiceover (Parakeet, on your computer)
kit/setup.ps1 / setup-voice.ps1 / setup-audio.ps1   one-time Windows setup (picture / voice / audio)
install.ps1                      backups + setups + junctions into the vidgen layout
```

To add a quick skill, copy a folder like `skills/animate/styles/graph`, change `template.html` (read the spec from `const SPEC = __SPEC__`) and its `DEFAULTS` in `build.py`, then run `.\install.ps1` again.

</details>

## Community add-ons

- [castfig](https://github.com/BarakBurger/castfig) by BarakBurger gives `/stick-figure` more than one body: builds, outfits, hairstyles, beards, glasses, animals and pets, on top of the same rig. It loads after `chars.js` and changes nothing else. A 3D version for `/zach-d-films` comes with it.

## Credits

- [HyperFrames](https://github.com/heygen-com/hyperframes) by HeyGen renders the quick skills. [three.js](https://threejs.org) draws the 3D, [GSAP](https://gsap.com) drives the 2D animation and [Playwright](https://playwright.dev) runs the engines' headless Chrome. They are installed at setup, not included here.
- The free voice is [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) and the word timings come from NVIDIA's Parakeet through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), both downloaded at setup.
- The fonts are Inter, Inter Tight, Poppins, JetBrains Mono, Montserrat, Pixelify Sans, Newsreader, Archivo Black and Lora, all under the SIL Open Font License 1.1 (see the `OFL-*.txt` files in `kit/fonts`).
- The map in `/vox` uses coastlines from [Natural Earth](https://www.naturalearthdata.com) and relief from NOAA's ETOPO1, both public domain.
- The skills are named after the looks they make. They aren't affiliated with or endorsed by Sony, Electronic Arts, Roblox Corporation, Anthropic, Vox Media, Mojang, Kurzgesagt, Dan Koe or Zack D. Films, and they include no game files, logos or footage from them.

Made by [Artem Novitckii](https://novitckii.com). MIT licensed.
