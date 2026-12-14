const test = require('node:test');
const assert = require('node:assert/strict');

const { parseReplayScoreboard, readMatchLog, scoreAfter } = require('../extension/replay-score.js');

test('online match log keeps player order and missing results without a file', () => {
    const names = { multilog_self: 'Bob', multilog_opponent: 'Alice' };
    const board = readMatchLog({
        getElementById: id => ({ dataset: { username: names[id] } }),
        querySelectorAll: () => ['opponent', null, 'self'].map(winner => ({
            querySelector: selector => selector === '.multilog_result_' + winner + '.success'
        }))
    });
    assert.deepEqual(board.players.map(p => p.username), ['Bob', 'Alice']);
    assert.deepEqual(scoreAfter(board, 2), { self: 0, opponent: 1 });
    assert.deepEqual(scoreAfter(board, 3), { self: 1, opponent: 1 });
});

const replay = {
    replay: {
        leaderboard: [
            { id: 'left', username: 'LEFT', wins: 2 },
            { id: 'right', username: 'RIGHT', wins: 1 }
        ],
        rounds: [
            [
                { id: 'left', alive: true, lifetime: 10_250, replay: { frames: 600, events: [] } },
                { id: 'right', alive: false, lifetime: 10_240, replay: { frames: 598, events: [] } }
            ],
            [
                { id: 'left', alive: false, lifetime: 20_500, replay: { frames: 1200, events: [] } },
                { id: 'right', alive: true, lifetime: 20_510, replay: { frames: 1201, events: [] } }
            ],
            [
                { id: 'left', alive: true, lifetime: 5_100, replay: { frames: 300, events: [] } },
                { id: 'right', alive: false, lifetime: 5_090, replay: { frames: 299, events: [] } }
            ]
        ]
    }
};

test('score follows completed rounds even after a seek or long pause', () => {
    const scoreboard = parseReplayScoreboard(replay);
    assert.deepEqual(scoreAfter(scoreboard, 0), { left: 0, right: 0 });
    assert.deepEqual(scoreAfter(scoreboard, 2), { left: 1, right: 1 });
    assert.deepEqual(scoreAfter(scoreboard, 1), { left: 1, right: 0 });
    assert.deepEqual(scoreAfter(scoreboard, 3), { left: 2, right: 1 });
});

test('missing round data does not shift later results forward', () => {
    const data = structuredClone(replay);
    data.replay.rounds[0] = [];
    const scoreboard = parseReplayScoreboard(data);
    assert.deepEqual(scoreAfter(scoreboard, 1), { left: 0, right: 0 });
    assert.deepEqual(scoreAfter(scoreboard, 2), { left: 0, right: 1 });
});
