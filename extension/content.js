let CONFIG = { fps: 30, audio: true, autoRecord: false, showInfo: true, showScore: true };

function normalizeFps(value) {
    const fps = Math.round(Number(value));
    return Number.isFinite(fps) ? Math.min(144, Math.max(10, fps)) : 30;
}

chrome.storage.local.get({ targetFps: 30, recordAudio: true, autoRecord: false, showInfo: true, showScore: true }, data => {
    CONFIG.fps = normalizeFps(data.targetFps);
    CONFIG.audio = Boolean(data.recordAudio);
    CONFIG.autoRecord = Boolean(data.autoRecord);
    CONFIG.showInfo = Boolean(data.showInfo);
    CONFIG.showScore = Boolean(data.showScore);
    syncReplayRecording();
});
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.targetFps) CONFIG.fps = normalizeFps(changes.targetFps.newValue);
    if (changes.recordAudio) CONFIG.audio = Boolean(changes.recordAudio.newValue);
    if (changes.showInfo) CONFIG.showInfo = Boolean(changes.showInfo.newValue);
    if (changes.showScore) CONFIG.showScore = Boolean(changes.showScore.newValue);
    if (changes.autoRecord) {
        CONFIG.autoRecord = Boolean(changes.autoRecord.newValue);
        syncReplayRecording();
    }
});

function injectAudioCatcher() {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('inject.js');
    script.onload = function () {
        this.remove();
        // Cache this before playback; waiting for a message after replay start
        // previously caused the first video frames to be missed.
        window.postMessage({ type: 'TETR_REQ_AUDIO_INFO', silent: true }, '*');
    };
    (document.head || document.documentElement).appendChild(script);
}
injectAudioCatcher();

let loadedScoreboard = null;

async function loadReplayMetadata(file) {
    if (!file || !/\.ttrm?$/i.test(file.name)) return;

    try {
        const replay = JSON.parse(await file.text());
        loadedScoreboard = TetrRecReplayScore.parseReplayScoreboard(replay);

        if (loadedScoreboard) {
            const names = loadedScoreboard.players.map(player => player.username).join(' — ');
            console.info(
                `[TETRREC] Match scoreboard loaded: ${names}, rounds: ${loadedScoreboard.rounds.length}`
            );
        } else {
            console.info('[TETRREC] Solo replay loaded — match scoreboard disabled');
        }
    } catch (error) {
        loadedScoreboard = null;
        console.error('[TETRREC] Failed to read replay metadata:', error);
    }
}

// TETR.IO supports both a file picker and drag-and-drop. Capture the File
// before the page consumes the event; reading it does not interfere with load.
document.addEventListener('change', event => {
    const files = event.target?.files;
    if (files?.length) void loadReplayMetadata([...files].find(file => /\.ttrm?$/i.test(file.name)));
}, true);
document.addEventListener('drop', event => {
    const files = event.dataTransfer?.files;
    if (files?.length) void loadReplayMetadata([...files].find(file => /\.ttrm?$/i.test(file.name)));
}, true);

let currentMonitorHz = 60;
const frameTimes = [];

function trackFPS(time) {
    frameTimes.push(time);
    if (frameTimes.length > 60) frameTimes.shift();
    if (frameTimes.length > 20) {
        const delta = frameTimes[frameTimes.length - 1] - frameTimes[0];
        const hz = (frameTimes.length - 1) / (delta / 1000);
        if (Number.isFinite(hz) && hz > 20) currentMonitorHz = hz;
    }
    requestAnimationFrame(trackFPS);
}
requestAnimationFrame(trackFPS);

function getOptimalGameSpeed() {
    // Accelerated Opus needs actual PCM time-stretching. Timestamp changes alone
    // produce a short/desynchronised audio track, so audio recording stays at 1x.
    if (CONFIG.audio) return 1;

    const maxMultiplier = Math.floor((currentMonitorHz + 1) / CONFIG.fps);
    for (const speed of [10, 5, 2, 1]) {
        if (speed <= maxMultiplier) return speed;
    }
    return 1;
}

function applySpeedButton(multiplier) {
    const button = document.getElementById(`replaytools_button_${multiplier}x`);
    if (button) {
        // Set speed once, before the replay is opened. Delayed repeated clicks
        // used to change the time scale during the first 800 ms of recording.
        button.click();
        console.log(`[TETRREC] Replay speed: ${multiplier}x`);
        return multiplier;
    }

    console.warn(`[TETRREC] ${multiplier}x button not found, falling back to 1x`);
    document.getElementById('replaytools_button_1x')?.click();
    return 1;
}

let handledReplayPanel = null;
let manualReplaySpeed = null;

function syncReplayRecording() {
    const panel = document.getElementById('replaytools');
    const visible = panel && !panel.hidden && !panel.classList.contains('hidden') &&
        (panel.checkVisibility?.({ visibilityProperty: true }) ??
            (getComputedStyle(panel).display !== 'none' && getComputedStyle(panel).visibility === 'visible'));

    if (!visible || (handledReplayPanel && handledReplayPanel !== panel)) {
        handledReplayPanel = null;
        if (isRecording) void stopRecording();
        if (!visible) return;
    }

    if (isRecording || isStopping || handledReplayPanel === panel) return;
    if (manualReplaySpeed === null && !CONFIG.autoRecord) return;
    if (!document.getElementById('pixi')) return;

    handledReplayPanel = panel;
    const speed = manualReplaySpeed ?? applySpeedButton(getOptimalGameSpeed());
    manualReplaySpeed = null;
    void startRecordingInit(speed);
}

function createRecordButton(id, getReplayButton, advanceToFirstRound = false) {
    const recordButton = document.createElement('div');
    recordButton.className = 'ns rg_target_pri watchreplay downloadreplay TETRREC';
    recordButton.id = id;
    recordButton.innerHTML = '⏺';
    recordButton.style.color = '#ff4444';

    recordButton.onclick = () => {
        if (isRecording || isStopping) return;
        const replayButton = getReplayButton();
        if (!replayButton) {
            console.error('[TETRREC] Replay playback button not found');
            return;
        }
        manualReplaySpeed = applySpeedButton(getOptimalGameSpeed());
        if (advanceToFirstRound) {
            const nextRoundButton = document.getElementById('replaytools_button_nextround');
            if (nextRoundButton) {
                nextRoundButton.click();
            } else {
                console.warn('[TETRREC] #replaytools_button_nextround button not found');
            }
        }
        replayButton.click();
        syncReplayRecording();
    };

    return recordButton;
}

setInterval(() => {
    const soloAnchor = document.getElementById('results_replayinfo_anchor');
    const soloReplayButton = document.getElementById('watchreplay_results');
    if (soloAnchor && soloReplayButton && !document.getElementById('TETRREC_recordreplay')) {
        const recordButton = createRecordButton(
            'TETRREC_recordreplay',
            () => document.getElementById('watchreplay_results')
        );
        soloAnchor.insertBefore(recordButton, soloReplayButton);
    }

    const multilogAnchor = document.getElementById('multilog_replayinfo_anchor');
    if (multilogAnchor) {
        let recordButton = document.getElementById('TETRREC_recordreplay_multilog');
        if (!recordButton) {
            recordButton = createRecordButton(
                'TETRREC_recordreplay_multilog',
                () => document.getElementById('multilog')?.firstElementChild ?? null,
                true
            );
            multilogAnchor.appendChild(recordButton);
        } else if (multilogAnchor.lastElementChild !== recordButton) {
            // The PvP recorder button must remain the final child of this anchor.
            multilogAnchor.appendChild(recordButton);
        }
    }
}, 1000);

let isRecording = false;
let isStopping = false;
let streamInitialized = false;
let audioStarted = false;
let cachedAudioSampleRate = null;
let waitingForAudioInfo = false;
let audioStoppedResolver = null;

let sessionConfig = null;
let videoEncoder = null;
let muxer = null;
let timeline = null;
let frameCount = 0;
let encodedFrameCount = 0;
let firstAudioTimestamp = null;
let pendingVideoFrame = null;
let pendingVideoFrameIsKey = false;
let captureStats = null;

let sourceCanvas = null;
let captureAnimationFrameId = null;
let captureFrameResolver = null;
let frameProcessingPromise = null;

const overlayCanvas = document.createElement('canvas');
const overlayCtx = overlayCanvas.getContext('2d', { alpha: false });

window.addEventListener('message', event => {
    const message = event.data;
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'TETR_AUDIO_ERROR') {
        if (!message.silent && waitingForAudioInfo) {
            waitingForAudioInfo = false;
            isRecording = false;
            alert('Audio is unavailable. Click the game screen and try recording again.');
        }
        return;
    }

    if (message.type === 'TETR_AUDIO_INFO') {
        cachedAudioSampleRate = message.sampleRate;
        if (waitingForAudioInfo && isRecording && !streamInitialized) {
            waitingForAudioInfo = false;
            void initRecordStream(cachedAudioSampleRate, sessionConfig.gameSpeed);
        }
        return;
    }

    if (message.type === 'TETR_AUDIO_CHUNK' && (isRecording || isStopping) && muxer) {
        if (firstAudioTimestamp === null) firstAudioTimestamp = message.timestamp;
        const chunk = new EncodedAudioChunk({
            type: message.chunkType,
            timestamp: message.timestamp - firstAudioTimestamp,
            duration: message.duration,
            data: new Uint8Array(message.data)
        });

        try {
            muxer.addAudioChunk(chunk, message.meta ? { decoderConfig: message.meta } : undefined);
        } catch (error) {
            console.error('[TETRREC] Failed to add audio chunk:', error);
        }
        return;
    }

    if (message.type === 'TETR_AUDIO_STOPPED') audioStoppedResolver?.();
});

async function startRecordingInit(gameSpeed) {
    if (isRecording || isStopping) return;

    isRecording = true;
    sessionConfig = { ...CONFIG, gameSpeed };

    if (!sessionConfig.audio) {
        await initRecordStream(null, gameSpeed);
    } else if (cachedAudioSampleRate) {
        await initRecordStream(cachedAudioSampleRate, 1);
    } else {
        waitingForAudioInfo = true;
        window.postMessage({ type: 'TETR_REQ_AUDIO_INFO', silent: false }, '*');
    }
}

async function initRecordStream(audioSampleRate, gameSpeed) {
    if (!isRecording || streamInitialized) return;
    if (typeof WebMMuxer === 'undefined' || typeof TetrRecTiming === 'undefined') {
        isRecording = false;
        console.error('[TETRREC] Encoding components are not loaded');
        return;
    }

    const canvas = document.getElementById('pixi');
    if (!canvas) {
        isRecording = false;
        console.error('[TETRREC] Canvas #pixi not found');
        return;
    }

    streamInitialized = true;
    sourceCanvas = canvas;
    frameCount = 0;
    encodedFrameCount = 0;
    firstAudioTimestamp = null;
    pendingVideoFrame = null;
    captureStats = {
        sourceFrames: 0,
        previousSourceTimestamp: null,
        maxSourceGapUs: 0,
        maxEncoderQueue: 0
    };
    timeline = new TetrRecTiming.FrameTimeline(sessionConfig.fps, gameSpeed);

    const encWidth = canvas.width - (canvas.width % 2);
    const encHeight = canvas.height - (canvas.height % 2);
    overlayCanvas.width = encWidth;
    overlayCanvas.height = encHeight;

    const muxerOptions = {
        target: new WebMMuxer.ArrayBufferTarget(),
        video: { codec: 'V_VP9', width: encWidth, height: encHeight, frameRate: sessionConfig.fps }
    };
    if (sessionConfig.audio && audioSampleRate) {
        muxerOptions.audio = { codec: 'A_OPUS', sampleRate: audioSampleRate, numberOfChannels: 2 };
    }
    muxer = new WebMMuxer.Muxer(muxerOptions);

    const activeMuxer = muxer;
    videoEncoder = new VideoEncoder({
        output: (chunk, meta) => activeMuxer.addVideoChunk(chunk, meta),
        error: error => console.error('[TETRREC] VideoEncoder error:', error)
    });
    videoEncoder.configure({
        codec: 'vp09.00.10.08',
        width: encWidth,
        height: encHeight,
        bitrate: 4_500_000,
        framerate: sessionConfig.fps
    });

    if (sessionConfig.audio && audioSampleRate) {
        audioStarted = true;
        window.postMessage({ type: 'TETR_START_AUDIO' }, '*');
    }

    // captureStream/MediaStreamTrackProcessor delivered only about 60-70 source
    // frames per second even on a 120 Hz display. Read the canvas directly after
    // each display refresh instead.
    frameProcessingPromise = processFrames(gameSpeed);
}

function drawFrame(originalFrame, gameSpeed) {
    overlayCtx.fillStyle = 'black';
    overlayCtx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    overlayCtx.drawImage(originalFrame, 0, 0, overlayCanvas.width, overlayCanvas.height);

    if (sessionConfig.showInfo) {
        overlayCtx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        overlayCtx.fillRect(20, 20, 380, 50);
        overlayCtx.fillStyle = '#42c062';
        overlayCtx.font = '24px "Segoe UI", Arial, sans-serif';
        const audioStatus = sessionConfig.audio ? 'AUDIO ON' : 'AUDIO OFF';
        overlayCtx.fillText(`REC | ${sessionConfig.fps} FPS | ${audioStatus} | SPD: ${gameSpeed}x`, 35, 53);

    }
    if (sessionConfig.showScore) drawMatchScore();
}

function drawMatchScore() {
    if (!loadedScoreboard || loadedScoreboard.players.length < 2) return;

    const state = TetrRecReplayScore.scoreAt(loadedScoreboard, timeline.replayTime);
    const players = loadedScoreboard.players;
    const scoreText = players.length === 2
        ? `${players[0].username}  ${state.scores[players[0].id]} — ${state.scores[players[1].id]}  ${players[1].username}`
        : players.map(player => `${player.username} ${state.scores[player.id]}`).join('  |  ');

    let fontSize = 30;
    overlayCtx.font = `700 ${fontSize}px "Segoe UI", Arial, sans-serif`;
    const maxTextWidth = overlayCanvas.width * 0.75;
    const measuredWidth = overlayCtx.measureText(scoreText).width;
    if (measuredWidth > maxTextWidth) {
        fontSize = Math.max(18, Math.floor(fontSize * maxTextWidth / measuredWidth));
        overlayCtx.font = `700 ${fontSize}px "Segoe UI", Arial, sans-serif`;
    }

    const textWidth = overlayCtx.measureText(scoreText).width;
    const boxWidth = textWidth + 48;
    const boxHeight = fontSize + 24;
    const boxX = (overlayCanvas.width - boxWidth) / 2;

    overlayCtx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    overlayCtx.fillRect(boxX, 16, boxWidth, boxHeight);
    overlayCtx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    overlayCtx.lineWidth = 1;
    overlayCtx.strokeRect(boxX + 0.5, 16.5, boxWidth - 1, boxHeight - 1);
    overlayCtx.fillStyle = '#ffffff';
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'middle';
    overlayCtx.fillText(scoreText, overlayCanvas.width / 2, 16 + boxHeight / 2);
    overlayCtx.textAlign = 'start';
    overlayCtx.textBaseline = 'alphabetic';
}

async function processFrames(gameSpeed) {
    while (isRecording) {
        try {
            const frameTime = await nextDisplayFrame();
            if (frameTime === null || !isRecording) break;

            const sourceTimestamp = Math.round(frameTime * 1000);

            captureStats.sourceFrames++;
            if (captureStats.previousSourceTimestamp !== null) {
                captureStats.maxSourceGapUs = Math.max(
                    captureStats.maxSourceGapUs,
                    sourceTimestamp - captureStats.previousSourceTimestamp
                );
            }
            captureStats.previousSourceTimestamp = sourceTimestamp;

            const outputFrames = timeline.framesForSourceTimestamp(sourceTimestamp);

            if (outputFrames.length === 0) {
                // Keep the most recent source image ready for the next CFR tick.
                drawFrame(sourceCanvas, gameSpeed);
                continue;
            }

            // Any ticks between the previous and current captures must hold the
            // previous image. Using the new image here caused a jump forward,
            // followed by a freeze on that future frame.
            for (let index = 0; index < outputFrames.length - 1; index++) {
                queueVideoFrame(outputFrames[index]);
            }

            drawFrame(sourceCanvas, gameSpeed);
            queueVideoFrame(outputFrames[outputFrames.length - 1]);
            captureStats.maxEncoderQueue = Math.max(
                captureStats.maxEncoderQueue,
                videoEncoder.encodeQueueSize
            );
        } catch (error) {
            if (isRecording) console.error('[TETRREC] Frame capture error:', error);
            break;
        }
    }
}

function nextDisplayFrame() {
    return new Promise(resolve => {
        captureFrameResolver = resolve;
        captureAnimationFrameId = requestAnimationFrame(frameTime => {
            captureAnimationFrameId = null;
            captureFrameResolver = null;
            resolve(frameTime);
        });
    });
}

function stopCaptureLoop() {
    if (captureAnimationFrameId !== null) cancelAnimationFrame(captureAnimationFrameId);
    captureAnimationFrameId = null;
    captureFrameResolver?.(null);
    captureFrameResolver = null;
}

function queueVideoFrame(frameTiming) {
    encodePendingVideoFrame();
    pendingVideoFrame = new VideoFrame(overlayCanvas, frameTiming);
    pendingVideoFrameIsKey = frameCount === 0 || frameCount % sessionConfig.fps === 0;
    frameCount++;
}

function encodePendingVideoFrame(duration = null) {
    if (!pendingVideoFrame) return;

    let frame = pendingVideoFrame;
    if (duration !== null && duration !== pendingVideoFrame.duration) {
        frame = new VideoFrame(pendingVideoFrame, {
            timestamp: pendingVideoFrame.timestamp,
            duration
        });
        pendingVideoFrame.close();
    }

    videoEncoder.encode(frame, { keyFrame: pendingVideoFrameIsKey });
    frame.close();
    pendingVideoFrame = null;
    encodedFrameCount++;
}

function finishPendingVideoFrame() {
    if (!pendingVideoFrame) return;

    const remainingDuration = Math.round(timeline.replayTime) - pendingVideoFrame.timestamp;
    if (remainingDuration > 0) {
        encodePendingVideoFrame(remainingDuration);
    } else if (encodedFrameCount === 0) {
        // A recording shorter than one capture interval still needs one frame.
        encodePendingVideoFrame();
    } else {
        // A frame exactly on the end boundary has no display duration.
        pendingVideoFrame.close();
        pendingVideoFrame = null;
    }
}

async function stopAudio() {
    if (!audioStarted) return;

    const stopped = new Promise(resolve => {
        audioStoppedResolver = resolve;
    });
    window.postMessage({ type: 'TETR_STOP_AUDIO' }, '*');
    await Promise.race([
        stopped,
        new Promise(resolve => setTimeout(resolve, 2000))
    ]);
    audioStoppedResolver = null;
}

async function stopRecording() {
    if (!isRecording || isStopping) return;
    isRecording = false;
    isStopping = true;
    waitingForAudioInfo = false;

    try {
        stopCaptureLoop();
        if (frameProcessingPromise) await frameProcessingPromise;
        if (streamInitialized) finishPendingVideoFrame();
        await stopAudio();

        if (!streamInitialized || !videoEncoder || !muxer || encodedFrameCount === 0) {
            console.warn('[TETRREC] Recording contains no video frames');
            return;
        }

        await videoEncoder.flush();
        videoEncoder.close();
        muxer.finalize();

        console.info('[TETRREC] Recording statistics:', {
            sourceFrames: captureStats.sourceFrames,
            sourceFps: Math.round(
                (captureStats.sourceFrames * sessionConfig.gameSpeed * 100_000_000) / timeline.replayTime
            ) / 100,
            outputFrames: encodedFrameCount,
            maxSourceGapMs: Math.round(captureStats.maxSourceGapUs / 100) / 10,
            maxEncoderQueue: captureStats.maxEncoderQueue,
            replayDurationSeconds: Math.round(timeline.replayTime / 10_000) / 100
        });

        const codecs = sessionConfig.audio ? 'vp9, opus' : 'vp9';
        const blob = new Blob([muxer.target.buffer], { type: `video/webm; codecs="${codecs}"` });
        exportVideo(blob, sessionConfig);
    } catch (error) {
        console.error('[TETRREC] Failed to finalize recording:', error);
    } finally {
        streamInitialized = false;
        audioStarted = false;
        sourceCanvas = null;
        captureAnimationFrameId = null;
        captureFrameResolver = null;
        frameProcessingPromise = null;
        videoEncoder = null;
        muxer = null;
        timeline = null;
        pendingVideoFrame?.close();
        pendingVideoFrame = null;
        captureStats = null;
        sessionConfig = null;
        isStopping = false;
        syncReplayRecording();
    }
}

function exportVideo(blob, config) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.download = config.audio
        ? `tetrio_replay_with_audio_${config.fps}fps.webm`
        : `tetrio_replay_${config.fps}fps_${config.gameSpeed}x.webm`;
    anchor.href = url;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// The replay controls can be created after playback opens or reused across replays.
const replayPanelObserver = new MutationObserver(records => {
    if (!CONFIG.autoRecord && manualReplaySpeed === null && !handledReplayPanel) return;
    const panel = document.getElementById('replaytools');
    if (panel !== handledReplayPanel || records.some(record =>
        record.type === 'attributes' && (record.target === panel || record.target.contains(panel))
    )) syncReplayRecording();
});
replayPanelObserver.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'style']
});
