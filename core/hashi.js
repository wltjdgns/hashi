(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const SIZE_STEPS = [1, 2, 3, 4];
  const SIZE_LABELS = { 1: '작음', 2: '보통', 3: '큼', 4: '아주 큼' };
  // [cols, rows]; 10x13 fits a 344x450 px board area at 34 px per cell
  const DIMS = { 1: [7, 7], 2: [9, 9], 3: [9, 12], 4: [10, 13] };
  const LEVELS = [1, 2, 3, 4, 5];
  const LEVEL_LABELS = { 1: '아주 쉬움', 2: '쉬움', 3: '보통', 4: '어려움', 5: '아주 어려움' };
  const BASIC = 1, COUNT = 2, ISOLATE = 3;
  // directions: right, down, left, up
  const DR = [0, 1, 0, -1], DC = [1, 0, -1, 0];

  // ---------- geometry ----------
  // islands: string of W*H chars, '.' or '1'..'8', row-major.
  // links are the pairs of islands that see each other along a row or column (nearest island each way);
  // two links cross when they pass over the same empty cell
  const geoCache = new Map();
  function geometry(W, H, islands) {
    const key = W + 'x' + H + ':' + islands;
    if (geoCache.has(key)) return geoCache.get(key);
    const at = new Int32Array(W * H).fill(-1), isl = [];
    for (let k = 0; k < W * H; k++) if (islands[k] !== '.') { at[k] = isl.length; isl.push({ cell: k, r: Math.floor(k / W), c: k % W, n: +islands[k] }); }
    const links = [], islandLinks = isl.map(() => []), dirLink = new Int32Array(isl.length * 4).fill(-1), cellLinks = Array.from({ length: W * H }, () => []);
    isl.forEach((p, i) => {
      for (const d of [0, 1]) {
        const cells = [];
        for (let r = p.r + DR[d], c = p.c + DC[d]; r < H && c < W; r += DR[d], c += DC[d]) {
          const k = r * W + c;
          if (at[k] < 0) { cells.push(k); continue; }
          const j = at[k], l = links.length;
          links.push({ a: i, b: j, h: d === 0, cells });
          islandLinks[i].push(l); islandLinks[j].push(l);
          dirLink[i * 4 + d] = l; dirLink[j * 4 + d + 2] = l;
          for (const x of cells) cellLinks[x].push(l);
          break;
        }
      }
    });
    const crosses = links.map(() => []);
    for (const ls of cellLinks) if (ls.length === 2) { crosses[ls[0]].push(ls[1]); crosses[ls[1]].push(ls[0]); }
    const g = { W, H, islands, n: isl.length, isl, num: isl.map(p => p.n), links, L: links.length, islandLinks, dirLink, crosses, at };
    if (geoCache.size > 200) geoCache.clear();
    geoCache.set(key, g);
    return g;
  }
  const geometryOf = p => { const [W, H] = DIMS[p.size]; return geometry(W, H, p.islands); };

  // ---------- rules on a full assignment ----------
  // bridges: array of 0..2 per link
  function islandSums(g, bridges) {
    const s = new Array(g.n).fill(0);
    g.links.forEach((lk, l) => { const v = +bridges[l] || 0; s[lk.a] += v; s[lk.b] += v; });
    return s;
  }
  // connected groups of islands joined by at least one bridge; returns the group id per island and the count
  function groupsOf(g, bridges) {
    const id = new Array(g.n).fill(-1);
    let count = 0;
    for (let s = 0; s < g.n; s++) {
      if (id[s] >= 0) continue;
      const stack = [s];
      id[s] = count;
      while (stack.length) {
        const i = stack.pop();
        for (const l of g.islandLinks[i]) {
          if (!(+bridges[l] > 0)) continue;
          const j = g.links[l].a === i ? g.links[l].b : g.links[l].a;
          if (id[j] < 0) { id[j] = count; stack.push(j); }
        }
      }
      count++;
    }
    return { id, count };
  }
  const crossingFree = (g, bridges) => g.links.every((_, l) => !(+bridges[l] > 0) || g.crosses[l].every(c => !(+bridges[c] > 0)));
  function isSolution(g, bridges) {
    if (bridges.length !== g.L || !crossingFree(g, bridges)) return false;
    const s = islandSums(g, bridges);
    if (s.some((v, i) => v !== g.num[i])) return false;
    return groupsOf(g, bridges).count === 1;
  }

  // ---------- solver ----------
  // each link holds a mask of values still possible: bit 1 = 0 bridges, bit 2 = 1, bit 4 = 2
  const LO = [9, 0, 1, 0, 2, 0, 1, 0], HI = [-1, 0, 1, 1, 2, 2, 2, 2];
  const atMost = v => (v >= 2 ? 7 : v === 1 ? 3 : v === 0 ? 1 : 0);
  const atLeast = v => (v <= 0 ? 7 : v === 1 ? 6 : v === 2 ? 4 : 0);

  function newState(g) {
    return { g, dom: new Uint8Array(g.L).fill(7), bad: false, changes: 0 };
  }
  function restrict(st, l, mask) {
    const m = st.dom[l] & mask;
    if (m === st.dom[l]) return false;
    st.dom[l] = m;
    if (!m) st.bad = true;
    st.changes++;
    return true;
  }
  const decided = st => st.dom.every(m => m === 1 || m === 2 || m === 4);

  // tier 1 to a fixpoint: crossings, no more than an island still needs, an island whose number equals what its links can hold takes them all
  function basic(st) {
    const g = st.g, before = st.changes;
    for (let again = true; again && !st.bad;) {
      again = false;
      for (let l = 0; l < g.L; l++) if (LO[st.dom[l]] >= 1) for (const c of g.crosses[l]) if (restrict(st, c, 1)) again = true;
      for (let i = 0; i < g.n && !st.bad; i++) {
        const ls = g.islandLinks[i], n = g.num[i];
        let lo = 0, hi = 0;
        for (const l of ls) { lo += LO[st.dom[l]]; hi += HI[st.dom[l]]; }
        if (lo > n || hi < n) { st.bad = true; break; }
        for (const l of ls) {
          if (restrict(st, l, atMost(n - (lo - LO[st.dom[l]])))) again = true;
          if (hi === n && restrict(st, l, 1 << HI[st.dom[l]])) again = true;
        }
      }
    }
    return st.changes - before;
  }

  // tier 2, one deduction: a link must carry at least the number minus what the island's other links can hold
  function countStep(st) {
    const g = st.g;
    for (let i = 0; i < g.n; i++) {
      const ls = g.islandLinks[i], n = g.num[i];
      let hi = 0;
      for (const l of ls) hi += HI[st.dom[l]];
      for (const l of ls) if (restrict(st, l, atLeast(n - (hi - HI[st.dom[l]])))) return true;
    }
    return false;
  }

  // groups joined by links that surely carry a bridge; slack = bridges the group's islands still need
  function settledGroups(st) {
    const g = st.g, parent = Array.from({ length: g.n }, (_, i) => i);
    const find = x => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
    for (let l = 0; l < g.L; l++) if (LO[st.dom[l]] >= 1) { const a = find(g.links[l].a), b = find(g.links[l].b); if (a !== b) parent[a] = b; }
    const size = new Array(g.n).fill(0), slack = new Array(g.n).fill(0), need = new Array(g.n).fill(0);
    for (let i = 0; i < g.n; i++) {
      let lo = 0;
      for (const l of g.islandLinks[i]) lo += LO[st.dom[l]];
      need[i] = g.num[i] - lo;
      const r = find(i);
      size[r]++; slack[r] += need[i];
    }
    return { find, size, slack, need };
  }

  // tier 3, one deduction: a bridge may not close off a finished group that is not every island,
  // and a group with a single way out must use it
  function isolateStep(st) {
    const g = st.g;
    if (g.n < 2) return false;
    const { find, size, slack } = settledGroups(st);
    for (let l = 0; l < g.L; l++) {
      const m = st.dom[l];
      if (m === 1 || m === 2 || m === 4) continue;
      const ra = find(g.links[l].a), rb = find(g.links[l].b), lo = LO[m];
      for (const v of [1, 2]) {
        if (!(m & (1 << v))) continue;
        const same = ra === rb;
        const s = (same ? slack[ra] : slack[ra] + slack[rb]) - 2 * (v - lo);
        const z = same ? size[ra] : size[ra] + size[rb];
        if (s === 0 && z < g.n && restrict(st, l, ~(1 << v) & 7)) return true;
      }
    }
    const outs = new Map();
    for (let l = 0; l < g.L; l++) {
      if (HI[st.dom[l]] < 1) continue;
      const ra = find(g.links[l].a), rb = find(g.links[l].b);
      if (ra === rb) continue;
      for (const r of [ra, rb]) { const o = outs.get(r); if (o === undefined) outs.set(r, [l]); else if (o.length < 2) o.push(l); }
    }
    for (let i = 0; i < g.n; i++) {
      const r = find(i);
      if (r !== i || size[r] === g.n) continue;
      const o = outs.get(r);
      if (!o) { st.bad = true; return false; }
      if (o.length === 1 && restrict(st, o[0], 6)) return true;
    }
    return false;
  }

  // share of islands forced from the empty board by their own number alone: it equals what its neighbours can take
  function openingShare(g) {
    let k = 0;
    for (let i = 0; i < g.n; i++) {
      let cap = 0;
      for (const l of g.islandLinks[i]) { const lk = g.links[l]; cap += Math.min(2, g.num[lk.a === i ? lk.b : lk.a]); }
      if (cap === g.num[i]) k++;
    }
    return g.n ? k / g.n : 1;
  }

  // weights reflect how much harder each tier feels; effort sums the deductions a solve takes
  const WEIGHT = { 1: 1, 2: 6, 3: 20 };

  function runSolver(g, maxTier = ISOLATE) {
    const st = newState(g);
    const used = { 1: 0, 2: 0, 3: 0 };
    let tier = BASIC;
    const opening = openingShare(g);
    for (;;) {
      used[1] += basic(st);
      if (st.bad) return { solved: false, st, used, tier, opening };
      if (decided(st)) break;
      if (maxTier >= COUNT && countStep(st)) { used[2]++; tier = Math.max(tier, COUNT); continue; }
      if (maxTier >= ISOLATE && isolateStep(st)) { used[3]++; tier = ISOLATE; continue; }
      return { solved: false, st, used, tier, opening };
    }
    const bridges = Array.from(st.dom, m => LO[m]);
    if (!isSolution(g, bridges)) return { solved: false, st, used, tier, opening };
    const effort = used[1] * WEIGHT[1] + used[2] * WEIGHT[2] + used[3] * WEIGHT[3];
    return { solved: true, st, used, tier, opening, effort, bridges };
  }

  function solve(g, opts = {}) {
    const r = runSolver(g, opts.maxTier || ISOLATE);
    return {
      bridges: r.solved ? r.bridges.join('') : null,
      techniques: { basic: r.used[1], count: r.used[2], isolate: r.used[3] },
      tier: r.solved ? r.tier : null, effort: r.solved ? r.effort : null, opening: r.opening,
    };
  }

  // plain backtracking over links in order, independent of the solver's rules: island sums, crossings, one group at the end
  function countSolutions(g, limit = 2) {
    const L = g.L, val = new Int8Array(L), sum = new Int32Array(g.n);
    const left = new Int32Array(g.n);
    g.links.forEach(lk => { left[lk.a]++; left[lk.b]++; });
    let count = 0;
    const dfs = l => {
      if (count >= limit) return;
      if (l === L) { if (groupsOf(g, val).count === 1) count++; return; }
      const { a, b } = g.links[l];
      left[a]--; left[b]--;
      for (let v = 0; v <= 2; v++) {
        if (v > 0 && g.crosses[l].some(c => c < l && val[c] > 0)) break;
        const sa = sum[a] + v, sb = sum[b] + v;
        if (sa > g.num[a] || sb > g.num[b]) break;
        if (sa + 2 * left[a] < g.num[a] || sb + 2 * left[b] < g.num[b]) continue;
        if (left[a] === 0 && sa !== g.num[a]) continue;
        if (left[b] === 0 && sb !== g.num[b]) continue;
        val[l] = v; sum[a] = sa; sum[b] = sb;
        dfs(l + 1);
        sum[a] -= v; sum[b] -= v; val[l] = 0;
        if (count >= limit) break;
      }
      left[a]++; left[b]++;
    };
    dfs(0);
    return count;
  }

  // ---------- rating ----------
  // level = hardest rule needed, how many islands the first pass settles, how many tier-3 steps; tuned with tests/tools/measure.cjs
  const OPEN1 = 0.4;
  const ISO5 = 3;
  function levelOf(g, r) {
    if (!r || !r.solved) return null;
    if (r.tier === ISOLATE) return r.used[3] >= ISO5 ? 5 : 4;
    if (r.tier === COUNT) return 3;
    return r.opening >= OPEN1 ? 1 : 2;
  }
  const rate = g => levelOf(g, runSolver(g));

  // ---------- generation ----------
  // per level: islands per cell, chance of a double bridge, chance to add each possible extra (loop) bridge
  const PARAMS = {
    1: { density: 0.17, dbl: 0.55, extra: 0.0 },
    2: { density: 0.22, dbl: 0.45, extra: 0.1 },
    3: { density: 0.25, dbl: 0.35, extra: 0.25 },
    4: { density: 0.27, dbl: 0.3, extra: 0.35 },
    5: { density: 0.27, dbl: 0.25, extra: 0.5 },
  };

  // grows a tree of islands joined by bridges from one island, then adds loop bridges that cross nothing
  function makeLayout(W, H, p, rng) {
    const occ = new Int8Array(W * H); // 0 empty, 1 island, 2 under a bridge
    const cells = [], sums = new Map();
    const target = Math.max(4, Math.round(W * H * p.density * (0.9 + 0.2 * rng())));
    const isIsland = (r, c) => r >= 0 && c >= 0 && r < H && c < W && occ[r * W + c] === 1;
    const lonely = (r, c) => [0, 1, 2, 3].every(d => !isIsland(r + DR[d], c + DC[d]));
    const bridge = (a, b, path) => {
      const v = rng() < p.dbl ? 2 : 1;
      for (const k of path) occ[k] = 2;
      sums.set(a, (sums.get(a) || 0) + v); sums.set(b, (sums.get(b) || 0) + v);
    };
    const first = Math.floor(rng() * W * H);
    occ[first] = 1; cells.push(first);
    for (let tries = 0; cells.length < target && tries < target * 40; tries++) {
      const from = cells[Math.floor(rng() * cells.length)], d = Math.floor(rng() * 4);
      const r0 = Math.floor(from / W), c0 = from % W;
      const room = d === 0 ? W - 1 - c0 : d === 1 ? H - 1 - r0 : d === 2 ? c0 : r0;
      if (room < 2) continue;
      const len = 2 + Math.floor(rng() * (Math.min(room, 6) - 1));
      const path = [];
      let ok = true;
      for (let s = 1; s < len && ok; s++) { const k = (r0 + DR[d] * s) * W + c0 + DC[d] * s; if (occ[k]) ok = false; else path.push(k); }
      const r = r0 + DR[d] * len, c = c0 + DC[d] * len, k = r * W + c;
      if (!ok || occ[k] || !lonely(r, c)) continue;
      occ[k] = 1; cells.push(k);
      bridge(from, k, path);
    }
    if (cells.length < target * 0.85) return null;
    for (const from of cells.slice()) {
      const r0 = Math.floor(from / W), c0 = from % W;
      for (const d of [0, 1]) {
        const path = [];
        for (let r = r0 + DR[d], c = c0 + DC[d]; r < H && c < W; r += DR[d], c += DC[d]) {
          const k = r * W + c;
          if (occ[k] === 2) break;
          if (occ[k] === 1) { if (path.length && rng() < p.extra) bridge(from, k, path); break; }
          path.push(k);
        }
      }
    }
    let s = '';
    for (let k = 0; k < W * H; k++) s += occ[k] === 1 ? String(sums.get(k)) : '.';
    return s;
  }

  function* steps(size, level, rng) {
    if (!SIZE_STEPS.includes(size) || !LEVELS.includes(level)) throw new Error('bad size or level: ' + size + ' ' + level);
    const [W, H] = DIMS[size];
    for (;;) {
      const islands = makeLayout(W, H, PARAMS[level], rng);
      yield;
      if (!islands) continue;
      const g = geometry(W, H, islands);
      const r = runSolver(g);
      if (levelOf(g, r) !== level) continue;
      return { size, level, islands, solution: r.bridges.join('') };
    }
  }

  function generate(size, level, rng = Math.random) {
    const it = steps(size, level, rng);
    for (;;) { const s = it.next(); if (s.done) return s.value; }
  }

  // same puzzle as generate with the same rng, built in slices so the page keeps answering
  function generateAsync(size, level, rng = Math.random, sliceMs = 12) {
    return new Promise((resolve, reject) => {
      let it;
      const run = () => {
        try {
          it = it || steps(size, level, rng);
          const until = Date.now() + sliceMs;
          for (;;) {
            const s = it.next();
            if (s.done) return resolve(s.value);
            if (Date.now() >= until) return setTimeout(run, 0);
          }
        } catch (e) { reject(e); }
      };
      setTimeout(run, 0);
    });
  }

  // shape check for puzzles that arrive from the room database
  function validBoard(b) {
    if (!b || !SIZE_STEPS.includes(b.size) || !LEVELS.includes(b.level)) return false;
    const [W, H] = DIMS[b.size];
    if (typeof b.islands !== 'string' || b.islands.length !== W * H || !/^[.1-8]+$/.test(b.islands)) return false;
    const g = geometry(W, H, b.islands);
    return g.n >= 2 && typeof b.solution === 'string' && b.solution.length === g.L && /^[012]*$/.test(b.solution);
  }

  const coinDetail = p => ({ size: p.size, difficulty: p.level });
  const dimsLabel = size => DIMS[size].join('×');

  const api = {
    SIZE_STEPS, SIZE_LABELS, DIMS, LEVELS, LEVEL_LABELS, TIERS: { BASIC, COUNT, ISOLATE }, PARAMS, OPEN1, ISO5,
    geometry, geometryOf, islandSums, groupsOf, isSolution, solve, runSolver, countSolutions, levelOf, rate,
    makeLayout, generate, generateAsync, validBoard, coinDetail, dimsLabel,
  };
  if (isNode) module.exports = api;
  else root.Hashi = api;
})(typeof window !== 'undefined' ? window : globalThis);
