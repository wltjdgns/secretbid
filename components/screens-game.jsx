const GS_GRACE_MS = 2000, GS_RESEND_MS = 1500;
const GS_WHY = { none: '안 냄', hidden: '안 펼침', bad: '안 맞음', wait: '확인 중' };

function useNow(offset = 0, ms = 250) {
  const [t, setT] = React.useState(() => Date.now() + offset);
  React.useEffect(() => {
    const id = setInterval(() => setT(Date.now() + offset), ms);
    return () => clearInterval(id);
  }, [offset, ms]);
  return t;
}

// every reveal checked against its sealed hash; results are kept so each one is hashed once
function useVerified(game) {
  const [known, setKnown] = React.useState({});
  React.useEffect(() => {
    let alive = true;
    SecretBid.verifyAll(game, known).then(v => {
      if (alive && Object.keys(v).some(k => !(k in known))) setKnown(old => ({ ...old, ...v }));
    });
    return () => { alive = false; };
  }, [game, known]);
  return known;
}

// a room kept in memory for play against the computer: the same rules, no network
function useLocalRoom() {
  const ref = React.useRef(null);
  const [room, setRoom] = React.useState(null);
  const act = React.useCallback(async a => {
    const full = { now: Date.now(), ...a };
    const error = RoomRules.check(ref.current, full);
    if (error) return { ok: false, error };
    const next = RoomRules.reduce(ref.current, full);
    if (next !== ref.current) { ref.current = next; setRoom(next); }
    return { ok: true };
  }, []);
  const reset = React.useCallback(r => { ref.current = r; setRoom(r); }, []);
  return [room, act, reset];
}

// moves the game along from this client: the clock step (host first, anyone once overdue),
// revealing my sealed bid when it is time, and in solo play the computer players' bids
function useBidDriver({ room, me, act, now, solo, rep }) {
  const sealedRef = React.useRef({});
  const botRef = React.useRef({});
  const tickingRef = React.useRef(false);
  const g = room && room.game;
  const key = g ? GS_roundKey(g) : '';

  React.useEffect(() => {
    if (!room || room.status !== 'playing' || tickingRef.current) return;
    const end = RoomRules.phaseEnd(room);
    const overdue = end != null && now > end + GS_GRACE_MS;
    if (!(solo || room.host === me || overdue) || !RoomRules.due(room, now)) return;
    tickingRef.current = true;
    act({ type: 'tick', rand: Math.random() }).catch(e => console.error('tick failed:', e)).finally(() => { tickingRef.current = false; });
  }, [room, now]);

  React.useEffect(() => {
    if (!g || room.status !== 'playing' || g.phase !== 'reveal') return;
    // sent as soon as the phase opens; sent again when a write failed, or when it is still not in the room a moment
    // later (a write stuck while offline, a reconnect). A second copy is refused by the rules, so resending is safe.
    const s = sealedRef.current[key];
    if (!s || RoomRules.roundMap(g, 'reveals', g.round)[me]) return;
    if (s.sentAt && Date.now() - s.sentAt < GS_RESEND_MS) return;
    s.sentAt = Date.now();
    act({ type: 'reveal', uid: me, round: g.round, bid: s.bid, salt: s.salt })
      .then(r => { if (!r.ok && !r.error) s.sentAt = 0; }, () => { s.sentAt = 0; });
  }, [room, now]);

  React.useEffect(() => {
    if (!solo || !g || room.status !== 'playing' || rep.pending) return;
    const commits = RoomRules.roundMap(g, 'commits', g.round);
    for (const s of g.seats.filter(x => x.bot)) {
      const k = key + ':' + s.uid;
      let plan = botRef.current[k];
      if (!plan && g.phase === 'bid' && now >= g.showUntil) {
        const bid = SecretBid.botBid(s.bot, SecretBid.publicView(g, rep), s.uid, Math.random);
        const at = Math.min(now + 1200 + Math.random() * 4500, g.deadlineAt - 1500);
        plan = botRef.current[k] = { bid, salt: SecretBid.makeSalt(), at };
      }
      if (!plan) continue;
      if (g.phase === 'bid' && !plan.committed && !commits[s.uid] && now >= plan.at) {
        plan.committed = true;
        SecretBid.sealBid(g.round, s.uid, plan.bid, plan.salt).then(hash => act({ type: 'commit', uid: s.uid, round: g.round, hash }));
      }
      if (g.phase === 'reveal' && plan.committed && !plan.revealed) {
        plan.revealed = true;
        setTimeout(() => act({ type: 'reveal', uid: s.uid, round: g.round, bid: plan.bid, salt: plan.salt }), 200 + Math.random() * 600);
      }
    }
  }, [room, now, rep]);

  const commit = async bid => {
    const salt = SecretBid.makeSalt();
    const round = g.round, k = key;
    const hash = await SecretBid.sealBid(round, me, bid, salt);
    sealedRef.current[k] = { bid, salt };
    const r = await act({ type: 'commit', uid: me, round, hash }).catch(() => ({ ok: false }));
    if (!r.ok) {
      delete sealedRef.current[k];
      return r.error || '보내지 못했어요. 다시 눌러 주세요.';
    }
    return null;
  };
  return { commit, sealed: sealedRef.current[key] || null };
}

const GS_smallButton = {
  minHeight: 44, padding: '0 12px', borderRadius: 12, border: '1px solid var(--hairline)', background: 'var(--paper)', color: 'var(--ink)',
  fontFamily: 'var(--font-body)', fontWeight: 600, fontSize: 14, cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap',
};

const GS_barButton = { ...GS_smallButton, padding: '0 10px' };

function PrizeCard({ value, pot = 0, size = 'big', label }) {
  const big = size === 'big', bad = value < 0;
  return (
    <div data-prize={size} style={{
      width: big ? 70 : 46, height: big ? 88 : 60, flexShrink: 0, borderRadius: big ? 12 : 8, boxSizing: 'border-box',
      background: bad ? 'var(--card-bad)' : 'var(--card)', border: `2px solid ${bad ? 'var(--card-bad-ink)' : 'var(--card-edge)'}`,
      color: bad ? 'var(--card-bad-ink)' : 'var(--card-ink)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', position: 'relative',
    }}>
      <span style={{ fontFamily: 'var(--font-num)', fontWeight: 800, fontSize: big ? 36 : 22, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{value > 0 ? value : value === null || value === undefined ? '' : value}</span>
      <span style={{ fontSize: big ? 12 : 10, fontWeight: 600, marginTop: 2 }}>{label || (bad ? '벌점' : '점')}</span>
      {pot > 0 && !bad && (
        <span data-pot style={{ position: 'absolute', top: -10, right: -12, padding: '2px 7px', borderRadius: 999, background: 'var(--accent)', color: 'var(--paper)', fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap' }}>+{pot}</span>
      )}
    </div>
  );
}

// one revealed bid: green when it took the card, crossed when it was matched, red when it took the penalty
// a seat that sealed but did not show a valid bid ('hidden'/'bad') lost every chip: struck-out red outline
function BidTile({ bid, why, state, delay = 0, small = false }) {
  const style = {
    win: { background: 'var(--mark)', color: 'var(--paper)', border: 'var(--mark)' },
    cancel: { background: 'var(--paper-dark)', color: 'var(--ink-mute)', border: 'var(--hairline)' },
    penalty: { background: 'var(--danger)', color: 'var(--paper)', border: 'var(--danger)' },
    plain: { background: 'var(--paper)', color: 'var(--ink)', border: 'var(--hairline)' },
    forfeit: { background: 'var(--paper)', color: 'var(--danger)', border: 'var(--danger)' },
  }[state];
  const lost = why === 'hidden' || why === 'bad';
  return (
    <span data-anim data-bid-tile={state} title={lost ? `${GS_WHY[why]} · 칩 전부 잃음` : undefined} style={{
      display: 'inline-flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: small ? 36 : 48, height: small ? 30 : 40,
      borderRadius: 8, border: `1.5px solid ${style.border}`, background: style.background, color: style.color, boxSizing: 'border-box', flexShrink: 0,
      animation: `sb-flip 380ms ease-out ${delay}ms both`, fontFamily: 'var(--font-num)', fontWeight: 800, fontSize: small ? 15 : 19, lineHeight: 1,
      textDecoration: state === 'cancel' ? 'line-through' : 'none', fontVariantNumeric: 'tabular-nums',
    }}>
      {bid}
      {why && why !== 'ok' && <span style={{ fontSize: 9, fontWeight: 600, marginTop: 1, textDecoration: 'none' }}>{GS_WHY[why]}</span>}
    </span>
  );
}

const tileState = (rd, uid) => (rd.card < 0 ? (rd.takers.includes(uid) ? 'penalty' : 'plain') : rd.winner === uid ? 'win' : (rd.forfeit || []).includes(uid) ? 'forfeit' : rd.cancelled.includes(uid) ? 'cancel' : 'plain');

// who took what in a settled round, in one line
function roundSentence(rd, names, me, last) {
  const who = uid => (uid === me ? '내가' : `${names[uid]} 님이`);
  const forfeit = rd.forfeit || [];
  const lost = forfeit.length ? ` · ${forfeit.map(u => (u === me ? '나' : names[u])).join(', ')} 안 펼쳐서 칩 전부 잃음` : '';
  if (rd.card < 0) return (rd.takers.length === Object.keys(rd.bids).length ? `모두 같아서 다 같이 ${rd.gain}점` : `${rd.takers.map(u => (u === me ? '나' : names[u])).join(', ')} ${rd.gain}점`) + lost;
  if (rd.winner) return `${who(rd.winner)} ${rd.gain}점을 가져가요` + lost;
  return (last ? '모두 겹쳐서 아무도 못 가져갔어요' : `모두 겹쳤어요. ${rd.card + rd.pot}점이 다음 판으로 넘어가요`) + lost;
}

function HistoryTable({ rep, me, compact = false }) {
  const seats = rep.seats;
  if (!rep.rounds.length) return <p style={{ fontSize: 14, color: 'var(--ink-mute)', textAlign: 'center', margin: '16px 0' }}>아직 펼친 판이 없어요.</p>;
  const th = { padding: '6px 2px', fontSize: 12, fontWeight: 600, color: 'var(--ink-mute)', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
  const anyLost = rep.rounds.some(rd => (rd.forfeit || []).length);
  return (
    <>
    <table data-history style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
      <thead>
        <tr style={{ borderBottom: '1px solid var(--hairline)' }}>
          <th style={{ ...th, width: compact ? 40 : 52 }}>카드</th>
          {seats.map(s => <th key={s.uid} style={{ ...th, color: s.uid === me ? 'var(--ink)' : 'var(--ink-mute)' }}>{s.uid === me ? '나' : s.name}</th>)}
        </tr>
      </thead>
      <tbody>
        {rep.rounds.map(rd => (
          <tr key={rd.round} style={{ borderBottom: '1px solid var(--hairline)' }}>
            <td style={{ textAlign: 'center', padding: '4px 0', fontFamily: 'var(--font-num)', fontWeight: 800, fontSize: 15, color: rd.card < 0 ? 'var(--danger)' : 'var(--ink)' }}>
              {rd.card}{rd.pot > 0 && rd.card > 0 && <span style={{ fontSize: 11, color: 'var(--accent)' }}>+{rd.pot}</span>}
            </td>
            {seats.map(s => (
              <td key={s.uid} style={{ textAlign: 'center', padding: '4px 0' }}>
                <BidTile bid={rd.bids[s.uid]} why={rd.why[s.uid]} state={tileState(rd, s.uid)} small />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    {anyLost && <p data-forfeit-note style={{ fontSize: 12, color: 'var(--danger)', textAlign: 'center', margin: '8px 0 0', wordBreak: 'keep-all' }}>안 펼침·안 맞음: 칩 전부 잃고 카드는 못 가져가요(벌점 카드는 가져가요)</p>}
    </>
  );
}

function GS_Sheet({ title, onClose, children }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'var(--scrim)', opacity: 0.7 }} />
      <div style={{ position: 'relative', width: 'min(560px, 100%)', maxHeight: '85%', display: 'flex', flexDirection: 'column', background: 'var(--paper)', borderRadius: '16px 16px 0 0', border: '1px solid var(--hairline)', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 4px 4px 16px', borderBottom: '1px solid var(--hairline)' }}>
          <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--ink)' }}>{title}</span>
          <button onClick={onClose} style={{ ...GS_smallButton, border: 'none', background: 'transparent', color: 'var(--ink-soft)' }}>닫기</button>
        </div>
        <div style={{ overflowY: 'auto', padding: 12, minHeight: 0 }}>{children}</div>
      </div>
    </div>
  );
}

function BidPanel({ chips, onCommit }) {
  const [pick, setPick] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const v = Math.max(0, Math.min(chips, pick));
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const e = await onCommit(v);
    if (e) { setError(e); setBusy(false); }
  };
  React.useEffect(() => {
    const onKey = e => {
      if (e.target && (e.target.tagName === 'INPUT' && e.target.type === 'text')) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+') setPick(p => Math.min(chips, p + 1));
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-') setPick(p => Math.max(0, p - 1));
      else if (e.key === 'Enter') send();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const step = { ...GS_smallButton, width: 48, minHeight: 46, fontSize: 24, padding: 0 };
  return (
    <div data-bid-panel style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button aria-label="하나 덜" style={step} onClick={() => setPick(Math.max(0, v - 1))} disabled={v <= 0}>−</button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <span data-bid-value style={{ fontFamily: 'var(--font-num)', fontSize: 34, fontWeight: 800, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>{v}</span>
          <span style={{ fontSize: 14, color: 'var(--ink-mute)', marginLeft: 4 }}>/ {chips}칩</span>
        </div>
        <button aria-label="하나 더" style={step} onClick={() => setPick(Math.min(chips, v + 1))} disabled={v >= chips}>+</button>
      </div>
      <input data-bid-range type="range" min={0} max={chips} step={1} value={v} onChange={e => setPick(Number(e.target.value))} disabled={chips === 0}
        aria-label="걸 칩" style={{ width: '100%', margin: 0, height: 24 }} />
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--danger)', textAlign: 'center' }}>{error}</div>}
      <PrimaryButton onClick={send} disabled={busy}>{busy ? '봉인하는 중' : `${v}칩 몰래 걸기`}</PrimaryButton>
    </div>
  );
}

function PlayScreen({ room, me, act, solo = false, multi = null, breakpoint, onQuit, onDone }) {
  const offset = solo ? 0 : window.getServerTimeOffset();
  const now = useNow(offset);
  const g = room.game;
  const verified = useVerified(g);
  const rep = React.useMemo(() => SecretBid.replay(g, verified, room.status), [g, verified, room.status]);
  const { commit, sealed } = useBidDriver({ room, me, act, now, solo, rep });
  const [sheet, setSheet] = React.useState(null);
  const { isWide, isShortScreen } = breakpoint || {};
  const side = !!isWide && !isShortScreen;

  const finished = room.status === 'finished';
  const lastRd = rep.rounds[rep.rounds.length - 1];
  const showing = !!lastRd && (finished ? g.phase === 'done' : g.phase === 'bid' && now < g.showUntil);
  React.useEffect(() => {
    if (!finished) return;
    const wait = g.phase === 'done' ? Math.max(0, (g.finishedAt || 0) + SecretBid.SHOW_MS - now) : 0;
    const t = setTimeout(onDone, wait);
    return () => clearTimeout(t);
  }, [finished]);

  const here = RoomRules.present(room);
  const names = Object.fromEntries(rep.seats.map(s => [s.uid, s.name]));
  const commits = RoomRules.roundMap(g, 'commits', g.round);
  const mine = rep.seats.some(s => s.uid === me);
  const committed = !!commits[me];
  const bidOpen = !finished && g.phase === 'bid' && now >= g.showUntil && mine && !committed;
  const waitingOn = rep.seats.filter(s => here[s.uid] && !commits[s.uid]).length;

  const card = showing ? lastRd.card : g.deck[g.round];
  const pot = showing ? lastRd.pot : rep.pot;
  const nextCard = showing ? (finished ? null : g.deck[g.round]) : g.deck[g.round + 1];
  const left = SecretBid.unseen(g.deck).sort((a, b) => a - b);
  const roundNo = (showing ? lastRd.round : g.round) + 1;

  const end = showing ? g.showUntil : RoomRules.phaseEnd(room);
  const secs = end ? Math.max(0, Math.ceil((end - now) / 1000)) : null;
  const phaseText = finished ? '끝' : showing ? '다음 판까지' : g.phase === 'bid' ? '거는 시간' : '펼치는 시간';
  const quit = () => {
    const ask = solo ? '그만할까요? 이번 판은 기록되지 않아요.' : '방에서 나갈까요? 남은 판은 0칩으로 처리돼요.';
    if (finished || window.confirm(ask)) onQuit();
  };

  const topBar = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderBottom: '1px solid var(--hairline)', background: 'var(--paper)', flexShrink: 0 }}>
      <span data-hud="round" style={{ fontFamily: 'var(--font-num)', fontWeight: 800, fontSize: 18, color: 'var(--ink)', whiteSpace: 'nowrap' }}>{roundNo}<span style={{ fontSize: 13, color: 'var(--ink-mute)', fontWeight: 600 }}>/{SecretBid.ROUNDS}판</span></span>
      <span data-hud="timer" title={phaseText} style={{ flex: 1, minWidth: 0, fontFamily: 'var(--font-num)', fontSize: 18, fontWeight: 800, color: !showing && secs !== null && secs <= 5 ? 'var(--danger)' : 'var(--ink-soft)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        {secs !== null && !finished ? `${secs}초` : ''}
      </span>
      {!side && <button style={GS_barButton} onClick={() => setSheet('history')}>지난 판</button>}
      {multi && !side && <button data-chat="toggle" style={GS_barButton} onClick={() => setSheet('chat')}>채팅</button>}
      <button style={GS_barButton} onClick={quit}>나가기</button>
    </div>
  );

  const timerBar = !finished && end && (
    <div style={{ height: 4, background: 'var(--paper-dark)', flexShrink: 0 }}>
      <div style={{ height: '100%', width: `${Math.min(100, Math.max(0, ((end - now) / (showing ? SecretBid.SHOW_MS : g.phase === 'bid' ? SecretBid.BID_MS : SecretBid.REVEAL_MS)) * 100))}%`, background: showing ? 'var(--mark-light)' : 'var(--accent)', transition: 'width 250ms linear' }} />
    </div>
  );

  const prize = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 12px 8px', justifyContent: 'center' }}>
      <PrizeCard value={card} pot={pot} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {nextCard !== null && nextCard !== undefined && <PrizeCard value={nextCard} size="small" label="다음" />}
          <div style={{ fontSize: 12, color: 'var(--ink-mute)', lineHeight: 1.5 }}>
            <div>안 나온 카드</div>
            <div data-unseen style={{ fontFamily: 'var(--font-num)', fontWeight: 700, fontSize: 14, color: 'var(--ink-soft)' }}>{left.length ? left.join(' ') : '없음'}</div>
          </div>
        </div>
        <div style={{ fontSize: 13, color: 'var(--ink-soft)', wordBreak: 'keep-all', lineHeight: 1.4 }}>
          {card < 0 ? '가장 적게 건 사람이 가져가요' : '안 겹친 값 중 가장 큰 사람이 가져가요'}
        </div>
      </div>
    </div>
  );

  const rows = (
    <div data-seats style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {rep.seats.map((s, i) => {
        const gone = !here[s.uid];
        let right;
        if (showing) right = <BidTile key={'r' + lastRd.round} bid={lastRd.bids[s.uid]} why={lastRd.why[s.uid]} state={tileState(lastRd, s.uid)} delay={i * 220} />;
        else if (gone) right = <span style={{ fontSize: 13, color: 'var(--ink-mute)', width: 48, textAlign: 'center' }}>나감</span>;
        else if (commits[s.uid]) right = <span data-sealed data-anim style={{ width: 48, height: 40, borderRadius: 8, background: 'var(--seal)', color: 'var(--seal-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, animation: 'sb-pop 260ms ease-out both' }}>봉인</span>;
        else right = <span style={{ width: 48, height: 40, borderRadius: 8, border: '1.5px dashed var(--hairline)', color: 'var(--ink-mute)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>{g.phase === 'reveal' ? '안 냄' : now >= g.showUntil ? '고민 중' : ''}</span>;
        const gain = showing && lastRd.takers.includes(s.uid) ? lastRd.gain : null;
        return (
          <div key={s.uid} data-seat={s.uid} style={{
            display: 'flex', alignItems: 'center', gap: 8, minHeight: 42, padding: '2px 6px 2px 12px', borderRadius: 12, boxSizing: 'border-box',
            border: `1px solid ${s.uid === me ? 'var(--accent)' : 'var(--hairline)'}`, background: 'var(--paper)', opacity: gone ? 0.6 : 1,
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{s.name}</span>
                {s.uid === me && <span style={{ fontSize: 12, color: 'var(--ink-mute)', flexShrink: 0 }}>(나)</span>}
                {s.bot && <span style={{ fontSize: 11, color: 'var(--ink-mute)', flexShrink: 0 }}>{SecretBid.BOT_LABELS[s.bot]}</span>}
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-mute)', fontVariantNumeric: 'tabular-nums' }}>
                칩 <b style={{ color: 'var(--ink-soft)' }}>{rep.chips[s.uid]}</b> · 점수 <b style={{ color: 'var(--ink)' }}>{rep.score[s.uid]}</b>
                {gain !== null && <span data-anim style={{ marginLeft: 6, fontWeight: 800, color: gain < 0 ? 'var(--danger)' : 'var(--mark)', animation: `sb-pop 400ms ease-out ${rep.seats.length * 220}ms both`, display: 'inline-block' }}>{gain > 0 ? '+' : ''}{gain}</span>}
              </div>
            </div>
            {right}
          </div>
        );
      })}
    </div>
  );

  let bottom;
  if (showing) bottom = <div data-round-result style={{ textAlign: 'center', fontSize: 16, fontWeight: 700, color: 'var(--ink)', padding: '10px 0', wordBreak: 'keep-all' }}>{roundSentence(lastRd, names, me, lastRd.round === SecretBid.ROUNDS - 1)}</div>;
  else if (finished) bottom = <div style={{ textAlign: 'center', fontSize: 15, color: 'var(--ink-soft)', padding: '10px 0' }}>{g.phase === 'abandoned' ? '같이 할 사람이 없어서 끝났어요' : '끝났어요'}</div>;
  else if (bidOpen) bottom = <BidPanel key={GS_roundKey(g)} chips={rep.chips[me]} onCommit={commit} />;
  else if (!mine) bottom = <div style={{ textAlign: 'center', fontSize: 15, color: 'var(--ink-soft)', padding: '10px 0' }}>구경하는 중이에요</div>;
  else bottom = (
    <div data-waiting style={{ textAlign: 'center', fontSize: 15, color: 'var(--ink-soft)', padding: '10px 0', lineHeight: 1.5 }}>
      {g.phase === 'reveal' ? '모두 펼치는 중이에요' : committed ? `${sealed ? sealed.bid + '칩을 ' : ''}봉인했어요 · ${waitingOn}명 기다리는 중` : '곧 시작해요'}
    </div>
  );

  const history = <HistoryTable rep={rep} me={me} compact={!side} />;

  return (
    <div data-play style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: 'var(--paper-warm)', color: 'var(--ink)', fontFamily: 'var(--font-body)' }}>
      {topBar}
      {timerBar}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', justifyContent: 'center', gap: 16, padding: side ? '12px 16px' : 0 }}>
        <div style={{ width: side ? 420 : 'min(480px, 100%)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {prize}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 12px 8px' }}>{rows}</div>
          <div style={{ padding: '6px 12px 10px', borderTop: '1px solid var(--hairline)', background: 'var(--paper-warm)', flexShrink: 0 }}>{bottom}</div>
        </div>
        {side && (
          <div style={{ width: 400, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 }}>
            <div style={{ background: 'var(--paper)', border: '1px solid var(--hairline)', borderRadius: 16, padding: 12, overflowY: 'auto', minHeight: 0, flexShrink: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>지난 입찰</div>
              {history}
            </div>
            {multi && <RoomChat roomId={multi.roomId} userId={me} displayName={multi.displayName} messages={multi.chat} style={{ flex: 1, minHeight: 200 }} />}
          </div>
        )}
      </div>
      {sheet === 'history' && <GS_Sheet title="지난 입찰" onClose={() => setSheet(null)}>{history}</GS_Sheet>}
      {sheet === 'chat' && multi && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', flexDirection: 'column', padding: 12, boxSizing: 'border-box', background: 'color-mix(in srgb, var(--scrim) 70%, transparent)' }}>
          <RoomChat roomId={multi.roomId} userId={me} displayName={multi.displayName} messages={multi.chat} onClose={() => setSheet(null)} style={{ flex: 1, width: 'min(560px, 100%)', margin: '0 auto' }} />
        </div>
      )}
    </div>
  );
}
const GS_roundKey = g => g.startedAt + ':' + g.round;

Object.assign(window, { PlayScreen, HistoryTable, BidTile, useLocalRoom, useNow, useVerified, roundSentence, tileState });
