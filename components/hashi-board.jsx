const HB_noSelect = { touchAction: 'manipulation', userSelect: 'none', WebkitUserSelect: 'none', WebkitTapHighlightColor: 'transparent' };
const HB_ISLAND_R = 0.4;
const HB_DRAG = 0.45;
const HB_LINK_REACH = 0.45;
const HB_REFUSE_MS = 1800;

// p = pixels per lattice cell; island (r, c) sits at the centre of its cell
function HB_layout(g, size) {
  const fit = Math.min(size.width / g.W, size.height / g.H);
  const p = Math.max(18, Math.min(72, Math.floor(fit)));
  return { p, w: g.W * p, h: g.H * p };
}

// cell coordinates of a pointer: (0, 0) is the centre of the top-left cell
const HB_toGrid = (p, x, y) => [x / p - 0.5, y / p - 0.5];

function HB_islandAt(g, gx, gy) {
  const c = Math.round(gx), r = Math.round(gy);
  if (r < 0 || c < 0 || r >= g.H || c >= g.W) return -1;
  const i = g.at[r * g.W + c];
  return i >= 0 && Math.hypot(gx - c, gy - r) <= 0.5 ? i : -1;
}

// the link whose span is nearest to the point, between its two islands
function HB_linkAt(g, gx, gy) {
  let best = -1, bd = HB_LINK_REACH;
  g.links.forEach((lk, l) => {
    const a = g.isl[lk.a], b = g.isl[lk.b];
    const [along, across, from, to] = lk.h ? [gx, gy - a.r, a.c, b.c] : [gy, gx - a.c, a.r, b.r];
    if (along <= from + 0.35 || along >= to - 0.35) return;
    const d = Math.abs(across);
    if (d < bd) { best = l; bd = d; }
  });
  return best;
}

// segments of a link's bridges between the island rims; count 2 gives two parallel lines
function HB_segments(g, l, count, p) {
  const lk = g.links[l], a = g.isl[lk.a], b = g.isl[lk.b];
  const ax = (a.c + 0.5) * p, ay = (a.r + 0.5) * p, bx = (b.c + 0.5) * p, by = (b.r + 0.5) * p;
  const rim = HB_ISLAND_R * p;
  const [x1, y1, x2, y2] = lk.h ? [ax + rim, ay, bx - rim, by] : [ax, ay + rim, bx, by - rim];
  const offs = count === 2 ? [-0.12 * p, 0.12 * p] : [0];
  return offs.map(o => (lk.h ? [x1, y1 + o, x2, y2 + o] : [x1 + o, y1, x2 + o, y2]));
}

// showRules: island looks derived only from the placed bridges (met / exceeded); flagged: links lit by the paid check
const HashiBoard = React.memo(function HashiBoard({ state, size, onCycle, onNote, onRefuse, disabled, showRules = true, flagged = null }) {
  const g = state.g;
  const lay = React.useMemo(() => HB_layout(g, size), [g, size.width, size.height]);
  const { p, w: bw, h: bh } = lay;
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const dragRef = React.useRef(null);
  const [refused, setRefused] = React.useState(null);

  React.useEffect(() => { if (disabled) dragRef.current = null; }, [disabled]);
  React.useEffect(() => {
    if (!refused) return;
    const t = setTimeout(() => setRefused(null), HB_REFUSE_MS);
    return () => clearTimeout(t);
  }, [refused]);

  const at = e => {
    const r = e.currentTarget.getBoundingClientRect();
    return HB_toGrid(p, e.clientX - r.left, e.clientY - r.top);
  };
  const blockedNow = () => HashiGame.isBlocked(stateRef.current);

  // a crossing or a hinted link is refused gently: the bridge in the way glows for a moment
  const tryCycle = (l, step) => {
    if (l < 0) return;
    const s = stateRef.current;
    if (HashiGame.isFixed(s, l)) { onRefuse && onRefuse('fixed'); return; }
    const blocker = s.bridges[l] === 0 ? HashiGame.blockerOf(s, l) : -1;
    if (blocker >= 0) {
      setRefused({ l, blocker, at: Date.now() });
      onRefuse && onRefuse('cross');
      return;
    }
    const next = HashiGame.cycle(s, l, Date.now(), step);
    if (next === s) return;
    stateRef.current = next;
    onCycle(l, step);
  };

  const down = e => {
    if (disabled || blockedNow() || dragRef.current || (e.button !== 0 && e.button !== 2)) return;
    e.preventDefault();
    const [gx, gy] = at(e);
    const island = HB_islandAt(g, gx, gy);
    const link = island < 0 ? HB_linkAt(g, gx, gy) : -1;
    if (e.button === 2) { if (link >= 0) tryCycle(link, -1); return; }
    if (island < 0 && link < 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    dragRef.current = { pointerId: e.pointerId, gx, gy, island, link, done: false };
  };

  // dragging from an island toward a neighbour steps that link once
  const move = e => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId || d.done) return;
    const [gx, gy] = at(e), dx = gx - d.gx, dy = gy - d.gy;
    if (Math.hypot(dx, dy) < HB_DRAG) return;
    d.done = true;
    if (d.island < 0) return;
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy > 0 ? 1 : 3);
    tryCycle(g.dirLink[d.island * 4 + dir], 1);
  };

  const end = e => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    dragRef.current = null;
    if (d.done || e.type !== 'pointerup' || blockedNow()) return;
    if (d.island >= 0) onNote && onNote(d.island);
    else tryCycle(d.link, 1);
  };

  const lineW = Math.max(2.5, p * 0.075);
  const solved = state.finishedAt !== null;
  const statuses = showRules && !solved ? HashiGame.islandStatuses(state) : null;

  const lattice = React.useMemo(() => {
    const out = [];
    for (let k = 0; k < g.W * g.H; k++) if (g.at[k] < 0) out.push(<circle key={k} cx={((k % g.W) + 0.5) * p} cy={(Math.floor(k / g.W) + 0.5) * p} r={Math.max(1.2, p * 0.045)} fill="var(--lattice)" />);
    return out;
  }, [g, p]);

  const bridges = [];
  state.bridges.forEach((v, l) => {
    if (!v) return;
    const color = HashiGame.isFixed(state, l) ? 'var(--bridge-fixed)' : 'var(--bridge)';
    HB_segments(g, l, v, p).forEach(([x1, y1, x2, y2], j) => bridges.push(
      <line key={l + ':' + j} data-link={l} data-v={v} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={lineW} strokeLinecap="round" />,
    ));
  });
  const flags = (flagged || []).flatMap(l => HB_segments(g, l, state.bridges[l] || 1, p).map(([x1, y1, x2, y2], j) => (
    <line key={l + ':' + j} data-flag={l} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--danger)" strokeWidth={lineW * 1.6}
      strokeLinecap="round" strokeDasharray={`${lineW * 1.2} ${lineW * 1.4}`} />
  )));
  const refuse = refused && [
    ...HB_segments(g, refused.blocker, state.bridges[refused.blocker] || 1, p).map(([x1, y1, x2, y2], j) => (
      <line key={'b' + j} data-refuse-blocker={refused.blocker} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--refuse)" strokeOpacity={0.35} strokeWidth={lineW * 3.2} strokeLinecap="round" />
    )),
    ...HB_segments(g, refused.l, 1, p).map(([x1, y1, x2, y2], j) => (
      <line key={'g' + j} data-refuse={refused.l} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--refuse)" strokeOpacity={0.55} strokeWidth={lineW}
        strokeLinecap="round" strokeDasharray={`${lineW} ${lineW * 1.6}`} />
    )),
  ];

  const R = HB_ISLAND_R * p, font = Math.max(12, Math.round(p * 0.5));
  const islands = g.isl.map((isl, i) => {
    const cx = (isl.c + 0.5) * p, cy = (isl.r + 0.5) * p;
    const status = statuses ? statuses[i] : 'open';
    const done = status === 'done' || solved;
    return (
      <g key={i} data-island={i} data-status={statuses ? status : undefined} data-note={state.notes.includes(i) ? 1 : undefined}>
        {/* a ring as well as the colour, so an exceeded island does not rely on colour alone */}
        {status === 'over' && <circle cx={cx} cy={cy} r={R + lineW * 0.9} fill="none" stroke="var(--danger)" strokeWidth={lineW * 0.8} />}
        <circle cx={cx} cy={cy} r={R} fill={done ? 'var(--island-done)' : 'var(--island)'}
          stroke={status === 'over' ? 'var(--danger)' : done ? 'var(--island-done)' : 'var(--island-edge)'} strokeWidth={Math.max(1.5, p * 0.04)} />
        {state.notes.includes(i) && <circle cx={cx} cy={cy} r={R * 0.8} fill="none" stroke="var(--note)" strokeWidth={Math.max(1.5, p * 0.045)} />}
        <text x={cx} y={cy} dy="0.36em" textAnchor="middle" fontSize={font} fontWeight={700} fontFamily="var(--font-num)"
          fill={status === 'over' ? 'var(--danger)' : done ? 'var(--island-done-ink)' : 'var(--island-ink)'}>{isl.n}</text>
      </g>
    );
  });

  return (
    <div data-board data-cell={p} data-w={g.W} data-h={g.H}
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onContextMenu={e => e.preventDefault()}
      style={{ ...HB_noSelect, position: 'relative', width: bw, height: bh, flexShrink: 0, touchAction: 'none', cursor: disabled ? 'default' : 'pointer', background: 'var(--board)', borderRadius: 12 }}>
      <svg width={bw} height={bh} viewBox={`0 0 ${bw} ${bh}`} style={{ display: 'block', pointerEvents: 'none' }}>
        {lattice}
        {refuse}
        {bridges}
        {flags}
        {islands}
      </svg>
    </div>
  );
});

const HB_button = {
  ...HB_noSelect, minHeight: 48, borderRadius: 12, border: '1px solid var(--hairline)', background: 'var(--paper-warm)',
  color: 'var(--ink)', fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 15, cursor: 'pointer', padding: '0 8px', minWidth: 0,
};
const HB_hintText = { flex: 1, minWidth: 0, fontFamily: 'var(--font-body)', fontSize: 14, lineHeight: 1.35, color: 'var(--ink-mute)' };
const HB_off = off => (off ? { opacity: 0.4, cursor: 'default' } : null);
// note: a calm line derived from the board only, shown in place of the input hint
function HashiTools({ onUndo, disabled, helps = [], note = null, showRules = true, onToggleRules }) {
  const hint = note
    ? <span data-hint="note" style={{ ...HB_hintText, fontWeight: 700, color: 'var(--ink-soft)' }}>{note}</span>
    : <span data-hint style={HB_hintText}>섬 사이를 누르면 다리 하나, 둘, 없음</span>;
  const undo = (
    <button data-tool="되돌리기" disabled={disabled} onClick={onUndo}
      style={{ ...HB_button, flexShrink: 0, padding: '0 12px', ...HB_off(disabled) }}>
      되돌리기
    </button>
  );
  const rules = (
    <button data-tool="규칙 표시" aria-pressed={showRules} onClick={onToggleRules}
      style={{ ...HB_button, minHeight: 44, flexShrink: 0, padding: '0 10px', fontSize: 13, whiteSpace: 'nowrap',
        color: showRules ? 'var(--ink)' : 'var(--ink-mute)', borderColor: showRules ? 'var(--ink-soft)' : 'var(--hairline)' }}>
      규칙 표시 {showRules ? '켬' : '끔'}
    </button>
  );
  // in a match there are no paid helps, so everything fits one row and the board keeps the height
  if (helps.length === 0) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', flexShrink: 0 }}>
        {undo}{hint}{rules}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', flexShrink: 0 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        {undo}
        {helps.map(h => {
          const hOff = disabled || h.disabled;
          return (
            <button key={h.label} data-help={h.label} disabled={hOff} onClick={h.onClick}
              style={{ ...HB_button, flex: '1 1 auto', padding: '0 10px', whiteSpace: 'nowrap', ...HB_off(hOff) }}>
              {h.label}
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
        {hint}{rules}
      </div>
    </div>
  );
}

Object.assign(window, { HashiBoard, HashiTools });
