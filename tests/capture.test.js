const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { replayFrames } = require('../extension/timing.js');

function createCaptureContext() {
    const noop = () => {};
    const context = vm.createContext({
        replayFrames, performance, setTimeout, setInterval: noop, requestAnimationFrame: noop,
        chrome: {
            storage: { local: { get: noop }, onChanged: { addListener: noop } },
            runtime: { getURL: noop }
        },
        document: {
            createElement: () => ({ getContext: noop }),
            head: { appendChild: noop }, addEventListener: noop, querySelectorAll: () => []
        },
        window: { addEventListener: noop },
        MutationObserver: class { observe() {} }
    });
    vm.runInContext(fs.readFileSync(require.resolve('../extension/content.js'), 'utf8'), context);
    return context;
}

test('stepped capture uses one refresh per distinct tick and respects encoder backpressure', async () => {
    const context = createCaptureContext();
    for (const fps of [30, 60, 120]) {
        const schedule = [...replayFrames(119, fps)];
        let requested, rendered, paints = 0, count = 0, busy = false;
        context.controls = {
            ready: true,
            beginRound: () => 119,
            advanceTo(tick) {
                assert.equal(busy, false);
                requested = tick;
            },
            check: tick => assert.equal(requested, tick),
            release() {
                requested = 119;
                this.ready = false;
            }
        };
        context.paint = async () => {
            paints++;
            rendered = requested;
        };
        context.sink = {
            async add(timestamp, duration) {
                assert.equal(busy, false);
                busy = true;
                await Promise.resolve();
                assert.deepEqual({ tick: rendered, timestamp, duration }, schedule[count++]);
                busy = false;
                if (count === schedule.length) vm.runInContext('isRecording = false', context);
            }
        };
        await vm.runInContext(`
            driver = controls;
            nextPaint = paint;
            video = sink;
            directCapture = isRecording = true;
            frameCount = 0;
            stepReplay(null, ${fps});
        `, context);
        assert.equal(count, schedule.length);
        assert.equal(paints, Math.min(fps, 60) * 2);
    }
});

test('PvP includes the transition and waits for the second player before rewinding', async () => {
    const context = createCaptureContext();
    const samples = [];
    let now = 0, round = 0, started = false;
    context.performance = { now: () => now };
    context.document.querySelectorAll = () => [{}, {}, { textContent: String(samples.length >= 5 ? 2 : 1) }];
    context.controls = {
        panel: { classList: { contains: name => name === 'multi' } },
        ready: true,
        observePlayers() { started = false; },
        get playersStarted() { return started; },
        beginRound() {
            assert.equal(started, true);
            round++;
            return 11;
        },
        advanceTo() {},
        check() {},
        release() { this.ready = false; }
    };
    context.paint = async () => {
        now += 100;
        if (context.controls.ready) started = true;
        if (samples.length === 5) context.controls.ready = true;
        return now;
    };
    context.sink = {
        async add(timestamp, duration) {
            samples.push([timestamp, duration, vm.runInContext('completedRounds', context)]);
            if (round === 2 && samples.length === 7) vm.runInContext('isRecording = false', context);
        }
    };
    await vm.runInContext(`
        driver = controls;
        nextPaint = paint;
        video = sink;
        directCapture = isRecording = true;
        frameCount = 0;
        stepReplay(null, 10);
    `, context);
    assert.deepEqual(samples.map(s => s[2]), [0, 1, 1, 1, 1, 1, 2]);
    assert.ok(samples.every(([t], i) => !i || t >= samples[i - 1][0] + samples[i - 1][1] - 1e-9));
});
