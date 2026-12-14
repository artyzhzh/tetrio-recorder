(function (root, factory) {
    const api = factory();

    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.TetrRecReplayScore = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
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
        // Preserve round indices even for missing or tied games.
        const winners = rounds.map(round => {
            if (!Array.isArray(round)) return null;
            const id = findRoundWinnerId(round);
            return playerIds.has(id) ? id : null;
        });
        if (!winners.some(Boolean)) return null;
        return { players, winners };
    }

    // The results screen stays in the DOM while an online replay is playing.
    // Each row uses the same left/right order as the two player headers.
    function readMatchLog(doc) {
        const players = ['self', 'opponent'].map(id => {
            const header = doc.getElementById('multilog_' + id);
            const username = header?.dataset.username || header?.querySelector('.leagueplayer_name')?.textContent;
            return { id, username: username?.trim() };
        });
        if (players.some(player => !player.username)) return null;
        const winners = Array.from(doc.querySelectorAll('#multilog .multilog_result'), row => {
            const won = players.filter(player => row.querySelector('.multilog_result_' + player.id + '.success'));
            return won.length === 1 ? won[0].id : null;
        });
        return winners.some(Boolean) ? { players, winners } : null;
    }

    function scoreAfter(scoreboard, completedRounds) {
        const scores = Object.fromEntries(scoreboard.players.map(player => [player.id, 0]));
        for (const winner of scoreboard.winners.slice(0, completedRounds)) {
            if (winner) scores[winner]++;
        }
        return scores;
    }

    return { parseReplayScoreboard, readMatchLog, scoreAfter };
});
