const RS_CARD = { background: 'var(--paper)', border: '1px solid var(--hairline)', borderRadius: 16 };
const RS_LINE = { fontSize: 14, color: 'var(--ink-mute)', fontVariantNumeric: 'tabular-nums' };

function RS_Earned({ earned }) {
  if (!earned) return <div style={RS_LINE}>코인 받는 중</div>;
  return (
    <div data-earned style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      {earned.lines.map(([label, n]) => <div key={label} style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink-soft)' }}>{label} +{n}</div>)}
      {earned.error && <div style={{ ...RS_LINE, color: 'var(--danger)' }}>코인을 저장하지 못했어요.</div>}
      <CoinPill />
    </div>
  );
}

function RS_Message({ children }) {
  return <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--ink-mute)', fontSize: 15 }}>{children}</div>;
}

const RS_saved = {};
// coins and the record for one finished game, once per game even if the screen mounts again
function useGameReward(gameKey, outcome) {
  const [earned, setEarned] = React.useState(null);
  const [saved, setSaved] = React.useState(undefined);
  React.useEffect(() => {
    if (!outcome) return;
    let alive = true;
    grantCoins(gameKey, '게임 끝', earnCoins(CoinRules.reward('secretbid', { won: outcome.won }), 'secretbid-game'));
    grantCoins(gameKey, '오늘의 첫 판', claimDailyCoins).then(e => alive && setEarned(e));
    if (!currentUser) setSaved(null);
    else {
      RS_saved[gameKey] = RS_saved[gameKey] || window.saveSecretbidRecord(outcome);
      RS_saved[gameKey].then(ok => alive && setSaved(ok));
    }
    return () => { alive = false; };
  }, [gameKey, !!outcome]);
  return { earned, saved };
}

function Standings({ list, me }) {
  return (
    <div data-standings style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {list.map(p => (
        <div key={p.uid} style={{
          display: 'flex', alignItems: 'center', gap: 10, minHeight: 52, padding: '6px 14px', boxSizing: 'border-box', borderRadius: 12,
          border: `1px solid ${p.uid === me ? 'var(--accent)' : 'var(--hairline)'}`, background: 'var(--paper)', opacity: p.gone ? 0.6 : 1,
        }}>
          <span style={{ width: 28, flexShrink: 0, fontFamily: 'var(--font-num)', fontWeight: 800, fontSize: 18, color: p.rank === 1 && !p.gone ? 'var(--accent)' : 'var(--ink-soft)' }}>{p.gone ? '-' : p.rank}</span>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: p.uid === me ? 700 : 500, fontSize: 15, color: 'var(--ink)' }}>
            {p.name}{p.uid === me ? ' (나)' : ''}{p.gone ? ' · 나감' : ''}
          </span>
          <span style={{ flexShrink: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ fontWeight: 800, fontSize: 17, color: 'var(--ink)' }}>{p.score}점</span>
            <span style={{ fontSize: 12, color: 'var(--ink-mute)', marginLeft: 6 }}>칩 {p.chips}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

// the last screen of a game, solo or in a room
function FinalScreen({ room, me, solo = false, gameKey, account, multi = null, onAgain, onMain }) {
  const verified = useVerified(room.game);
  const rep = SecretBid.replay(room.game, verified, room.status);
  const list = SecretBid.standings(rep, RoomRules.present(room));
  const mine = list.find(p => p.uid === me);
  const ready = !rep.pending && !!mine;
  const outcome = React.useMemo(() => (ready ? {
    at: room.game.finishedAt || Date.now(), mode: solo ? 'solo' : 'multi', players: rep.seats.length, rank: mine.rank, score: mine.score, chips: mine.chips, won: mine.rank === 1,
  } : null), [ready]);
  const { earned, saved } = useGameReward(gameKey, outcome);
  const isHost = solo || room.host === me;
  const [busy, setBusy] = React.useState(false);
  const again = async () => {
    setBusy(true);
    try { await onAgain(); } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', padding: 16, boxSizing: 'border-box', background: 'var(--paper-warm)', fontFamily: 'var(--font-body)' }}>
      <div style={{ margin: 'auto', width: 'min(900px, 100%)', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'center', gap: 16 }}>
        <div style={{ width: 'min(440px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ textAlign: 'center' }}>
            <h1 data-final-title style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 700, color: 'var(--ink)', margin: 0 }}>
              {!mine ? '끝났어요' : mine.rank === 1 ? (list.filter(p => p.rank === 1).length > 1 ? '공동 1등이에요' : '1등이에요') : `${mine.rank}등이에요`}
            </h1>
            <p style={{ ...RS_LINE, margin: '6px 0 0' }}>{room.game.phase === 'abandoned' ? '다른 사람이 모두 나가서 일찍 끝났어요' : `${SecretBid.ROUNDS}판 · ${rep.seats.length}명`}</p>
          </div>
          <Standings list={list} me={me} />
          <div style={{ ...RS_CARD, padding: '12px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <RS_Earned earned={earned} />
            {account === 'none' && <div style={RS_LINE}>로그인하면 기록이 남아요.</div>}
            {saved === false && <div style={{ ...RS_LINE, color: 'var(--danger)' }}>기록을 저장하지 못했어요.</div>}
            {account === 'guest' && <div style={RS_LINE}>게스트 기록은 이번 접속 동안만 남아요.</div>}
          </div>
          {isHost
            ? <PrimaryButton onClick={again} disabled={busy}>한 판 더</PrimaryButton>
            : <p style={{ ...RS_LINE, textAlign: 'center', margin: '4px 0' }}>방장이 한 판 더 누르기를 기다려요</p>}
          <PrimaryButton variant="secondary" onClick={onMain}>{solo ? '처음으로' : '나가기'}</PrimaryButton>
          <AdSlot place="result" style={{ marginTop: 16 }} />
        </div>
        <div style={{ width: 'min(420px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ ...RS_CARD, padding: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink)', marginBottom: 6 }}>판별 입찰</div>
            <HistoryTable rep={rep} me={me} compact />
          </div>
          {multi && <RoomChat roomId={multi.roomId} userId={me} displayName={multi.displayName} messages={multi.chat} style={{ height: 320 }} />}
        </div>
      </div>
    </div>
  );
}

const RS_date = at => { const d = new Date(at); return `${d.getMonth() + 1}.${d.getDate()}`; };

function RecordsScreen({ onMain }) {
  const [rec, setRec] = React.useState(undefined);
  React.useEffect(() => { window.fetchSecretbidRecords().then(setRec); }, []);
  const games = (rec && rec.games) || 0;
  const recent = (rec && Array.isArray(rec.recent) && rec.recent) || [];
  let body;
  if (rec === undefined) body = <RS_Message>불러오는 중</RS_Message>;
  else if (rec === null) body = <RS_Message>불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.</RS_Message>;
  else if (!games) body = <RS_Message>{currentUser ? '아직 기록이 없어요. 한 판 해 볼까요?' : '로그인하면 기록이 남아요.'}</RS_Message>;
  else body = (
    <div data-recent>
      {recent.map((g, i) => (
        <div key={g.at + ':' + i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid var(--hairline)', fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ width: 40, fontSize: 13, color: 'var(--ink-mute)' }}>{RS_date(g.at)}</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: 'var(--ink-soft)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.mode === 'solo' ? '싱글' : '멀티'} · {g.players}명</span>
          <span style={{ fontWeight: 700, fontSize: 15, color: g.won ? 'var(--accent)' : 'var(--ink)' }}>{g.rank}등</span>
          <span style={{ width: 52, textAlign: 'right', fontWeight: 700, fontSize: 15, color: 'var(--ink)' }}>{g.score}점</span>
        </div>
      ))}
    </div>
  );

  return (
    <ScreenPage width={520}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, color: 'var(--ink)', margin: 0 }}>내 기록</h1>
          <p style={{ fontSize: 14, color: 'var(--ink-mute)', margin: '6px 0 0' }}>최근 {GameRecords.RECENT_CAP}판까지 보여요</p>
        </div>
        <div style={{ flexShrink: 0 }}><PrimaryButton variant="secondary" onClick={onMain}>처음으로</PrimaryButton></div>
      </div>
      {games > 0 && (
        <div data-totals style={{ ...RS_CARD, padding: '14px 16px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', textAlign: 'center' }}>
          {[['판수', games + '판'], ['1등', (rec.wins || 0) + '번'], ['최고 점수', Number.isFinite(rec.bestScore) ? rec.bestScore + '점' : '-']].map(([label, value]) => (
            <div key={label}>
              <div style={{ fontSize: 13, color: 'var(--ink-mute)' }}>{label}</div>
              <div style={{ fontFamily: 'var(--font-num)', fontSize: 22, fontWeight: 800, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
            </div>
          ))}
        </div>
      )}
      <div style={{ ...RS_CARD, overflow: 'hidden' }}>{body}</div>
    </ScreenPage>
  );
}

Object.assign(window, { FinalScreen, RecordsScreen, Standings });
