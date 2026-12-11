const test = require('node:test');
const assert = require('node:assert/strict');

const { parseReplayScoreboard, scoreAt } = require('../extension/replay-score.js');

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

test('prefers precise lifetime values for cumulative round boundaries', () => {
    const scoreboard = parseReplayScoreboard(replay);

    assert.deepEqual(scoreboard.rounds, [
        { winnerId: 'left', endTimestamp: 10_250_000 },
        { winnerId: 'right', endTimestamp: 30_760_000 },
        { winnerId: 'left', endTimestamp: 35_860_000 }
    ]);
});

test('returns the match score at a replay timestamp', () => {
    const scoreboard = parseReplayScoreboard(replay);

    assert.deepEqual(scoreAt(scoreboard, 0).scores, { left: 0, right: 0 });
    assert.deepEqual(scoreAt(scoreboard, 10_250_000).scores, { left: 1, right: 0 });
    assert.deepEqual(scoreAt(scoreboard, 31_000_000).scores, { left: 1, right: 1 });
    assert.deepEqual(scoreAt(scoreboard, 40_000_000).scores, { left: 2, right: 1 });
});
