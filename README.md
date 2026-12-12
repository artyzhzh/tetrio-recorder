# TETR.IO recorder

https://github.com/user-attachments/assets/1988676b-87bf-42c9-ba7e-43f174f6f1a1

A Chromium (any Chrome-based browser (Chrome, Brave, Edge, Opera, Yandex, etc.)) extension that records the [TETR.IO](https://tetr.io/) replay canvas to WebM (VP9,
with optional Opus audio). Does NOT affect gameplay in any way. Experimental version. MP4 export is not supported. Vide-coded brutally :) osk please don't ban. Inspired by [jstris](https://jstris.jezevec10.com/) replay export.

## Installation

Open chrome://extensions, enable Developer mode, click **Load unpacked**,
and select the **extension/** directory. Reload TETR.IO.

## Usage

### Solo replay

Open replay in TETR.IO in a common way, then press the red button.

<img src=".github/images/record_button.jpg" alt="Record button"/>

### PVP replay

In pop-up window of the extension enable **Auto-record replays**, then start replay as usual.

### Preferences

<img src=".github/images/popup.jpg" alt="Pop-up window of the extension" width="300"/>


Enable **Auto-record replays** in the popup to start when the replay controls
appear. Hiding the controls ends recording and exports the video.

Click **Save** after changing settings. Turn off **Show recording info** and
**Show match score** to export video without extension overlays.
These settings apply to the next recording. Elements drawn by the game itself
remain in the video.

Recording with audio uses 1× playback. Without audio, playback speed is selected
based on the measured refresh rate. Missing frames are filled with duplicates.
Keep the tab active while recording.
Match scores are read when selecting or dropping a .ttrm file. Score timing is
based on round durations and needs verification for long matches, pauses and seeking.

Extension captures what you see (except for artifacts), so you can affect video dimensions, graphics and scale by changing your TETR.IO config and resizing TETR.IO window.

## Roadmap

### Implemented

- [x] Record an audio track at 1× playback speed.
- [x] (Laggy) Accelerated recording for lower output frame rates.
- [x] (Laggy) Display a match score from multi-round replay files.
- [x] Toggle recording information and match score overlays in the popup.

### TODO

- [ ] Fix artifacts in the very start.
- [ ] Fix accelerated recording.
- [ ] Add Firefox support.
- [ ] Add Safari support.
- [ ] Add TETR.IO client support.
- [ ] Recording on the go.
- [ ] Add record button to PVP replays.
- [ ] Fix frozen frames during long PvP recordings.
- [ ] Synchronize score updates with actual round transitions, including pauses and seeking.
- [ ] Improve frame pacing and encoder memory usage during accelerated recording.
- [ ] Add MP4 export.
- [ ] Add recording controls directly to the replay toolbar.
- [ ] Add output quality, bitrate, resolution and crop settings.

## Project structure and development

- extension/content.js — recording control, capture and rendering.
- extension/inject.js — audio capture in the page context.
- extension/timing.js and replay-score.js — timing and score calculations.
- extension/popup.* — settings interface.
- extension/vendor/ — third-party muxer with local modifications.
- tests/ — timing and score tests.

Requires Node.js 22+. No dependency installation is needed.
Run `npm test` to execute the tests. After editing files in extension/, reload
the extension at chrome://extensions and refresh the game tab.

WebMMuxer in extension/vendor/ was inherited from the original project and modified
to account for chunk durations. Its exact version and license have yet to be identified.
