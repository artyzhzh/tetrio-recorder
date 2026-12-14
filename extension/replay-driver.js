// TETR.IO exposes replay ticks through its own paused frame controls.
// The UI reports the tick just processed (internal cursor minus one).
class ReplayDriver {
    constructor(panel) {
        this.panel = panel;
        const control = id => document.getElementById('replaytools_' + id);
        this.play = control('button_playpause');
        this.forward = control('button_forward_frame');
        this.back = control('button_backward_large');
        this.timestamp = control('timestamp');
        this.seekbar = control('seekbar');
    }

    get ready() {
        return !this.panel.classList.contains('disabled');
    }

    get tick() {
        const value = this.timestamp?.textContent.match(/frame\s+(\d+)/i);
        if (!value) throw Error('Replay frame counter unavailable');
        return Number(value[1]);
    }

    get paused() {
        return this.play.textContent.trim() === 'ǣ';
    }

    observePlayers(round) {
        if (!this.panel.classList.contains('multi')) return;
        const row = document.querySelectorAll('#multilog .multilog_result')[round - 1];
        row?.dispatchEvent(new Event('tetrrec-observe', { bubbles: true }));
        if (row?.dataset.recLeft !== undefined && row.dataset.recRight !== undefined) {
            this.readers = row.dataset;
        } else {
            console.warn('[TETRREC] Replay readers unavailable, using shared controls');
        }
    }

    get playersStarted() {
        if (this.readers) return Number(this.readers.recLeft) >= 0 && Number(this.readers.recRight) >= 0;
        return this.tick >= 2;
    }

    release() {
        if (this.readers) {
            document.dispatchEvent(new Event('tetrrec-release'));
            this.readers = null;
        }
        if (this.owned && this.ready && this.paused && this.panel.isConnected &&
            !this.panel.classList.contains('hidden')) this.play.click();
        this.owned = false;
    }

    beginRound() {
        if (!this.play || !this.forward || !this.back || !this.seekbar ||
            !['Ǥ', 'ǣ'].includes(this.play.textContent.trim())) {
            throw Error('Unsupported replay controls');
        }
        // Loop and stop intercept the terminal event and prevent export.
        if (document.querySelector('#replaytools_button_loop.active, #replaytools_button_stop.active')) {
            document.getElementById('replaytools_button_end')?.click();
        }
        if (!this.paused) this.play.click();
        if (!this.paused) throw Error('Could not pause replay');
        this.owned = true;

        // Seek to the first snapshot, including when the game has not yet
        // simulated tick 0. Never map individual target frames to mouse pixels.
        if (this.tick >= 300) {
            this.seekbar.dispatchEvent(new MouseEvent('mousedown', {clientX: 16}));
            document.dispatchEvent(new MouseEvent('mouseup'));
        }
        this.back.click();
        this.check(0);
        this.forward.click();
        this.check(1);
        // The client writes tick / GetEndEventFrame() * 100 to this CSS variable.
        // For two boards it uses the earlier end event.
        const progress = parseFloat(this.seekbar.style.getPropertyValue('--progress'));
        const end = Math.round(100 / progress);
        if (!Number.isSafeInteger(end) || end < 2 || Math.abs(end * progress - 100) > 0.001) {
            throw Error('Invalid replay progress');
        }
        this.back.click();
        this.check(0);
        return end;
    }

    checkTick(expected) {
        const observed = this.tick;
        if (observed !== expected) {
            throw Error(`Replay drift at tick ${expected} (observed ${observed})`);
        }
        // Tick zero is restored directly from a snapshot without reading events.
        if (this.readers && expected > 0) {
            const { recLeft, recRight } = this.readers;
            if (Number(recLeft) !== expected || Number(recRight) !== expected) {
                throw Error(`PvP replay drift at tick ${expected} (left ${recLeft}, right ${recRight})`);
            }
        }
    }

    check(expected) {
        this.checkTick(expected);
        if (!this.ready) throw Error(`Replay controls disabled at tick ${expected}`);
        if (!this.paused) {
            // A keyboard shortcut can resume playback between capture callbacks.
            if (this.owned && this.play.textContent.trim() === 'Ǥ') this.play.click();
            if (!this.paused) throw Error(`Could not restore replay pause at tick ${expected}`);
            this.checkTick(expected);
            console.info('[TETRREC] Restored replay pause', { tick: expected });
        }
    }

    advanceTo(target) {
        let current = this.tick;
        this.check(current);
        while (current < target) {
            this.forward.click();
            current++;
            // The game can emit "end" during advanceFrames, before the
            // recorded end event. Stop clicking as soon as it locks the panel.
            if (!this.ready) {
                this.checkTick(current);
                return current;
            }
            this.check(current);
        }
        this.check(target);
    }
}
