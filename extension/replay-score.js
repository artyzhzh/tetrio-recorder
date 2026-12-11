(function (root, factory) {
    const api = factory();

    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.TetrRecReplayScore = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
    const REPLAY_FPS = 60;
    const MICROSECONDS_PER_SECOND = 1_000_000;

    function findRoundWinnerId(round) {
        const alivePlayer = round.find(player => player?.alive === true);
        if (alivePlayer?.id) return alivePlayer.id;

        const declaredWinner = round.find(player => player?.replay?.events?.some(event =>
            event?.type === 'end' && event?.data?.gameoverreason === 'winner'
        ));
        return declaredWinner?.id ?? null;
    }

    function parseReplayScoreboard(data) {
        const leaderboard = data?.replay?.leaderboard;
        const rounds = data?.replay?.rounds;
        if (!Array.isArray(leaderboard) || leaderboard.length < 2 || !Array.isArray(rounds)) return null;

        const players = leaderboard.map((player, index) => ({
            id: player.id,
            username: player.username || player.id || 'PLAYER',
            order: Number.isFinite(player.naturalorder) ? player.naturalorder : index
        })).sort((a, b) => a.order - b.order).map(({ id, username }) => ({ id, username }));
        const playerIds = new Set(players.map(player => player.id));
        let cumulativeTimestamp = 0;

        const parsedRounds = rounds.map(round => {
            if (!Array.isArray(round) || round.length === 0) return null;

            const durationMs = Math.max(...round.map(player => Number(player?.lifetime) || 0));
            const durationFrames = Math.max(...round.map(player => Number(player?.replay?.frames) || 0));
            const winnerId = findRoundWinnerId(round);
            if ((durationMs <= 0 && durationFrames <= 0) || !playerIds.has(winnerId)) return null;

            const duration = durationMs > 0
                ? Math.round(durationMs * 1000)
                : Math.round(durationFrames * MICROSECONDS_PER_SECOND / REPLAY_FPS);
            cumulativeTimestamp += duration;
            return {
                winnerId,
                endTimestamp: cumulativeTimestamp
            };
        }).filter(Boolean);

        if (parsedRounds.length === 0) return null;
        return { players, rounds: parsedRounds };
    }

    function scoreAt(scoreboard, replayTimestamp) {
        const scores = Object.fromEntries(scoreboard.players.map(player => [player.id, 0]));
        let completedRounds = 0;

        for (const round of scoreboard.rounds) {
            if (round.endTimestamp > replayTimestamp) break;
            scores[round.winnerId]++;
            completedRounds++;
        }

        return { scores, completedRounds };
    }

    return { parseReplayScoreboard, scoreAt };
});
