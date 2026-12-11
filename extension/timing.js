(function (root, factory) {
    const api = factory();

    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.TetrRecTiming = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
    const MICROSECONDS_PER_SECOND = 1_000_000;

    class FrameTimeline {
        constructor(fps, playbackSpeed) {
            if (!Number.isFinite(fps) || fps <= 0) throw new RangeError('fps must be positive');
            if (!Number.isFinite(playbackSpeed) || playbackSpeed <= 0) {
                throw new RangeError('playbackSpeed must be positive');
            }

            this.fps = fps;
            this.playbackSpeed = playbackSpeed;
            this.firstSourceTimestamp = null;
            this.nextFrameIndex = 0;
            this.replayTime = 0;
        }

        // MediaStream timestamps describe real elapsed capture time. Multiplying
        // that time by the replay speed restores the replay's original timeline.
        framesForSourceTimestamp(sourceTimestamp) {
            if (!Number.isFinite(sourceTimestamp)) return [];

            if (this.firstSourceTimestamp === null) this.firstSourceTimestamp = sourceTimestamp;

            this.replayTime = Math.max(
                this.replayTime,
                (sourceTimestamp - this.firstSourceTimestamp) * this.playbackSpeed
            );

            const lastDueFrame = Math.floor(
                (this.replayTime * this.fps) / MICROSECONDS_PER_SECOND + 1e-9
            );
            const frames = [];

            while (this.nextFrameIndex <= lastDueFrame) {
                const timestamp = Math.round(
                    (this.nextFrameIndex * MICROSECONDS_PER_SECOND) / this.fps
                );
                const nextTimestamp = Math.round(
                    ((this.nextFrameIndex + 1) * MICROSECONDS_PER_SECOND) / this.fps
                );
                frames.push({ timestamp, duration: nextTimestamp - timestamp });
                this.nextFrameIndex++;
            }

            return frames;
        }
    }

    return { FrameTimeline };
});
