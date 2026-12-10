// the rule in one picture: a prize card, three sealed bids opened; the two 4s cancel, the 2 takes the card
function HowToPicture() {
  const tiles = [[4, 'cancel'], [4, 'cancel'], [2, 'win']];
  return (
    <svg data-howto-picture viewBox="0 0 220 96" width={220} height={96} aria-hidden="true" style={{ display: 'block', margin: '0 auto' }}>
      <rect x={6} y={10} width={56} height={76} rx={8} fill="var(--card)" stroke="var(--card-edge)" strokeWidth={2} />
      <text x={34} y={56} textAnchor="middle" fontSize={30} fontWeight={800} fontFamily="var(--font-num)" fill="var(--card-ink)">6</text>
      <text x={34} y={76} textAnchor="middle" fontSize={11} fontWeight={600} fontFamily="var(--font-body)" fill="var(--card-ink)">점</text>
      {tiles.map(([n, kind], i) => {
        const x = 82 + i * 46, win = kind === 'win';
        return (
          <g key={i}>
            <rect x={x} y={26} width={38} height={44} rx={8} fill={win ? 'var(--mark)' : 'var(--paper-dark)'} stroke={win ? 'var(--mark)' : 'var(--hairline)'} strokeWidth={1.5} />
            <text x={x + 19} y={55} textAnchor="middle" fontSize={20} fontWeight={800} fontFamily="var(--font-num)" fill={win ? 'var(--paper)' : 'var(--ink-mute)'}>{n}</text>
            {!win && <line x1={x + 6} y1={60} x2={x + 32} y2={36} stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />}
            <text x={x + 19} y={88} textAnchor="middle" fontSize={11} fontFamily="var(--font-body)" fill={win ? 'var(--ink)' : 'var(--ink-mute)'} fontWeight={win ? 700 : 400}>{win ? '가져가요' : '지워짐'}</text>
          </g>
        );
      })}
    </svg>
  );
}

function PrimaryButton({ children, variant = 'primary', disabled = false, onClick }) {
  const styles = {
    primary: { bg: 'var(--accent)', color: 'var(--paper)', border: 'var(--accent)' },
    secondary: { bg: 'var(--paper)', color: 'var(--ink)', border: 'var(--hairline)' },
    ghost: { bg: 'transparent', color: 'var(--ink-soft)', border: 'var(--hairline)' },
  };
  const s = styles[variant] || styles.primary;
  return (
    <button disabled={disabled} onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      padding: '12px 14px', fontFamily: 'var(--font-body)', fontSize: 16, fontWeight: 600,
      background: s.bg, color: s.color, border: `1px solid ${s.border}`,
      borderRadius: 12, cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.5 : 1, minHeight: 48, width: '100%', boxSizing: 'border-box',
    }}>
      {children}
    </button>
  );
}

function ScreenPage({ width = 360, children }) {
  return (
    <div style={{
      minHeight: '100dvh', display: 'flex', flexDirection: 'column', padding: 16, boxSizing: 'border-box',
      background: 'var(--paper-warm)', fontFamily: 'var(--font-body)',
    }}>
      <div style={{ margin: 'auto', width: `min(${width}px, 100%)`, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {children}
      </div>
    </div>
  );
}

const MS_input = {
  padding: 12, minHeight: 48, borderRadius: 12, border: '1px solid var(--hairline)', fontSize: 16,
  fontFamily: 'inherit', textAlign: 'center', background: 'var(--paper)', color: 'var(--ink)', boxSizing: 'border-box', width: '100%',
};
const MS_note = { fontSize: 14, color: 'var(--ink-mute)', textAlign: 'center', margin: 0 };

function useCoins() {
  const [coins, setCoins] = React.useState(Coins.balance());
  React.useEffect(() => Coins.subscribe(setCoins), []);
  return coins;
}

function CoinPill() {
  const coins = useCoins();
  return (
    <span data-coins style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0, padding: '3px 8px', borderRadius: 999,
      border: '1px solid var(--hairline)', background: 'var(--paper)', color: 'var(--ink)',
      fontFamily: 'var(--font-body)', fontWeight: 700, fontSize: 14, lineHeight: '20px', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 12, height: 12, borderRadius: '50%', background: 'var(--coin)', flexShrink: 0 }} />
      코인 {coins}
    </span>
  );
}

// Coins.lastError() belongs to the operation whose promise just resolved, so read it in the first then
const coinStatus = p => p.then(value => ({ value, ok: !Coins.lastError() }));
const CN_grants = {};
function grantCoins(key, label, run) {
  const g = CN_grants[key] || (CN_grants[key] = { lines: [], error: false, seen: {}, chain: Promise.resolve() });
  if (label && !g.seen[label]) {
    g.seen[label] = true;
    g.chain = g.chain.then(async () => {
      const { value, ok } = await run();
      if (!ok) g.error = true;
      else if (value > 0) g.lines.push([label, value]);
    });
  }
  return g.chain.then(() => ({ lines: [...g.lines], error: g.error }));
}
const earnCoins = (amount, reason) => () => coinStatus(Coins.earn(amount, reason)).then(r => ({ ok: r.ok, value: amount }));
const claimDailyCoins = () => coinStatus(Coins.claimDaily());

function MS_Title() {
  return (
    <div style={{ textAlign: 'center', marginBottom: 16 }}>
      <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 30, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--ink)', margin: 0 }}>비밀 입찰</h1>
      <p style={{ ...MS_note, marginTop: 6 }}>몰래 걸고 한꺼번에 펼쳐요</p>
    </div>
  );
}

function MS_NicknameSetup({ user, onNickname, onLogout }) {
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setError('닉네임을 적어 주세요.');
    setBusy(true);
    let saved = false;
    try {
      if (!(await window.checkNicknameAvailable(trimmed, user.uid))) return setError('누가 벌써 쓰는 닉네임이에요.');
      saved = await window.saveGameNickname(user.uid, trimmed);
      if (!saved) setError('닉네임을 저장하지 못했어요.');
    } finally {
      setBusy(false);
    }
    if (saved) onNickname(trimmed);
  };

  return (
    <ScreenPage>
      <MS_Title />
      <p style={MS_note}>같이 할 때 보일 닉네임을 정해 주세요.</p>
      <input autoFocus value={name} maxLength={12} placeholder="닉네임 (12자까지)"
        onChange={e => { setName(e.target.value); setError(''); }}
        onKeyDown={e => { if (e.key === 'Enter') submit(); }} style={MS_input} />
      {error && <p style={{ ...MS_note, color: 'var(--danger)' }}>{error}</p>}
      <PrimaryButton onClick={submit} disabled={busy}>{busy ? '확인 중' : '저장'}</PrimaryButton>
      <PrimaryButton variant="ghost" onClick={onLogout}>로그아웃</PrimaryButton>
    </ScreenPage>
  );
}

function MainScreen({ user, offline = false, onSolo, onMulti, onRecords, onLogin, onLogout, onGuest, onNickname }) {
  const [askName, setAskName] = React.useState(null);
  const [guestName, setGuestName] = React.useState('');

  if (user && !user.guest && !user.name) return <MS_NicknameSetup user={user} onNickname={onNickname} onLogout={onLogout} />;

  const startGuest = async () => {
    const next = askName;
    await onGuest(guestName);
    setAskName(null);
    if (next === 'multi') onMulti();
  };
  const multi = () => (user ? onMulti() : setAskName('multi'));

  return (
    <ScreenPage>
      <MS_Title />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, marginTop: -8 }}>
        <CoinPill />
        {!Coins.persistent() && <p style={MS_note}>로그인하면 코인이 남아요</p>}
      </div>
      <HowToPicture />
      <p data-howto style={{ ...MS_note, lineHeight: 1.5, wordBreak: 'keep-all' }}>모두 몰래 칩을 걸어요. 같은 값끼리는 지워지고, 남은 값 중 가장 큰 사람이 카드를 가져가요. 건 칩은 이겨도 져도 사라져요.</p>
      {offline && <p style={{ ...MS_note, color: 'var(--danger)' }}>서버에 연결할 수 없어서 싱글플레이만 할 수 있어요.</p>}
      <PrimaryButton onClick={onSolo}>싱글플레이</PrimaryButton>
      <PrimaryButton variant="secondary" onClick={multi} disabled={offline}>멀티플레이</PrimaryButton>
      <PrimaryButton variant="secondary" onClick={onRecords} disabled={offline}>기록</PrimaryButton>

      <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {user ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>
              {user.name}{user.guest && <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--ink-mute)', marginLeft: 6 }}>게스트</span>}
            </span>
            <div style={{ flexShrink: 0 }}>
              <PrimaryButton variant="ghost" onClick={onLogout}>{user.guest ? '나가기' : '로그아웃'}</PrimaryButton>
            </div>
          </div>
        ) : askName ? (
          <>
            {askName === 'multi' && <p style={MS_note}>같이 하려면 닉네임이 필요해요.</p>}
            <input autoFocus value={guestName} maxLength={12} placeholder="게스트 닉네임 (비우면 자동)"
              onChange={e => setGuestName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') startGuest(); }} style={MS_input} />
            <PrimaryButton variant="secondary" onClick={startGuest}>이 닉네임으로 시작</PrimaryButton>
            <PrimaryButton variant="ghost" onClick={onLogin}>로그인(구글)</PrimaryButton>
          </>
        ) : (
          <>
            <p style={MS_note}>로그인하면 기록이 남아요.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <PrimaryButton variant="ghost" onClick={onLogin} disabled={offline}>로그인(구글)</PrimaryButton>
              <PrimaryButton variant="ghost" onClick={() => setAskName('guest')} disabled={offline}>게스트로 시작</PrimaryButton>
            </div>
          </>
        )}
      </div>
      <AdSlot place="main" style={{ marginTop: 16 }} />
    </ScreenPage>
  );
}

const MS_label = { fontSize: 13, fontWeight: 600, color: 'var(--ink-soft)', marginBottom: 6, display: 'block' };

// computer opponents: names and how each one bids
const BOT_NAMES = ['곰곰', '살금', '척척', '느긋', '반짝'];
const BOT_ORDER = ['reader', 'value', 'cautious', 'value', 'reader'];
const BOT_NOTES = { cautious: '조금씩 걸어요', value: '카드 값만큼 걸어요', reader: '남의 칩을 읽어요' };
const botSeats = n => BOT_ORDER.slice(0, n).map((kind, i) => ({ uid: 'bot' + (i + 1), name: BOT_NAMES[i], bot: kind }));

function SoloSetupScreen({ value, onChange, onStart, onBack }) {
  return (
    <ScreenPage>
      <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 700, color: 'var(--ink)', textAlign: 'center', margin: '0 0 4px' }}>싱글플레이</h1>
      <p data-howto style={{ ...MS_note, lineHeight: 1.5, wordBreak: 'keep-all' }}>칩 {SecretBid.START_CHIPS}개로 {SecretBid.ROUNDS}판을 해요. 점수가 가장 높으면 이기고, 같으면 칩이 많이 남은 사람이 이겨요.</p>
      <div>
        <span style={MS_label}>상대 수</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
          {[2, 3, 4, 5].map(n => (
            <button key={n} data-choice={'bots:' + n} onClick={() => onChange(n)} style={{
              minHeight: 44, borderRadius: 12, fontFamily: 'var(--font-body)', fontWeight: 600, fontSize: 15, cursor: 'pointer',
              border: `1px solid ${value === n ? 'var(--ink)' : 'var(--hairline)'}`, background: value === n ? 'var(--ink)' : 'var(--paper)', color: value === n ? 'var(--paper)' : 'var(--ink)',
            }}>{n}명</button>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {botSeats(value).map(b => (
          <div key={b.uid} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 12, border: '1px solid var(--hairline)', background: 'var(--paper)' }}>
            <span style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink)' }}>{b.name}</span>
            <span style={{ fontSize: 13, color: 'var(--ink-mute)', flex: 1 }}>{BOT_NOTES[b.bot]}</span>
            <span style={{ fontSize: 12, fontWeight: 600, borderRadius: 6, padding: '3px 8px', background: 'var(--paper-dark)', color: 'var(--ink-soft)' }}>{SecretBid.BOT_LABELS[b.bot]}</span>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 8 }}><PrimaryButton onClick={onStart}>시작</PrimaryButton></div>
      <PrimaryButton variant="ghost" onClick={onBack}>뒤로</PrimaryButton>
    </ScreenPage>
  );
}

Object.assign(window, { PrimaryButton, ScreenPage, MainScreen, CoinPill, useCoins, coinStatus, grantCoins, earnCoins, claimDailyCoins, HowToPicture, SoloSetupScreen, botSeats });
