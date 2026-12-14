// Schedule by simulation ticks. Use absolute positions to avoid accumulating
// rounding errors at fractional frame intervals and round boundaries.
function* replayFrames(endTick, fps, offsetTicks = 0) {
    if (!Number.isSafeInteger(endTick) || endTick < 1 || !Number.isInteger(fps) || fps < 1) {
        throw new RangeError('Invalid replay length or frame rate');
    }
    const ticks = endTick + 1;
    for (let i = 0; i * 60 < ticks * fps; i++) {
        const last = (i + 1) * 60 >= ticks * fps;
        const start = i / fps;
        const stop = Math.min((i + 1) / fps, ticks / 60);
        yield {
            tick: last ? endTick : Math.floor(i * 60 / fps),
            timestamp: offsetTicks / 60 + start,
            duration: stop - start
        };
    }
}

if (typeof module === 'object') module.exports = { replayFrames };
