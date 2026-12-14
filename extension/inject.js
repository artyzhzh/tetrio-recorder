// Only the left board updates the replay toolbar. Observe the two replay
// readers attached to the selected results row while stepping this round.
// Keep the original receivers, arguments and event arrays intact.
(() => {
    let detach = () => {};
    document.addEventListener('tetrrec-release', () => detach());
    document.addEventListener('tetrrec-observe', event => {
        detach();
        const row = event.target;
        if (!row.matches?.('#multilog .multilog_result')) return;
        const readers = row.__replays__;
        if (readers?.length !== 2 || !readers.every(r => typeof r?.GetEventsAtFrame === 'function')) return;
        const restore = readers.map((reader, index) => {
            const key = index ? 'recRight' : 'recLeft';
            const original = reader.GetEventsAtFrame;
            const own = Object.hasOwn(reader, 'GetEventsAtFrame');
            row.dataset[key] = '-1';
            function observe(frame) {
                const events = original.apply(this, arguments);
                row.dataset[key] = String(frame);
                return events;
            }
            reader.GetEventsAtFrame = observe;
            return () => {
                delete row.dataset[key];
                if (reader.GetEventsAtFrame !== observe) return;
                if (own) reader.GetEventsAtFrame = original;
                else delete reader.GetEventsAtFrame;
            };
        });
        detach = () => {
            restore.forEach(fn => fn());
            detach = () => {};
        };
    });
})();

window.__TETR_AUDIO_DEST = null;
window.__TETR_AUDIO_CTX = null;

const origConnect = AudioNode.prototype.connect;
AudioNode.prototype.connect = function (...args) {
    const dest = args[0];
    if (dest && dest.constructor && dest.constructor.name === 'AudioDestinationNode') {
        window.__TETR_AUDIO_CTX = this.context;
        if (!window.__TETR_AUDIO_DEST) {
            window.__TETR_AUDIO_DEST = this.context.createMediaStreamDestination();
        }
        origConnect.call(this, window.__TETR_AUDIO_DEST);
        window.postMessage({
            type: 'TETR_AUDIO_INFO',
            sampleRate: this.context.sampleRate
        }, '*');
    }
    return origConnect.apply(this, args);
};

let audioEncoder = null;
let trackProcessor = null;
let frameReader = null;
let isRecordingAudio = false;

window.addEventListener('message', async (e) => {
    if (e.data.type === 'TETR_REQ_AUDIO_INFO') {
        if (!window.__TETR_AUDIO_CTX) {
            window.postMessage({
                type: 'TETR_AUDIO_ERROR',
                msg: "Audio is not available yet",
                silent: Boolean(e.data.silent)
            }, '*');
            return;
        }
        window.postMessage({
            type: 'TETR_AUDIO_INFO',
            sampleRate: window.__TETR_AUDIO_CTX.sampleRate
        }, '*');
    }

    if (e.data.type === 'TETR_START_AUDIO') {
        if (!window.__TETR_AUDIO_DEST) return;
        isRecordingAudio = true;

        const reportError = error => {
            window.postMessage({ type: 'TETR_AUDIO_ERROR', msg: error.message }, '*');
        };

        audioEncoder = new AudioEncoder({
            output: (chunk, meta) => {
                const buffer = new ArrayBuffer(chunk.byteLength);
                chunk.copyTo(buffer);

                let configMeta = undefined;
                // Preserve the codec initialization data for the muxer.
                if (meta && meta.decoderConfig) {
                    configMeta = {
                        codec: meta.decoderConfig.codec,
                        sampleRate: meta.decoderConfig.sampleRate,
                        numberOfChannels: meta.decoderConfig.numberOfChannels,
                        description: meta.decoderConfig.description
                    };
                }

                window.postMessage({
                    type: 'TETR_AUDIO_CHUNK', chunkType: chunk.type,
                    timestamp: chunk.timestamp, duration: chunk.duration,
                    data: buffer, meta: configMeta
                }, '*', [buffer]);
            },
            error: reportError
        });

        const audioTrack = window.__TETR_AUDIO_DEST.stream.getAudioTracks()[0];
        // Keep a short backlog when the game stalls the main thread during rendering.
        trackProcessor = new MediaStreamTrackProcessor({ track: audioTrack, maxBufferSize: 128 });
        frameReader = trackProcessor.readable.getReader();

        while (isRecordingAudio) {
            try {
                const { done, value: audioData } = await frameReader.read();
                if (done || !isRecordingAudio) {
                    if (audioData) audioData.close();
                    break;
                }
                try {
                    // The media track can be resampled independently of the AudioContext.
                    if (audioEncoder.state === 'unconfigured') {
                        audioEncoder.configure({
                            codec: e.data.codec === 'aac' ? 'mp4a.40.2' : 'opus',
                            sampleRate: audioData.sampleRate,
                            numberOfChannels: audioData.numberOfChannels, bitrate: 128000
                        });
                    }
                    audioEncoder.encode(audioData);
                } finally {
                    audioData.close();
                }
            } catch (err) {
                if (isRecordingAudio) reportError(err);
                break;
            }
        }
    } else if (e.data.type === 'TETR_STOP_AUDIO') {
        isRecordingAudio = false;
        if (frameReader) await frameReader.cancel();
        if (audioEncoder?.state === 'configured') {
            try {
                await audioEncoder.flush();
            } catch (error) {
                window.postMessage({ type: 'TETR_AUDIO_ERROR', msg: error.message }, '*');
            }
        }
        if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
        audioEncoder = null;
        frameReader = null;
        trackProcessor = null;
        window.postMessage({ type: 'TETR_AUDIO_STOPPED' }, '*');
    }
});
