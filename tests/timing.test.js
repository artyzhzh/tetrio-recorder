const test = require('node:test');
const assert = require('node:assert/strict');

const { replayFrames } = require('../extension/timing.js');

test('40L includes the terminal hard drop and keeps the exact duration', () => {
    for (const fps of [10, 24, 30, 60, 120, 144]) {
        const frames = [...replayFrames(827, fps)];
        assert.equal(frames.length, Math.ceil(13.8 * fps));
        assert.equal(frames[0].tick, 0);
        assert.equal(frames.at(-1).tick, 827);
        assert.equal(frames.at(-1).timestamp + frames.at(-1).duration, 13.8);
        for (const [i, frame] of frames.entries()) {
            assert.ok(frame.duration > 0);
            if (i) assert.ok(frame.tick >= frames[i - 1].tick);
        }
    }
});

test('fractional last frames join the next round without a gap', () => {
    const first = [...replayFrames(1082, 30)];
    const second = [...replayFrames(2558, 30, 1083)];
    assert.equal(first.at(-1).timestamp + first.at(-1).duration, second[0].timestamp);
    assert.equal(second[0].tick, 0);
    assert.ok(Math.abs(second.at(-1).timestamp + second.at(-1).duration - 3642 / 60) < 1e-10);
});

test('the schedule is independent of capture and encoding delays', () => {
    const frames = [...replayFrames(4435, 60)];
    assert.equal(frames.length, 4436);
    assert.ok(frames.every((frame, index) => frame.tick === index && frame.timestamp === index / 60));
});
