(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Hashi = isNode ? require('./hashi.js') : root.Hashi;
  if (!Hashi) throw new Error('game-state.js: load hashi.js before game-state.js');

  // the stored solution is used only by paid help (hint, wrong-bridge check), never by placing or completion
  function create(puzzle, startedAt) {
    const g = Hashi.geometryOf(puzzle);
    return {
      g, size: puzzle.size, islands: puzzle.islands, solution: puzzle.solution,
      bridges: new Array(g.L).fill(0), fixed: [], notes: [], history: [],
      startedAt, finishedAt: null, helped: false,
    };
  }

  const blocked = s => s.finishedAt !== null;
  const elapsedSeconds = (s, now) => Math.floor(((s.finishedAt ?? now) - s.startedAt) / 1000);
  const isFixed = (s, l) => s.fixed.includes(l);

  // a link that already carries a bridge across this one, or -1
  const blockerOf = (s, l) => { const c = s.g.crosses[l].find(c => s.bridges[c] > 0); return c === undefined ? -1 : c; };

  const isSolved = (g, bridges) => Hashi.isSolution(g, bridges);
  const settle = (s, bridges, now) => (isSolved(s.g, bridges) ? now : null);

  // step +1 walks 0 -> 1 -> 2 -> 0, step -1 walks back; a new bridge may not cross another one
  function cycle(s, l, now, step = 1) {
    if (blocked(s) || isFixed(s, l) || l < 0 || l >= s.g.L) return s;
    const v = (s.bridges[l] + (step > 0 ? 1 : 2)) % 3;
    if (s.bridges[l] === 0 && blockerOf(s, l) >= 0) return s;
    const bridges = s.bridges.slice();
    bridges[l] = v;
    return { ...s, bridges, history: [...s.history, s.bridges], finishedAt: settle(s, bridges, now) };
  }

  // a note on an island ("I am done here"); it plays no part in judging
  function toggleNote(s, i) {
    if (blocked(s)) return s;
    const notes = s.notes.includes(i) ? s.notes.filter(x => x !== i) : [...s.notes, i];
    return { ...s, notes };
  }

  function undo(s) {
    if (blocked(s) || s.history.length === 0) return s;
    return { ...s, bridges: s.history[s.history.length - 1], history: s.history.slice(0, -1) };
  }

  const sums = s => Hashi.islandSums(s.g, s.bridges);
  function islandStatuses(s) {
    const got = sums(s);
    return got.map((v, i) => (v > s.g.num[i] ? 'over' : v === s.g.num[i] ? 'done' : 'open'));
  }

  // every count met but the islands fall into several groups: the number of groups, else 0
  function splitGroups(s) {
    if (s.finishedAt !== null) return 0;
    const got = sums(s);
    if (got.some((v, i) => v !== s.g.num[i])) return 0;
    const n = Hashi.groupsOf(s.g, s.bridges).count;
    return n > 1 ? n : 0;
  }

  // share of islands whose count is exactly met, 0-100
  function progress(s) {
    const got = sums(s);
    const met = got.filter((v, i) => v === s.g.num[i]).length;
    return s.g.n === 0 ? 0 : Math.floor((100 * met) / s.g.n);
  }

  const truth = (s, l) => +s.solution[l];

  // set link l to its true count in a snapshot, clearing anything that would cross it
  function placeTrue(s, from, l) {
    const bridges = from.slice();
    bridges[l] = truth(s, l);
    if (bridges[l] > 0) for (const c of s.g.crosses[l]) if (!isFixed(s, c)) bridges[c] = 0;
    return bridges;
  }

  // the link a paid hint fills: one whose count differs from the answer, a missing bridge before a wrong one
  function hintLink(s, rng = Math.random) {
    const wrong = s.bridges.map((v, l) => l).filter(l => !isFixed(s, l) && s.bridges[l] !== truth(s, l));
    const want = wrong.filter(l => truth(s, l) > 0);
    const pool = want.length ? want : wrong;
    return pool.length ? pool[Math.floor(rng() * pool.length)] : -1;
  }

  // paid hint: one link takes its true count and stays fixed; every history snapshot gets it too
  function revealLink(s, l, now) {
    if (blocked(s) || l < 0 || isFixed(s, l)) return s;
    const bridges = placeTrue(s, s.bridges, l);
    return {
      ...s, bridges, fixed: [...s.fixed, l], history: s.history.map(h => placeTrue(s, h, l)),
      finishedAt: settle(s, bridges, now), helped: true,
    };
  }

  // paid check: links holding more bridges than the answer
  const wrongBridges = s => s.bridges.flatMap((v, l) => (v > truth(s, l) ? [l] : []));

  const api = {
    create, isSolved, isBlocked: blocked, cycle, toggleNote, undo, blockerOf, islandStatuses, splitGroups, progress,
    hintLink, revealLink, wrongBridges, isFixed, elapsedSeconds,
  };
  if (isNode) module.exports = api;
  else root.HashiGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
