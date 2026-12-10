function App() {
  const breakpoint = useBreakpoint();
  const [screen, setScreen] = React.useState('main');
  const [user, setUser] = React.useState(null);
  const [botCount, setBotCount] = React.useState(3);
  const [soloRoom, soloAct, setSoloRoom] = useLocalRoom();
  const [doneFor, setDoneFor] = React.useState(null);
  const [roomId, setRoomId] = React.useState(null);
  const [room, setRoom] = React.useState(null);
  const [chat, setChat] = React.useState([]);
  const [lobbyNotice, setLobbyNotice] = React.useState('');
  const roomOffRef = React.useRef(null);

  React.useEffect(() => {
    if (!FIREBASE_READY) { Coins.refresh(); return; }
    return auth.onAuthStateChanged(async u => {
      Coins.refresh();
      if (u && !u.isAnonymous) {
        const name = await window.fetchUserNickname(u.uid);
        setUser({ uid: u.uid, name, guest: false });
      } else {
        setUser(isGuest && currentUser ? { uid: currentUser.uid, name: currentUser.displayName, guest: true } : null);
      }
    });
  }, []);

  const account = !currentUser ? 'none' : isGuest ? 'guest' : 'google';
  const playingSolo = screen === 'solo' && soloRoom && soloRoom.status === 'playing';
  const playingMulti = !!(roomId && room && room.status === 'playing');
  const leaveGuarded = screen === 'solo' || !!roomId;
  React.useEffect(() => { GameHub.setPlaying(!!(playingSolo || playingMulti)); }, [playingSolo, playingMulti]);
  React.useEffect(() => {
    if (!leaveGuarded) return;
    const confirmLeave = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', confirmLeave);
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, [leaveGuarded]);

  const me = user ? user.uid : 'me';
  const startSolo = async () => {
    const players = { [me]: { displayName: user && user.name ? user.name : '나', ready: true, joinedAt: 0 } };
    botSeats(botCount).forEach((b, i) => { players[b.uid] = { displayName: b.name, ready: true, joinedAt: i + 1, bot: b.bot }; });
    setSoloRoom({ host: me, status: 'waiting', players });
    await soloAct({ type: 'start', by: me, rand: [Math.random(), Math.random()] });
    setDoneFor(null);
    setScreen('solo');
  };

  const handleGuest = async name => {
    const nickname = name?.trim() || '게스트' + Math.floor(Math.random() * 9000 + 1000);
    window.resetGuestSession();
    isGuest = true;
    let uid = 'guest-' + Math.random().toString(36).slice(2, 10);
    try {
      uid = (await auth.signInAnonymously()).user.uid;
    } catch (e) {
      console.warn('익명 로그인 실패:', e.code || e.message);
    }
    currentUser = { uid, displayName: nickname };
    Coins.refresh();
    setUser({ uid, name: nickname, guest: true });
  };

  const handleLogout = async () => {
    await window.logout();
    Coins.refresh();
    setUser(null);
    setScreen('main');
  };

  const toMain = () => { setSoloRoom(null); setScreen('main'); };

  const exitRoom = notice => {
    const id = roomId;
    if (roomOffRef.current) roomOffRef.current();
    roomOffRef.current = null;
    setRoomId(null);
    setRoom(null);
    setChat([]);
    setLobbyNotice(notice);
    if (id) window.leaveRoom(id, user.uid).catch(e => console.error('leaveRoom failed:', e));
  };

  React.useEffect(() => {
    if (!roomId) return;
    const offRoom = window.listenRoom(roomId, data => {
      if (!data || !data.players) {
        if (data) Promise.resolve().then(() => window.settleRoom(roomId)).catch(() => {});
        return exitRoom('방이 없어졌어요.');
      }
      if (!data.players[user.uid]) return exitRoom(data.kicked && data.kicked[user.uid] ? '방장이 방에서 내보냈어요.' : '연결이 끊겨서 방에서 나왔어요.');
      setRoom(data);
      if (!data.players[data.host]) Promise.resolve().then(() => window.settleRoom(roomId)).catch(() => {});
    });
    const offChat = window.listenChat(roomId, setChat);
    const offPresence = window.watchPresence(roomId, user.uid);
    const off = () => { offRoom(); offChat(); offPresence(); };
    roomOffRef.current = off;
    return () => { if (roomOffRef.current === off) { off(); roomOffRef.current = null; } };
  }, [roomId]);

  const joined = id => { setLobbyNotice(''); setRoomId(id); };
  const gameKey = (where, r) => where + ':' + r.game.startedAt;

  let content;
  if (screen === 'solo' && soloRoom && soloRoom.game) {
    const key = gameKey('solo', soloRoom);
    content = soloRoom.status === 'finished' && doneFor === key
      ? <FinalScreen room={soloRoom} me={me} solo gameKey={key} account={account} onAgain={startSolo} onMain={toMain} />
      : <PlayScreen key={key} room={soloRoom} me={me} act={soloAct} solo breakpoint={breakpoint} onQuit={toMain} onDone={() => setDoneFor(key)} />;
  } else if (screen === 'setup') {
    content = <SoloSetupScreen value={botCount} onChange={setBotCount} onStart={startSolo} onBack={toMain} />;
  } else if (screen === 'records') {
    content = <RecordsScreen onMain={toMain} />;
  } else if (screen === 'lobby' && user && roomId && room) {
    const leave = () => exitRoom('');
    const act = a => window.roomAct(roomId, a);
    const multi = { roomId, chat, displayName: user.name };
    const key = room.game ? gameKey(roomId, room) : '';
    if (room.status === 'playing' || (room.status === 'finished' && room.game && doneFor !== key)) {
      content = <PlayScreen key={key} room={room} me={user.uid} act={act} multi={multi} breakpoint={breakpoint} onQuit={leave} onDone={() => setDoneFor(key)} />;
    } else if (room.status === 'finished' && room.game) {
      content = <FinalScreen room={room} me={user.uid} gameKey={key} account={account} multi={multi} onAgain={() => act({ type: 'rematch', by: user.uid })} onMain={leave} />;
    } else {
      content = <WaitingRoom roomId={roomId} room={room} user={user} chat={chat} breakpoint={breakpoint} onLeave={leave} />;
    }
  } else if (screen === 'lobby' && user && roomId) {
    content = <ScreenPage><p style={{ fontSize: 16, color: 'var(--ink-mute)', textAlign: 'center', margin: 0 }}>방에 들어가는 중이에요</p></ScreenPage>;
  } else if (screen === 'lobby' && user) {
    content = <LobbyScreen key={lobbyNotice} user={user} notice={lobbyNotice} onJoined={joined} onBack={() => { setLobbyNotice(''); toMain(); }} />;
  } else {
    content = (
      <MainScreen
        user={user}
        offline={!FIREBASE_READY}
        onSolo={() => setScreen('setup')}
        onMulti={() => setScreen('lobby')}
        onRecords={() => setScreen('records')}
        onLogin={() => window.login()}
        onLogout={handleLogout}
        onGuest={handleGuest}
        onNickname={name => setUser(u => ({ ...u, name }))}
      />
    );
  }

  return (
    <div style={{ overflowX: 'hidden', background: 'var(--paper-warm)', color: 'var(--ink)', fontFamily: 'var(--font-body)' }}>
      {content}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
