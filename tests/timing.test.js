const test = require('node:test');
const assert = require('node:assert/strict');

const { FrameTimeline } = require('../extension/timing.js');

test('uses accelerated source time instead of the number of captured frames', () => {
    const timeline = new FrameTimeline(10, 5);

    assert.deepEqual(timeline.framesForSourceTimestamp(1_000_000), [
        { timestamp: 0, duration: 100_000 }
    ]);
    assert.deepEqual(timeline.framesForSourceTimestamp(1_020_000), [
        { timestamp: 100_000, duration: 100_000 }
    ]);
    assert.deepEqual(timeline.framesForSourceTimestamp(1_060_000), [
        { timestamp: 200_000, duration: 100_000 },
        { timestamp: 300_000, duration: 100_000 }
    ]);
});

test('fills CFR gaps when capture drops a hardware frame', () => {
    const timeline = new FrameTimeline(30, 2);
    timeline.framesForSourceTimestamp(0);

    const frames = timeline.framesForSourceTimestamp(100_000);
    assert.deepEqual(frames.map(frame => frame.timestamp), [
        33_333, 66_667, 100_000, 133_333, 166_667, 200_000
    ]);
});

test('keeps fractional frame durations accurate at 30 fps', () => {
    const timeline = new FrameTimeline(30, 1);
    const frames = [
        ...timeline.framesForSourceTimestamp(0),
        ...timeline.framesForSourceTimestamp(100_000)
    ];

    assert.deepEqual(frames, [
        { timestamp: 0, duration: 33_333 },
        { timestamp: 33_333, duration: 33_334 },
        { timestamp: 66_667, duration: 33_333 },
        { timestamp: 100_000, duration: 33_333 }
    ]);
});

test('exposes the exact observed replay end for the final partial frame', () => {
    const timeline = new FrameTimeline(10, 5);
    const frames = timeline.framesForSourceTimestamp(2_000_000);
    frames.push(...timeline.framesForSourceTimestamp(2_050_000));

    const lastFrame = frames.at(-1);
    assert.equal(timeline.replayTime, 250_000);
    assert.equal(lastFrame.timestamp, 200_000);
    assert.equal(timeline.replayTime - lastFrame.timestamp, 50_000);
});
