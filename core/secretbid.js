// 비밀 입찰: 카드 묶음, 한 판 정리, 지난 판 다시 계산, 봉인(해시), 컴퓨터 상대
(function (root) {
  // 여덟 판: 양수 카드 일곱 장과 벌점 카드 한 장 (tests/tools/simulate.cjs 로 맞춘 값)
  const CARDS = [1, 2, 3, 4, 5, 6, 8, -4];
  const ROUNDS = CARDS.length;
  const START_CHIPS = 30;
  const MIN_PLAYERS = 2, MAX_PLAYERS = 6;
  const BID_MS = 25000, REVEAL_MS = 10000, SHOW_MS = 5500;

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // cards not shown yet: the full set minus what is already on the table
  function unseen(shown) {
    const left = [...CARDS];
    for (const c of shown || []) {
      const i = left.indexOf(c);
      if (i >= 0) left.splice(i, 1);
    }
    return left;
  }
  const draw = (shown, rand) => {
    const left = unseen(shown);
    return left.length ? left[Math.min(left.length - 1, Math.floor(rand * left.length))] : null;
  };

  // bids: { uid: n }. Positive card: the highest bid nobody else matched takes card + pot; if every bid is matched the
  // card joins the pot. Negative card: the lowest bid takes it, everyone tied at the lowest takes it. Everyone pays.
  // forfeit: seats that sealed a bid but did not show a valid one; they are not in bids, never win, and always take a penalty card.
  function resolveRound(card, pot, bids, forfeit = []) {
    const uids = Object.keys(bids);
    const count = {};
    for (const u of uids) count[bids[u]] = (count[bids[u]] || 0) + 1;
    if (card < 0) {
      const low = Math.min(...uids.map(u => bids[u]));
      return { takers: [...uids.filter(u => bids[u] === low), ...forfeit], winner: null, gain: card, pot, cancelled: [] };
    }
    const cancelled = uids.filter(u => count[bids[u]] > 1);
    const single = uids.filter(u => count[bids[u]] === 1);
    if (!single.length) return { takers: [], winner: null, gain: 0, pot: pot + card, cancelled };
    const winner = single.reduce((a, b) => (bids[b] > bids[a] ? b : a));
    return { takers: [winner], winner, gain: card + pot, pot: 0, cancelled };
  }

  const roundKey = r => 'r' + r;
  const commitText = (round, uid, bid, salt) => `${round}|${uid}|${bid}|${salt}`;

  // the one hashing function: Web Crypto in the browser, node crypto in tests
  async function sha256(text) {
    if (typeof module !== 'undefined' && module.exports && typeof window === 'undefined') {
      return require('crypto').createHash('sha256').update(text, 'utf8').digest('hex');
    }
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  function makeSalt() {
    const a = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(a);
    else require('crypto').randomFillSync(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }
  const sealBid = async (round, uid, bid, salt) => sha256(commitText(round, uid, bid, salt));

  const verifyKey = (round, uid, hash, rv) => `${round}|${uid}|${hash}|${rv && rv.bid}|${rv && rv.salt}`;
  // every reveal checked against its commit: { verifyKey: true|false }
  async function verifyAll(game, known = {}) {
    const out = {};
    const g = game || {};
    for (let r = 0; r < ROUNDS; r++) {
      const commits = (g.commits || {})[roundKey(r)] || {}, reveals = (g.reveals || {})[roundKey(r)] || {};
      for (const uid of Object.keys(reveals)) {
        const rv = reveals[uid], hash = commits[uid];
        if (!hash) continue;
        const k = verifyKey(r, uid, hash, rv);
        out[k] = k in known ? known[k] : (await sealBid(r, uid, rv.bid, rv.salt)) === hash;
      }
    }
    return out;
  }

  // how many rounds are settled: every round before the current one, and the current one once the game is over
  const settledRounds = (game, status) => (!game ? 0 : status === 'finished' ? Math.min(ROUNDS, (game.round || 0) + (game.phase === 'done' ? 1 : 0)) : game.round || 0);

  // replays the settled rounds. verified: verifyAll's map; a reveal not in it yet makes the result pending.
  // A seat that never committed ('none') bids 0. A seat that committed but never showed it ('hidden'), or showed
  // something that does not match or is out of range ('bad'), forfeits: it pays every chip it has, cannot take the
  // card, and takes a penalty card on top of the lowest honest bid. So holding back a reveal is never better than any bid.
  function replay(game, verified, status) {
    const seats = (game && game.seats) || [];
    const chips = {}, score = {};
    for (const s of seats) { chips[s.uid] = START_CHIPS; score[s.uid] = 0; }
    let pot = 0, pending = false;
    const rounds = [];
    const n = settledRounds(game, status);
    for (let r = 0; r < n; r++) {
      const card = game.deck[r];
      const commits = (game.commits || {})[roundKey(r)] || {}, reveals = (game.reveals || {})[roundKey(r)] || {};
      const bids = {}, why = {}, forfeit = [];
      for (const s of seats) {
        const hash = commits[s.uid], rv = reveals[s.uid];
        let bid = 0, w = 'ok';
        if (!hash) w = 'none';
        else if (!rv) w = 'hidden';
        else {
          const ok = verified ? verified[verifyKey(r, s.uid, hash, rv)] : undefined;
          if (ok === undefined) pending = true;
          if (ok === true && Number.isInteger(rv.bid) && rv.bid >= 0 && rv.bid <= chips[s.uid]) bid = rv.bid;
          else w = ok === undefined ? 'wait' : 'bad';
        }
        if (w === 'hidden' || w === 'bad') { forfeit.push(s.uid); bid = chips[s.uid]; }
        bids[s.uid] = bid;
        why[s.uid] = w;
      }
      const potBefore = pot;
      const honest = Object.fromEntries(Object.entries(bids).filter(([u]) => !forfeit.includes(u)));
      const res = resolveRound(card, pot, honest, forfeit);
      pot = res.pot;
      for (const s of seats) chips[s.uid] -= bids[s.uid];
      for (const u of res.takers) score[u] += res.gain;
      rounds.push({ ...res, round: r, card, pot: potBefore, bids, why, forfeit });
    }
    return { seats, chips, score, pot, rounds, pending };
  }

  // rank by points, then chips left; equal on both shares the place
  function standings(rep, present) {
    const list = rep.seats.map(s => ({ uid: s.uid, name: s.name, bot: s.bot || null, score: rep.score[s.uid], chips: rep.chips[s.uid], gone: present ? !present[s.uid] : false }));
    list.sort((a, b) => (a.gone - b.gone) || (b.score - a.score) || (b.chips - a.chips));
    list.forEach((p, i) => {
      const prev = list[i - 1];
      p.rank = prev && !p.gone && !prev.gone && prev.score === p.score && prev.chips === p.chips ? prev.rank : i + 1;
    });
    return list;
  }

  // ---- computer opponents ------------------------------------------------
  // view: what any player can see before bidding: { seats, chips, score, pot, rounds, card, next, round, shown }
  const BOT_KINDS = ['cautious', 'value', 'reader'];
  const BOT_LABELS = { cautious: '조심', value: '계산', reader: '눈치' };

  // positive points still to be played, this round's card and pot included
  function pointsAhead(view) {
    const rest = unseen(view.shown).filter(c => c > 0).reduce((s, c) => s + c, 0);
    const shownLeft = view.shown.slice(view.round).filter(c => c > 0).reduce((s, c) => s + c, 0);
    return rest + shownLeft + view.pot;
  }
  const lastRound = view => view.round >= ROUNDS - 1;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

  function fairShare(view, uid) {
    const v = view.card + view.pot, ahead = Math.max(1, pointsAhead(view));
    return view.chips[uid] * v / ahead;
  }

  const BOTS = {
    // small, steady bids; keeps a reserve until the end
    cautious(view, uid, rand) {
      const chips = view.chips[uid];
      if (lastRound(view)) return view.card > 0 ? chips : 0;
      if (view.card < 0) return rand() < 0.5 ? Math.min(chips, 1 + Math.floor(rand() * 2)) : 0;
      return clamp(fairShare(view, uid) * (0.5 + 0.6 * rand()), 0, Math.floor(chips / 3));
    },
    // bids about what the card is worth, with noise and the odd bluff
    value(view, uid, rand) {
      const chips = view.chips[uid];
      if (lastRound(view)) return view.card > 0 ? chips : 0;
      if (view.card < 0) return clamp(chips * 0.1 * rand(), 0, chips);
      const share = fairShare(view, uid), x = rand();
      if (x < 0.1) return 0;
      if (x < 0.2) return clamp(share * 2, 0, chips);
      return clamp(share * (0.7 + 0.7 * rand()), 0, chips);
    },
    // guesses each rival's bid from their chips and how they bid so far, then tries to top it by one
    reader(view, uid, rand) {
      const chips = view.chips[uid];
      const rivals = view.seats.map(s => s.uid).filter(u => u !== uid);
      const guess = rivals.map(u => readBid(view, u));
      if (view.card < 0) {
        const low = Math.min(...guess);
        return low + 1 <= Math.min(chips, 3) ? low + 1 : 0;
      }
      if (lastRound(view)) {
        const top = Math.max(...rivals.map(u => view.chips[u]));
        return chips > top || chips === 0 ? chips : rand() < 0.5 ? chips : 0;
      }
      const top = Math.max(...guess);
      const worth = fairShare(view, uid) * 1.8 + 1;
      let bid = top + 1 + (rand() < 0.3 ? 1 : 0);
      if (bid > worth || bid > chips) bid = rand() < 0.6 ? 0 : clamp(rand() * 2, 0, chips);
      while (bid > 0 && guess.includes(bid) && bid < chips) bid++;
      return clamp(bid, 0, chips);
    },
  };

  // a rival's likely bid: their usual bid-to-fair-share ratio times their fair share now
  function readBid(view, u) {
    let num = 0, den = 0;
    for (const rd of view.rounds) {
      if (rd.card < 0) continue;
      num += rd.bids[u];
      den += Math.max(1, rd.fair ? rd.fair[u] : 1);
    }
    const ratio = den > 0 ? num / den : 1;
    return clamp(ratio * fairShare(view, u), 0, view.chips[u]);
  }

  // the view a bot (or the screen) sees at the current round; rounds carry each seat's fair share for readBid
  function publicView(game, rep) {
    const round = game.round || 0;
    const shown = game.deck || [];
    const rounds = rep.rounds.map(rd => rd);
    // fair share each seat had going into each settled round, recomputed from the replay
    const chips = {};
    for (const s of rep.seats) chips[s.uid] = START_CHIPS;
    let pot = 0;
    for (const rd of rounds) {
      const v = { seats: rep.seats, chips, pot: rd.pot, card: rd.card, round: rd.round, shown: shown.slice(0, rd.round + 2) };
      rd.fair = {};
      for (const s of rep.seats) rd.fair[s.uid] = fairShare(v, s.uid);
      for (const s of rep.seats) chips[s.uid] -= rd.bids[s.uid];
      pot = rd.pot;
    }
    return { seats: rep.seats, chips: rep.chips, score: rep.score, pot: rep.pot, rounds, card: shown[round], next: shown[round + 1], round, shown };
  }

  const botBid = (kind, view, uid, rand) => clamp((BOTS[kind] || BOTS.value)(view, uid, rand), 0, view.chips[uid]);

  const api = {
    CARDS, ROUNDS, START_CHIPS, MIN_PLAYERS, MAX_PLAYERS, BID_MS, REVEAL_MS, SHOW_MS, BOT_KINDS, BOT_LABELS,
    rng, unseen, draw, resolveRound, roundKey, commitText, sha256, makeSalt, sealBid, verifyKey, verifyAll,
    settledRounds, replay, standings, publicView, botBid, BOTS,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SecretBid = api;
})(typeof window !== 'undefined' ? window : globalThis);
