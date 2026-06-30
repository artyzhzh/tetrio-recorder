// 1. ГЛОБАЛЬНЫЕ НАСТРОЙКИ
let CONFIG = { fps: 30, audio: true };
chrome.storage.local.get({ targetFps: 30, recordAudio: true }, (data) => {
    CONFIG.fps = data.targetFps;
    CONFIG.audio = data.recordAudio;
});
chrome.storage.onChanged.addListener((changes) => {
    if (changes.targetFps) CONFIG.fps = changes.targetFps.newValue;
    if (changes.recordAudio) CONFIG.audio = changes.recordAudio.newValue;
});

// ====================================================================
// 2. БЕЗОПАСНАЯ ИНЪЕКЦИЯ СКРИПТА
// ====================================================================
function injectAudioCatcher() {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('inject.js');
    script.onload = function () { this.remove(); };
    (document.head || document.documentElement).appendChild(script);
}
injectAudioCatcher();

// ====================================================================
// 3. НЕПРЕРЫВНЫЙ ТРЕКЕР ГЕРЦОВКИ (ЗАЩИТА ОТ ЛАГОВ)
// ====================================================================
let currentMonitorHz = 60;
let frameTimes = [];

function trackFPS(time) {
    frameTimes.push(time);
    if (frameTimes.length > 30) frameTimes.shift(); // Храним последние 30 кадров
    if (frameTimes.length > 10) {
        const delta = frameTimes[frameTimes.length - 1] - frameTimes[0];
        const hz = Math.round((frameTimes.length - 1) / (delta / 1000));
        // Обновляем герцовку только если нет жестких лагов
        if (hz > 20) currentMonitorHz = hz;
    }
    requestAnimationFrame(trackFPS);
}
requestAnimationFrame(trackFPS);

function getOptimalGameSpeed() {
    // Я УБРАЛ БЛОКИРОВКУ ЗВУКА. 
    // Теперь ускорение работает всегда, это главная фича!
    const safeHz = currentMonitorHz + 5;
    const maxMultiplier = Math.floor(safeHz / CONFIG.fps);

    for (let speed of [10, 5, 2, 1]) {
        if (speed <= maxMultiplier) return speed;
    }
    return 1;
}

// Надежный клик по ID с защитой от перезаписи состояния игры
function applySpeedButton(multiplier) {
    const btnId = `replaytools_button_${multiplier}x`;
    const btn = document.getElementById(btnId);

    if (btn) {
        // 1. Кликаем сразу при открытии интерфейса
        btn.click();

        // 2. Броня от перезаписи: Tetr.io подгружает старые настройки (например, 2x)
        // с небольшой задержкой. Мы дублируем нажатие, чтобы "перебить" память игры.
        setTimeout(() => btn.click(), 150);
        setTimeout(() => btn.click(), 400);
        setTimeout(() => btn.click(), 800);

        console.log(`[TETRREC] Ускорение зафиксировано: ${multiplier}x`);
        return multiplier;
    }

    console.warn(`[TETRREC] Кнопка ${btnId} не найдена, возврат на 1x`);
    const resetBtn = document.getElementById("replaytools_button_1x");
    if (resetBtn) {
        resetBtn.click();
        setTimeout(() => resetBtn.click(), 150);
        setTimeout(() => resetBtn.click(), 400);
        setTimeout(() => resetBtn.click(), 800);
    }
    return 1;
}

// ====================================================================
// 4. ДОБАВЛЕНИЕ КНОПКИ ЗАПИСИ
// ====================================================================
let observer = null;
let replayTools = null;

setInterval(() => {
    const replayBtn = document.getElementById("watchreplay_results");
    replayTools = document.getElementById("replaytools");

    if (replayBtn && replayTools && !document.getElementById("TETRREC_recordreplay")) {
        const recordBtn = document.createElement('div');
        recordBtn.className = "ns rg_target_pri watchreplay downloadreplay TETRREC";
        recordBtn.id = "TETRREC_recordreplay";
        recordBtn.innerHTML = "⏺";
        recordBtn.style.color = "#ff4444";

        document.getElementById("results_replayinfo_anchor").insertBefore(recordBtn, replayBtn);

        if (!observer) {
            observer = new MutationObserver((mutations) => {
                if (mutations[0].target.classList.contains("hidden")) {
                    if (isRecording) stopRecording();
                } else {
                    if (!isRecording) startRecordingInit();
                }
            });
        }
        recordBtn.onclick = () => {
            observer.observe(replayTools, { attributes: true });
            replayBtn.click();
        };
    }
}, 1000);

// ====================================================================
// 5. ЛОГИКА ЗАПИСИ И СИНХРОНИЗАЦИИ
// ====================================================================
let isRecording = false;
let videoEncoder = null;
let muxer = null;
let frameCount = 0;
let firstAudioTimestamp = -1;
let firstVideoTimestamp = -1; // Новая переменная для аппаратной синхронизации

let trackProcessor = null;
let frameReader = null;
let captureStream = null;

const overlayCanvas = document.createElement('canvas');
const overlayCtx = overlayCanvas.getContext('2d', { willReadFrequently: true });

window.addEventListener('message', e => {
    if (e.data.type === 'TETR_AUDIO_ERROR') {
        alert("Звук не найден! Пожалуйста, кликни мышкой по экрану игры и попробуй записать еще раз.");
        isRecording = false;
    }
    if (e.data.type === 'TETR_AUDIO_INFO') initRecordStream(e.data.sampleRate);
    if (e.data.type === 'TETR_AUDIO_CHUNK' && isRecording && muxer) {
        if (firstAudioTimestamp === -1) firstAudioTimestamp = e.data.timestamp;
        const normalizedTimestamp = e.data.timestamp - firstAudioTimestamp;
        const chunkData = new Uint8Array(e.data.data);
        const chunk = new EncodedAudioChunk({
            type: e.data.chunkType, timestamp: normalizedTimestamp,
            duration: e.data.duration, data: chunkData
        });
        try { muxer.addAudioChunk(chunk, e.data.meta ? { decoderConfig: e.data.meta } : undefined); } catch (err) { }
    }
});

async function startRecordingInit() {
    if (isRecording) return;
    isRecording = true;

    if (CONFIG.audio) {
        window.postMessage({ type: 'TETR_REQ_AUDIO_INFO' }, '*');
    } else {
        initRecordStream(null);
    }
}

async function initRecordStream(audioSampleRate) {
    if (typeof WebMMuxer === 'undefined') return console.error("WebMMuxer не найден!");

    frameCount = 0;
    firstAudioTimestamp = -1;
    firstVideoTimestamp = -1;

    const canvas = document.getElementById("pixi");
    const idealSpeed = getOptimalGameSpeed();
    const actualGameSpeed = applySpeedButton(idealSpeed);
    const captureFps = CONFIG.fps * actualGameSpeed;

    const encWidth = canvas.width % 2 === 0 ? canvas.width : canvas.width - 1;
    const encHeight = canvas.height % 2 === 0 ? canvas.height : canvas.height - 1;

    overlayCanvas.width = encWidth;
    overlayCanvas.height = encHeight;

    const muxerOptions = {
        target: new WebMMuxer.ArrayBufferTarget(),
        video: { codec: 'V_VP9', width: encWidth, height: encHeight, frameRate: CONFIG.fps }
    };

    if (CONFIG.audio && audioSampleRate) {
        muxerOptions.audio = { codec: 'A_OPUS', sampleRate: audioSampleRate, numberOfChannels: 2 };
    }

    muxer = new WebMMuxer.Muxer(muxerOptions);

    videoEncoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: e => console.error("Ошибка видео:", e)
    });

    videoEncoder.configure({
        codec: 'vp09.00.10.08', width: encWidth, height: encHeight,
        bitrate: 4500000, framerate: CONFIG.fps
    });

    if (CONFIG.audio && audioSampleRate) window.postMessage({ type: 'TETR_START_AUDIO' }, '*');

    captureStream = canvas.captureStream(captureFps);
    trackProcessor = new MediaStreamTrackProcessor({ track: captureStream.getVideoTracks()[0] });
    frameReader = trackProcessor.readable.getReader();

    processFrames(actualGameSpeed);
}

async function processFrames(gameSpeed) {
    let framesSkipped = 0;

    while (isRecording) {
        try {
            const { done, value: originalFrame } = await frameReader.read();
            if (done || !isRecording) {
                if (originalFrame) originalFrame.close();
                break;
            }

            if (framesSkipped < 5) {
                framesSkipped++;
                originalFrame.close();
                continue;
            }

            // Захватываем аппаратную метку времени первого кадра
            if (firstVideoTimestamp === -1) firstVideoTimestamp = originalFrame.timestamp;

            overlayCtx.fillStyle = 'black';
            overlayCtx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);
            overlayCtx.drawImage(originalFrame, 0, 0, overlayCanvas.width, overlayCanvas.height);

            overlayCtx.fillStyle = 'rgba(0, 0, 0, 0.7)';
            overlayCtx.fillRect(20, 20, 380, 50);

            overlayCtx.fillStyle = '#42c062';
            overlayCtx.font = '24px "Segoe UI", Arial, sans-serif';
            const audioStatus = CONFIG.audio ? "AUDIO ON" : "AUDIO OFF";
            overlayCtx.fillText(`REC | ${CONFIG.fps} FPS | ${audioStatus} | SPD: ${gameSpeed}x`, 35, 53);

            let frameTimestamp;
            if (gameSpeed === 1) {
                // ИДЕАЛЬНАЯ СИНХРОНИЗАЦИЯ: используем реальное время видеокарты для совпадения со звуком
                frameTimestamp = originalFrame.timestamp - firstVideoTimestamp;
            } else {
                // МАТЕМАТИЧЕСКАЯ СИНХРОНИЗАЦИЯ: при ускорении создаем гладкие синтетические метки
                frameTimestamp = Math.round((frameCount * 1000000) / CONFIG.fps);
            }

            const newFrame = new VideoFrame(overlayCanvas, { timestamp: frameTimestamp });
            const insertKeyFrame = (frameCount === 0) || (frameCount % CONFIG.fps === 0);

            videoEncoder.encode(newFrame, { keyFrame: insertKeyFrame });

            originalFrame.close();
            newFrame.close();
            frameCount++;
        } catch (error) { break; }
    }
}

async function stopRecording() {
    if (!isRecording) return;
    isRecording = false;

    if (CONFIG.audio) window.postMessage({ type: 'TETR_STOP_AUDIO' }, '*');
    if (frameReader) await frameReader.cancel();
    if (captureStream) captureStream.getTracks().forEach(t => t.stop());

    await videoEncoder.flush();
    videoEncoder.close();
    muxer.finalize();

    const buffer = muxer.target.buffer;
    const blob = new Blob([buffer], { type: 'video/webm; codecs="vp9, opus"' });
    exportVid(blob);
}

function exportVid(blob) {
    const vid = document.createElement('video');
    vid.src = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = CONFIG.audio ? `tetrio_replay_with_audio.webm` : `tetrio_replay_${CONFIG.fps}fps.webm`;
    a.href = vid.src;
    a.click();
}
