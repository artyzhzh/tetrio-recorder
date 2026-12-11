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

        const actualSampleRate = window.__TETR_AUDIO_CTX.sampleRate || 48000;

        audioEncoder = new AudioEncoder({
            output: (chunk, meta) => {
                const buffer = new ArrayBuffer(chunk.byteLength);
                chunk.copyTo(buffer);

                let configMeta = undefined;
                // Include the OpusHead description required for audio decoding.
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
            error: err => console.error("[TETRREC] AudioEncoder error:", err)
        });

        audioEncoder.configure({
            codec: 'opus', sampleRate: actualSampleRate,
            numberOfChannels: 2, bitrate: 128000
        });

        const audioTrack = window.__TETR_AUDIO_DEST.stream.getAudioTracks()[0];
        trackProcessor = new MediaStreamTrackProcessor({ track: audioTrack });
        frameReader = trackProcessor.readable.getReader();

        while (isRecordingAudio) {
            try {
                const { done, value: audioData } = await frameReader.read();
                if (done || !isRecordingAudio) {
                    if (audioData) audioData.close();
                    break;
                }
                audioEncoder.encode(audioData);
                audioData.close();
            } catch (err) { break; }
        }
    } else if (e.data.type === 'TETR_STOP_AUDIO') {
        isRecordingAudio = false;
        if (frameReader) await frameReader.cancel();
        if (audioEncoder) {
            await audioEncoder.flush();
            audioEncoder.close();
        }
        audioEncoder = null;
        frameReader = null;
        trackProcessor = null;
        window.postMessage({ type: 'TETR_AUDIO_STOPPED' }, '*');
    }
});
