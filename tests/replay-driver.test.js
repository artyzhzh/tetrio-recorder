const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../extension/replay-driver.js'), 'utf8');
const ReplayDriver = vm.runInNewContext(source + '\nReplayDriver', {
    document: { getElementById: () => null }
});

function pausedDriver() {
    const driver = new ReplayDriver({ classList: new Set() });
    driver.panel.classList.contains = driver.panel.classList.has;
    driver.owned = true;
    driver.timestamp = { textContent: 'frame 489' };
    driver.play = { textContent: 'ǣ', click() { this.textContent = 'ǣ'; } };
    return driver;
}

test('the recorder restores pause when the game resumes at the expected tick', () => {
    const driver = pausedDriver();
    driver.play.textContent = 'Ǥ';
    driver.check(489);
    assert.equal(driver.paused, true);
    assert.equal(driver.tick, 489);
});

test('PvP waits for both readers and detects drift hidden by the toolbar', () => {
    const driver = pausedDriver();
    driver.readers = { recLeft: '489', recRight: '-1' };
    assert.equal(driver.playersStarted, false);
    driver.readers.recRight = '488';
    assert.equal(driver.playersStarted, true);
    assert.throws(() => driver.check(489), /left 489, right 488/);
    driver.readers.recRight = '489';
    driver.check(489);
});

test('a failed pause and an actual timestamp mismatch are distinct errors', () => {
    const driver = pausedDriver();
    driver.play = { textContent: 'Ǥ', click() {} };
    assert.throws(() => driver.check(489), /restore replay pause/);
    assert.throws(() => driver.check(488), /drift at tick 488 .*observed 489/);
});

test('a round ending inside a multi-tick step stops further clicks', () => {
    const driver = pausedDriver();
    driver.forward = { click() {
        driver.timestamp.textContent = 'frame 490';
        driver.panel.classList.add('disabled');
    } };
    assert.equal(driver.advanceTo(492), 490);
    assert.equal(driver.tick, 490);
});
