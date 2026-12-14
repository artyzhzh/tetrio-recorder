# TETR.IO recorder

https://github.com/user-attachments/assets/1988676b-87bf-42c9-ba7e-43f174f6f1a1

A Chromium extension that records the [TETR.IO](https://tetr.io/) replay canvas
to WebM or MP4. Does NOT affect gameplay in any way. Experimental version. Vide-coded brutally :) osk please don't ban. Inspired by [jstris](https://jstris.jezevec10.com/) replay export.

## Installation

Open chrome://extensions, enable Developer mode, click **Load unpacked**,
and select the extension directory (directory with `manifest.json` in it). Reload TETR.IO.

## Usage

### Solo replay

Open replay in TETR.IO in a common way, then press the red button.

<img src=".github/images/record_button.jpg" alt="Record button"/>

### PVP replay

Use the red record button to export the match. **Show match score** reads each
round's winner from the match results screen, including for online replays.

### Preferences

<img src=".github/images/popup.jpg" alt="Pop-up window of the extension" width="300"/>


Enable **Auto-record replays** in the popup to start when the replay controls
appear. Hiding the controls ends recording and exports the video.

Click **Save** after changing settings. Turn off **Show recording info** and
**Show match score** to export video without extension overlays.
These settings apply to the next recording. Elements drawn by the game itself
remain in the video.

Choose **Video format** before saving. MP4 prefers H.264 and AAC. When an
encoder is unavailable, it falls back to VP9 for video or Opus for audio.
Some MP4 players require H.264 and AAC. WebM uses VP8 or VP9 with optional Opus.

For **accelerated frame-by-frame export**, turn off **Record audio**, leave **Frame-by-frame
export** enabled, click **Save** and open the replay. The recorder rewinds the
current round, pauses playback and steps through the game at 60 ticks per second
of output. It captures up to one new game state per display refresh. At 120 Hz
and 60 FPS the theoretical limit is 2×. Rendering, encoding and round transitions
can reduce that speed. For best throughput, try MP4 and disable overlays.
The console reports elapsed time (`exportSeconds`), overall speed (`speedup`)
and the actual codecs after export. Use 30 or 60 FPS. Higher rates
reuse game ticks. The first countdown is skipped. Between PvP rounds the
recorder includes the game's result animation and the following countdown at 1×.

Keep the tab visible and avoid pausing, resizing or seeking during export.
The driver checks the on-screen tick counter. For PvP it also waits for both
players to start and checks the ticks read by both replay objects when the
client exposes them on the match results screen. Unexpected changes can interrupt
export. It uses the current TETR.IO controls, so client updates can affect it.
Visual effects can still depend on browser timing. The final sample of each
round shows the outcome, even when the last output interval spans multiple ticks.
Frame stepping selects exit at the end if the player was set to loop or pause.

With **Record audio** enabled, the recorder uses live playback at 1×.
With both switches off, it selects a live playback speed based on display
refresh rate. Live recording can miss frames under load. All modes keep the
encoded video in memory until download.

Extension captures what you see (except for artifacts), so you can affect video dimensions, graphics and scale by changing your TETR.IO config and resizing TETR.IO window.

## Roadmap

### Implemented

- [x] Record an audio track at 1× playback speed.
- [x] Accelerated live recording for lower output frame rates.
- [x] Frame-by-frame export with encoder backpressure.
- [x] MP4 export.
- [x] Display a match score from multi-round replay files.
- [x] Add a record button to PvP replays.
- [x] Toggle recording information and match score overlays in the popup.

### TODO

- [ ] Fix artifacts in the very start.
- [ ] Fix accelerated recording.
- [ ] Add Firefox support.
- [ ] Add Safari support.
- [ ] Add TETR.IO client support.
- [ ] Recording on the go.
- [ ] Improve frame pacing during accelerated live recording.
- [ ] Stream encoded output to disk for very long matches.
- [ ] Add recording controls directly to the replay toolbar.
- [ ] Add output quality, bitrate, resolution and crop settings.

## Project structure and development

- extension/content.js — recording control, capture and rendering.
- extension/inject.js — audio capture and per-player replay timing in the page context.
- extension/replay-driver.js — pause, seek, step and verify replay ticks.
- extension/timing.js and replay-score.js — timing and score calculations.
- extension/popup.* — settings interface.
- extension/vendor/ — Mediabunny browser bundle and license.
- tests/ — timing and score tests.

Requires Node.js 22+. No dependency installation is needed.
Run `npm test` to execute the tests. After editing files in extension/, reload
the extension at chrome://extensions and refresh the game tab.

The extension ships [Mediabunny](https://github.com/Vanilagy/mediabunny)
1.66.7 (MPL-2.0). To refresh the vendored files, run `npm ci` and copy
`node_modules/mediabunny/dist/bundles/mediabunny.min.cjs` to
`extension/vendor/mediabunny.js` and the package's `LICENSE` to
`extension/vendor/mediabunny.LICENSE`.
