(function (root) {
  function merge(prev, time, helped = false) {
    const num = v => (Number.isFinite(v) ? v : 0);
    const p = prev || {};
    const best = Number.isFinite(p.bestTime) ? p.bestTime : null;
    return {
      playCount: num(p.playCount) + 1,
      bestTime: helped ? best : best === null ? time : Math.min(best, time),
      totalTime: num(p.totalTime) + time,
    };
  }

  // key "<size step>-<level>", e.g. "2-3"
  const recordKey = ({ size, level }) => size + '-' + level;

  const HISTORY_CAP = 50;
  // one solved board: the islands and the bridge count per link, newest first, capped so the user document stays small
  function historyEntry(game, puzzle, time, helped, at) {
    return {
      at, size: puzzle.size, level: puzzle.level, time, helped: !!helped,
      islands: game.islands, bridges: Array.from(game.bridges, v => String(+v || 0)).join(''),
    };
  }
  const addHistory = (list, entry) => [entry, ...(Array.isArray(list) ? list : [])].slice(0, HISTORY_CAP);

  const api = { merge, recordKey, historyEntry, addHistory, HISTORY_CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameRecords = api;
})(typeof window !== 'undefined' ? window : globalThis);
