// 방 규칙: 방 상태와 동작을 받아 새 방 상태를 돌려준다 (네트워크 없이 시험할 수 있게 순수 함수로).
// 데이터베이스에 그대로 저장되는 모양이라 빈 객체나 배열이 사라져도 되게 읽는다.
(function (root) {
  const SB = typeof module !== 'undefined' && module.exports ? require('./secretbid.js') : root.SecretBid;
  const copy = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const realPlayers = room => Object.entries((room && room.players) || {}).filter(([, p]) => p && p.displayName);
  const byJoin = (a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || (a[0] < b[0] ? -1 : 1);

  function nextHost(players) {
    const list = Object.entries(players || {}).filter(([, p]) => p && p.displayName).sort(byJoin);
    return list.length ? list[0][0] : null;
  }
  const present = room => {
    const out = {};
    for (const [uid] of realPlayers(room)) out[uid] = true;
    return out;
  };
  const roundMap = (game, field, r) => ((game && game[field]) || {})[SB.roundKey(r)] || {};

  // why an action cannot happen, or null
  function check(room, a) {
    if (!room || !room.players && a.type !== 'tick') return '없는 방이에요.';
    const players = room.players || {};
    const isHost = room.host === a.by;
    const game = room.game;
    switch (a.type) {
      case 'join':
        if (room.status !== 'waiting') return '벌써 시작한 방이에요.';
        if (room.countdown) return '곧 시작하는 방이에요.';
        if (room.password && room.password !== a.password) return a.password ? '비밀번호가 달라요.' : '비밀번호가 필요해요.';
        if (!players[a.uid] && realPlayers(room).length >= SB.MAX_PLAYERS) return '방이 꽉 찼어요.';
        return null;
      case 'leave': return players[a.uid] ? null : '이미 나갔어요.';
      case 'kick': return isHost && a.uid !== a.by && players[a.uid] && room.status !== 'playing' ? null : '내보낼 수 없어요.';
      case 'ready': return players[a.uid] && room.status === 'waiting' ? null : '지금은 바꿀 수 없어요.';
      case 'countdown': return isHost && room.status === 'waiting' ? null : '방장만 시작할 수 있어요.';
      case 'start': {
        if (!isHost || room.status !== 'waiting') return '방장만 시작할 수 있어요.';
        const list = realPlayers(room);
        if (list.length < SB.MIN_PLAYERS) return '두 명부터 할 수 있어요.';
        if (!list.every(([uid, p]) => uid === room.host || p.ready || p.bot)) return '모두 준비하기를 기다려요.';
        return null;
      }
      case 'commit':
        if (room.status !== 'playing' || !game || game.phase !== 'bid' || game.round !== a.round) return '입찰 시간이 지났어요.';
        if (!players[a.uid] || !(game.seats || []).some(s => s.uid === a.uid)) return '이 판에 없는 사람이에요.';
        if (roundMap(game, 'commits', a.round)[a.uid]) return '벌써 냈어요.';
        if (typeof a.hash !== 'string' || !/^[0-9a-f]{64}$/.test(a.hash)) return '봉인이 이상해요.';
        return null;
      case 'reveal':
        if (room.status !== 'playing' || !game || game.phase !== 'reveal' || game.round !== a.round) return '공개 시간이 지났어요.';
        if (!roundMap(game, 'commits', a.round)[a.uid]) return '낸 입찰이 없어요.';
        if (roundMap(game, 'reveals', a.round)[a.uid]) return '벌써 공개했어요.';
        return null;
      case 'tick': return room.status === 'playing' && game ? null : '진행 중이 아니에요.';
      case 'rematch': return isHost && room.status === 'finished' ? null : '방장만 다시 시작할 수 있어요.';
      default: return '모르는 동작이에요.';
    }
  }

  // the host's (or anyone's, once overdue) clock step: closes the bid phase, closes the reveal phase, moves on or ends
  function tick(room, now, rand) {
    const g = room.game;
    const here = present(room);
    const seats = (g.seats || []).filter(s => here[s.uid]);
    if (seats.length < SB.MIN_PLAYERS) return { ...room, status: 'finished', game: { ...g, phase: 'abandoned', finishedAt: now } };
    const commits = roundMap(g, 'commits', g.round), reveals = roundMap(g, 'reveals', g.round);
    if (g.phase === 'bid') {
      if (now < (g.showUntil || 0)) return null;
      if (!seats.every(s => commits[s.uid]) && now < g.deadlineAt) return null;
      return { ...room, game: { ...g, phase: 'reveal', revealBy: now + SB.REVEAL_MS } };
    }
    if (g.phase !== 'reveal') return null;
    if (seats.some(s => commits[s.uid] && !reveals[s.uid]) && now < g.revealBy) return null;
    if (g.round >= SB.ROUNDS - 1) return { ...room, status: 'finished', game: { ...g, phase: 'done', finishedAt: now } };
    const deck = [...g.deck];
    const want = Math.min(SB.ROUNDS, g.round + 3);
    while (deck.length < want) deck.push(SB.draw(deck, rand));
    const showUntil = now + SB.SHOW_MS;
    return { ...room, game: { ...g, deck, round: g.round + 1, phase: 'bid', showUntil, deadlineAt: showUntil + SB.BID_MS, revealBy: null } };
  }

  function apply(room, a) {
    const r = copy(room);
    const set = (field, key, value) => {
      r.game[field] = r.game[field] || {};
      const k = SB.roundKey(a.round);
      r.game[field][k] = r.game[field][k] || {};
      r.game[field][k][key] = value;
    };
    switch (a.type) {
      case 'join':
        r.players = r.players || {};
        r.players[a.uid] = { displayName: a.name, ready: false, joinedAt: a.now };
        if (r.kicked) delete r.kicked[a.uid];
        return r;
      case 'leave':
      case 'kick':
        delete r.players[a.uid];
        if (a.type === 'kick') r.kicked = { ...(r.kicked || {}), [a.uid]: true };
        if (!realPlayers(r).length) return null;
        if (!r.players[r.host]) r.host = nextHost(r.players);
        return r;
      case 'ready':
        r.players[a.uid].ready = !!a.ready;
        return r;
      case 'countdown':
        r.countdown = a.n > 0 ? a.n : null;
        return r;
      case 'start': {
        const seats = realPlayers(r).sort(byJoin).map(([uid, p]) => (p.bot ? { uid, name: p.displayName, bot: p.bot } : { uid, name: p.displayName }));
        const deck = [SB.draw([], a.rand[0])];
        deck.push(SB.draw(deck, a.rand[1]));
        r.status = 'playing';
        r.countdown = null;
        r.game = { seats, deck, round: 0, phase: 'bid', startedAt: a.now, showUntil: a.now, deadlineAt: a.now + SB.BID_MS, revealBy: null };
        return r;
      }
      case 'commit':
        set('commits', a.uid, a.hash);
        return r;
      case 'reveal':
        set('reveals', a.uid, { bid: a.bid, salt: a.salt });
        return r;
      case 'tick':
        return tick(r, a.now, a.rand || 0) || room;
      case 'rematch':
        r.status = 'waiting';
        r.game = null;
        r.countdown = null;
        for (const [, p] of realPlayers(r)) p.ready = !!p.bot;
        return r;
      default:
        return room;
    }
  }

  // state in, action in, state out; an action that is not allowed leaves the room as it was (same object)
  function reduce(room, action) {
    if (check(room, action)) return room;
    return apply(room, action);
  }

  // whether a tick would change anything now (so clients only write when needed)
  const due = (room, now) => !check(room, { type: 'tick' }) && tick(copy(room), now, 0) !== null;

  // the moment the current step ends on its own, for the visible timers
  function phaseEnd(room) {
    const g = room && room.game;
    if (!g || room.status !== 'playing') return null;
    return g.phase === 'bid' ? g.deadlineAt : g.phase === 'reveal' ? g.revealBy : null;
  }
  const remainingSeconds = (at, offset, localNow) => (at == null ? null : Math.max(0, Math.ceil((at - (localNow + offset)) / 1000)));

  const api = { reduce, check, due, phaseEnd, remainingSeconds, nextHost, present, realPlayers, roundMap };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RoomRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
