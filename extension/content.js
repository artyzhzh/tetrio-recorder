let CONFIG = { fps: 30, format: 'webm', audio: true, frameStep: true, autoRecord: false, showInfo: true, showScore: true };

function normalizeFps(value) {
    const fps = Math.round(Number(value));
    return Number.isFinite(fps) ? Math.min(144, Math.max(10, fps)) : 30;
}

chrome.storage.local.get({ targetFps: 30, format: 'webm', recordAudio: true, frameStep: true, autoRecord: false, showInfo: true, showScore: true }, data => {
    CONFIG.format = data.format === 'mp4' ? 'mp4' : 'webm';
    CONFIG.fps = normalizeFps(data.targetFps);
    CONFIG.audio = Boolean(data.recordAudio);
    CONFIG.frameStep = Boolean(data.frameStep);
    CONFIG.autoRecord = Boolean(data.autoRecord);
    CONFIG.showInfo = Boolean(data.showInfo);
    CONFIG.showScore = Boolean(data.showScore);
    syncReplayRecording();
});
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.format) CONFIG.format = changes.format.newValue === 'mp4' ? 'mp4' : 'webm';
    if (changes.targetFps) CONFIG.fps = normalizeFps(changes.targetFps.newValue);
    if (changes.recordAudio) CONFIG.audio = Boolean(changes.recordAudio.newValue);
    if (changes.showInfo) CONFIG.showInfo = Boolean(changes.showInfo.newValue);
    if (changes.showScore) CONFIG.showScore = Boolean(changes.showScore.newValue);
    if (changes.frameStep) CONFIG.frameStep = Boolean(changes.frameStep.newValue);
    if (changes.autoRecord) {
        CONFIG.autoRecord = Boolean(changes.autoRecord.newValue);
        syncReplayRecording();
    }
});

let loadedScoreboard = null;

async function loadReplayMetadata(file) {
    if (!file || !/\.ttrm?$/i.test(file.name)) return;

    try {
        const replay = JSON.parse(await file.text());
        loadedScoreboard = TetrRecReplayScore.parseReplayScoreboard(replay);

        if (loadedScoreboard) {
            const names = loadedScoreboard.players.map(player => player.username).join(' — ');
            console.info(
                `[TETRREC] Match scoreboard loaded: ${names}, rounds: ${loadedScoreboard.winners.length}`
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
    if (CONFIG.audio || CONFIG.frameStep) return 1;

    const maxMultiplier = Math.floor((currentMonitorHz + 1) / CONFIG.fps);
    for (const speed of [10, 5, 2, 1]) {
        if (speed <= maxMultiplier) return speed;
    }
    return 1;
}

function applySpeedButton(multiplier) {
    const button = document.getElementById(`replaytools_button_${multiplier}x`);
    if (button) {
        button.click();
        if (!CONFIG.frameStep || CONFIG.audio) console.log(`[TETRREC] Replay speed: ${multiplier}x`);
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
let sessionConfig;
let captureId;
let resolveCapture;
let audioRate;
let audioReady;
let audioStopped;
let captureTask;
let driver;
let output;
let video;
let audio;
let audioWrites;
let audioError;
let audioOrigin;
let frameCount;
let encodedFrames;
let startedAt;
let videoSeconds;
let directCapture;
let completedRounds;
let scoreboard;
const overlayCanvas = document.createElement('canvas');
const overlayCtx = overlayCanvas.getContext('2d', { alpha: false });

window.addEventListener('message', event => {
    const message = event.data;
    if (event.source !== window || !message) return;
    if (message.type === 'TETR_AUDIO_INFO') {
        audioRate = message.sampleRate;
        audioReady?.(audioRate);
    } else if (message.type === 'TETR_AUDIO_ERROR' && !message.silent) {
        audioReady?.(null);
        if (audio) audioError = Error(message.msg || 'Audio encoding failed');
    } else if (message.type === 'TETR_AUDIO_STOPPED') {
        audioStopped?.();
    } else if (message.type === 'TETR_AUDIO_CHUNK' && audio) {
        audioOrigin ??= message.timestamp;
        const track = audio;
        audioWrites = audioWrites.then(async () => {
            if (audioError) return;
            const chunk = new EncodedAudioChunk({
                type: message.chunkType, timestamp: message.timestamp - audioOrigin,
                duration: message.duration, data: message.data
            });
            await track.add(Mediabunny.EncodedPacket.fromEncodedChunk(chunk),
                message.meta ? { decoderConfig: message.meta } : undefined);
        }).catch(error => { audioError = error; });
    }
});

function nextPaint() {
    return new Promise(resolve => {
        resolveCapture = resolve;
        captureId = requestAnimationFrame(time => {
            resolveCapture = null;
            resolve(time);
        });
    });
}

async function startRecordingInit(gameSpeed) {
    isRecording = true;
    const precise = CONFIG.frameStep && !CONFIG.audio;
    sessionConfig = { ...CONFIG, gameSpeed: precise ? null : gameSpeed, precise };
    frameCount = 0;
    encodedFrames = videoSeconds = 0;
    startedAt = performance.now();
    completedRounds = 0;
    scoreboard = CONFIG.showScore && handledReplayPanel.classList.contains('multi')
        ? TetrRecReplayScore.readMatchLog(document) : null;
    audioWrites = Promise.resolve();
    audioError = audioOrigin = null;
    captureTask = record(document.getElementById('pixi'), handledReplayPanel);
    try {
        await captureTask;
    } catch (error) {
        console.error('[TETRREC] Recording failed:', error);
        if (isRecording) void stopRecording();
    }
}

async function record(canvas, panel) {
    if (sessionConfig.audio && !audioRate) {
        const rate = await new Promise(resolve => {
            audioReady = resolve;
            window.postMessage({ type: 'TETR_REQ_AUDIO_INFO' }, '*');
            setTimeout(() => resolve(null), 2000);
        });
        audioReady = null;
        if (!isRecording) return;
        if (!rate) throw Error('Audio unavailable. Click the game screen or disable audio.');
    }
    const { fps, precise, format, showInfo, showScore } = sessionConfig;
    const mp4 = format === 'mp4';
    overlayCanvas.width = canvas.width & ~1;
    overlayCanvas.height = canvas.height & ~1;
    directCapture = precise && fps <= 60 && !showInfo && !(showScore && panel.classList.contains('multi')) &&
        canvas.width === overlayCanvas.width && canvas.height === overlayCanvas.height;
    const bitrate = 4_500_000;
    const latencyMode = precise ? 'quality' : 'realtime';
    const webmCodecs = precise ? ['vp8', 'vp9'] : ['vp9', 'vp8'];
    const codec = await Mediabunny.getFirstEncodableVideoCodec(
        mp4 ? ['avc', 'vp9'] : webmCodecs,
        { width: overlayCanvas.width, height: overlayCanvas.height, bitrate, latencyMode }
    );
    if (!codec) throw Error('No supported video encoder for this format and canvas size.');
    sessionConfig.videoCodec = codec;
    if (sessionConfig.audio) {
        const aac = mp4 && (await AudioEncoder.isConfigSupported({
            codec: 'mp4a.40.2', sampleRate: audioRate, numberOfChannels: 2, bitrate: 128000
        })).supported;
        sessionConfig.audioCodec = aac ? 'aac' : 'opus';
    }
    if (!isRecording) return;
    output = new Mediabunny.Output({
        format: mp4 ? new Mediabunny.Mp4OutputFormat() : new Mediabunny.WebMOutputFormat(),
        target: new Mediabunny.BufferTarget()
    });
    video = new Mediabunny.CanvasSource(directCapture ? canvas : overlayCanvas, {
        codec, bitrate, keyFrameInterval: 1, latencyMode,
        onEncodedPacket: () => { encodedFrames++; }
    });
    output.addVideoTrack(video);
    if (sessionConfig.audio) {
        audio = new Mediabunny.EncodedAudioPacketSource(sessionConfig.audioCodec);
        output.addAudioTrack(audio);
    }
    await output.start();
    if (!isRecording) return;
    if (audio) window.postMessage({ type: 'TETR_START_AUDIO', codec: sessionConfig.audioCodec }, '*');
    if (precise) {
        driver = new ReplayDriver(panel);
        await stepReplay(canvas, fps);
    } else {
        await captureLive(canvas, panel);
    }
}

async function stepReplay(canvas, fps) {
    let offset = 0;
    while (isRecording) {
        const readyDeadline = performance.now() + 30000;
        const transitionStart = performance.now();
        let transitionFrames = 0;
        while (isRecording && !driver.ready) {
            const now = await nextPaint();
            if (!isRecording || driver.ready) break;
            // Keep the actual round result animation and the next countdown.
            // Only the transition uses wall time. Resume tick timing at GO.
            if (offset && driver.panel.classList.contains('multi') &&
                (now - transitionStart) * fps >= transitionFrames * 1000) {
                const index = Math.floor((now - transitionStart) * fps / 1000);
                if (!directCapture) drawFrame(canvas, 'STEP');
                await video.add(offset / 60 + index / fps, 1 / fps);
                transitionFrames = index + 1;
                videoSeconds = offset / 60 + transitionFrames / fps;
                frameCount++;
            }
            if (isRecording && !driver.ready && performance.now() > readyDeadline) {
                throw Error('Replay controls did not become ready');
            }
        }
        if (!isRecording) break;
        offset += transitionFrames * 60 / fps;
        const round = currentRound();
        if (driver.panel?.classList.contains('multi')) {
            // The left board enables the controls before the right board
            // necessarily finishes its own countdown. Seek only after both run.
            driver.observePlayers(round);
            if (driver.paused) driver.play.click();
            const deadline = performance.now() + 3000;
            while (isRecording && !driver.playersStarted) {
                if (!driver.ready || performance.now() > deadline) throw Error('PvP replay did not start on both boards');
                await nextPaint();
            }
            if (!isRecording) break;
        }
        const scheduledEnd = driver.beginRound();
        let end = scheduledEnd;
        // Leave the current RAF batch once. PIXI re-registers its ticker
        // inside its callback, so our next callback runs after it. Subsequent
        // captures keep this order while the encoder accepts frames.
        await new Promise(resolve => setTimeout(resolve, 0));
        let previous = -1;
        for (const frame of replayFrames(scheduledEnd, fps, offset)) {
            if (!isRecording || frame.tick > end) break;
            if (frame.tick !== previous) {
                if (previous >= 0) {
                    if (!driver.ready) {
                        driver.checkTick(previous);
                        // The previous sample is already encoded, including
                        // its full duration at output rates below 60 FPS.
                        end = previous;
                        console.info('[TETRREC] Round closed between samples', { round, end, scheduledEnd });
                        break;
                    }
                    driver.check(previous);
                }
                const target = Math.min(end - 1, frame.tick);
                const stoppedAt = driver.advanceTo(target);
                if (stoppedAt === undefined && frame.tick === end) {
                    // The forward button stops at end - 1. Resume for the
                    // terminal event (which can contain the final hard drop).
                    driver.release();
                    const deadline = performance.now() + 10000;
                    while (isRecording && driver.ready) {
                        await nextPaint();
                        if (isRecording && performance.now() > deadline && driver.ready) {
                            throw Error('Round did not finish');
                        }
                    }
                }
                if (isRecording) await nextPaint();
                if (!isRecording) break;
                if (stoppedAt !== undefined || (frame.tick < end && !driver.ready)) {
                    const actual = stoppedAt ?? target;
                    driver.checkTick(actual);
                    if (driver.ready || currentRound() !== round) throw Error('Unexpected round transition');
                    console.info('[TETRREC] Round ended during stepping', { round, actual, end });
                    end = actual;
                    frame.tick = actual;
                } else if (frame.tick < end) driver.check(frame.tick);
                else if (currentRound() !== round) throw Error('Missed the end of the round');
                completedRounds = round - 1 + Number(frame.tick === end);
                if (!directCapture) drawFrame(canvas, 'STEP');
                previous = frame.tick;
            }
            if (end !== scheduledEnd) {
                frame.duration = Math.min(frame.duration, (offset + end + 1) / 60 - frame.timestamp);
                if (frame.duration < 1e-6) break;
            }
            await video.add(frame.timestamp, frame.duration);
            videoSeconds = frame.timestamp + frame.duration;
            frameCount++;
        }
        if (!isRecording) break;
        driver.release();
        console.info('[TETRREC] Round complete', { round, end, frameCount });
        offset = end === scheduledEnd ? offset + end + 1 : videoSeconds * 60;
    }
}

function currentRound() {
    const names = document.querySelectorAll('#data_replay span');
    const round = Number(names[2]?.textContent);
    return Number.isInteger(round) && round > 0 ? round : 1;
}

async function captureLive(canvas, panel) {
    const { fps, gameSpeed } = sessionConfig;
    let origin;
    let next = 0;
    let activeRound = null;
    while (isRecording) {
        const now = await nextPaint();
        if (!isRecording) break;
        if (audioError) throw audioError;
        origin ??= now;
        const index = Math.floor((now - origin) * gameSpeed * fps / 1000);
        if (index < next) continue;
        if (!panel.classList.contains('disabled')) {
            activeRound = currentRound();
            completedRounds = activeRound - 1;
        } else if (activeRound !== null) {
            completedRounds = activeRound;
        }
        drawFrame(canvas, gameSpeed + 'x');
        await video.add(index / fps, 1 / fps);
        videoSeconds = (index + 1) / fps;
        next = index + 1;
        frameCount++;
    }
}

async function stopRecording() {
    if (!isRecording || isStopping) return;
    isRecording = false;
    isStopping = true;
    cancelAnimationFrame(captureId);
    resolveCapture?.(null);
    audioReady?.(null);
    try {
        if (audio) {
            await new Promise(resolve => {
                audioStopped = resolve;
                window.postMessage({ type: 'TETR_STOP_AUDIO' }, '*');
                setTimeout(resolve, 2000);
            });
            audioStopped = null;
        }
        await captureTask;
        await audioWrites;
        if (audioError) throw audioError;
        if (!frameCount) return;
        await output.finalize();
        const elapsed = (performance.now() - startedAt) / 1000;
        console.info('[TETRREC] Recording statistics:', {
            frameCount, encodedFrames, videoSeconds, exportSeconds: +elapsed.toFixed(3),
            speedup: +(videoSeconds / elapsed).toFixed(2), ...sessionConfig
        });
        exportVideo(new Blob([output.target.buffer], { type: 'video/' + sessionConfig.format }), sessionConfig);
    } catch (error) {
        console.error('[TETRREC] Export failed:', error);
        alert('Recording stopped: ' + error.message);
    } finally {
        driver?.release();
        if (output && output.state !== 'finalized') await output.cancel().catch(console.error);
        driver = output = video = audio = captureTask = null;
        isStopping = false;
        syncReplayRecording();
    }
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
        overlayCtx.fillText(`REC | ${sessionConfig.fps} FPS | ${audioStatus} | SPD: ${gameSpeed}`, 35, 53, 350);
    }
    if (sessionConfig.showScore) drawMatchScore();
}

function drawMatchScore() {
    if (!handledReplayPanel.classList.contains('multi')) return;
    scoreboard ??= TetrRecReplayScore.readMatchLog(document) ?? loadedScoreboard;
    if (!scoreboard) return;
    const names = Array.from(document.querySelectorAll('#data_replay span'),
        span => span.textContent.trim().toLowerCase());
    const players = names.slice(0, 2).map(name =>
        scoreboard.players.find(player => player.username.toLowerCase() === name));
    if (players.length !== 2 || players.some(player => !player)) return;
    const scores = TetrRecReplayScore.scoreAfter(scoreboard, completedRounds);
    const scoreText = `${players[0].username.toUpperCase()}  ${scores[players[0].id]} — ${scores[players[1].id]}  ${players[1].username.toUpperCase()}`;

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
    const boxY = sessionConfig.showInfo && boxX < 410 ? 80 : 16;
    overlayCtx.fillRect(boxX, boxY, boxWidth, boxHeight);
    overlayCtx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    overlayCtx.lineWidth = 1;
    overlayCtx.strokeRect(boxX + 0.5, boxY + 0.5, boxWidth - 1, boxHeight - 1);
    overlayCtx.fillStyle = '#ffffff';
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'middle';
    overlayCtx.fillText(scoreText, overlayCanvas.width / 2, boxY + boxHeight / 2);
    overlayCtx.textAlign = 'start';
    overlayCtx.textBaseline = 'alphabetic';
}

function exportVideo(blob, config) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.download = config.audio
        ? `tetrio_replay_with_audio_${config.fps}fps.${config.format}`
        : `tetrio_replay_${config.fps}fps_${config.precise ? "step" : config.gameSpeed + "x"}.${config.format}`;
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
