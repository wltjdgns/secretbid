(function (root) {
  const RECENT_CAP = 20;
  const num = v => (Number.isFinite(v) ? v : 0);

  // one finished game: { at, mode: 'solo'|'multi', players, rank, score, chips, won }
  function merge(prev, game) {
    const p = prev || {};
    const best = Number.isFinite(p.bestScore) ? p.bestScore : null;
    return {
      games: num(p.games) + 1,
      wins: num(p.wins) + (game.won ? 1 : 0),
      bestScore: best === null ? game.score : Math.max(best, game.score),
      recent: [game, ...(Array.isArray(p.recent) ? p.recent : [])].slice(0, RECENT_CAP),
    };
  }

  const api = { merge, RECENT_CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameRecords = api;
})(typeof window !== 'undefined' ? window : globalThis);
