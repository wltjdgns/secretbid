// 방 데이터는 secretbid-rooms/<방 코드>. 상태 변화는 모두 RoomRules.reduce 를 거치는 트랜잭션으로 쓴다.
const MP_ROOT = 'secretbid-rooms';
const MP_db = path => {
  if (!FIREBASE_READY) throw FB_offline();
  return rtdb.ref(path);
};
const MP_ref = path => MP_db(MP_ROOT + '/' + path);
let MP_serverOffset = 0;
if (FIREBASE_READY) rtdb.ref('.info/serverTimeOffset').on('value', s => { MP_serverOffset = s.val() || 0; });

function MP_fail(message, code) {
  const e = new Error(message);
  e.userFacing = true;
  e.code = code;
  return e;
}

window.getServerTimeOffset = () => MP_serverOffset;
const MP_now = () => Date.now() + MP_serverOffset;

// runs one action through the room rules; resolves { ok, error }. An action that changes nothing is not written.
window.roomAct = async function (roomId, action) {
  let error = null;
  const a = { now: MP_now(), ...action };
  const res = await MP_ref(roomId).transaction(r => {
    error = null;
    if (!r) return r;
    error = RoomRules.check(r, a);
    if (error) return;
    const next = RoomRules.reduce(r, a);
    return next === r ? undefined : next;
  });
  // a room that is not there commits as null: only leaving may end that way
  if (!error && !res.snapshot.exists() && a.type !== 'leave') error = '없는 방이에요.';
  return { ok: !!res.committed && !error, error };
};

window.createRoom = async function (isPublic, userId, displayName, password, title) {
  const roomId = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
  await MP_ref(roomId).set({
    host: userId, status: 'waiting', isPublic: !!isPublic, password: password || null, title: title || null,
    players: { [userId]: { displayName, ready: false, joinedAt: MP_now() } },
  });
  MP_ref(roomId + '/players/' + userId).onDisconnect().remove();
  return { roomId };
};

window.joinRoom = async function (roomId, userId, displayName, password) {
  const { ok, error } = await window.roomAct(roomId, { type: 'join', uid: userId, name: displayName, password: password || null });
  if (!ok) throw MP_fail(error || '없는 방이에요.', /비밀번호/.test(error || '') ? 'password' : undefined);
  MP_ref(roomId + '/players/' + userId).onDisconnect().remove();
};

const MP_wait = ms => new Promise(r => setTimeout(r, ms));
async function MP_retry(fn, tries = 6) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries - 1) throw e;
      await MP_wait(Math.min(8000, 500 * 2 ** i));
    }
  }
}

// a player removed by onDisconnect leaves the host seat empty: hand it on, or drop the room when nobody is left
window.settleRoom = roomId => MP_ref(roomId).transaction(r => {
  if (!r) return r;
  const host = RoomRules.nextHost(r.players);
  if (!host) return null;
  if (r.players[r.host]) return;
  r.host = host;
  return r;
});

window.leaveRoom = async function (roomId, userId) {
  MP_ref(roomId + '/players/' + userId).onDisconnect().cancel();
  await MP_retry(() => window.roomAct(roomId, { type: 'leave', uid: userId }));
};

window.watchPresence = function (roomId, userId) {
  const ref = MP_db('.info/connected');
  const handler = snap => { if (snap.val() === true) MP_ref(roomId + '/players/' + userId).onDisconnect().remove(); };
  ref.on('value', handler);
  return () => ref.off('value', handler);
};

window.listenRoom = function (roomId, callback) {
  const ref = MP_ref(roomId);
  const handler = snap => callback(snap.exists() ? snap.val() : null);
  ref.on('value', handler);
  return () => ref.off('value', handler);
};

window.listenRooms = function (callback) {
  const ref = MP_db(MP_ROOT);
  const handler = snap => {
    const rooms = [];
    snap.forEach(child => {
      const data = child.val();
      const players = RoomRules.realPlayers(data);
      if (players.length === 0) {
        Promise.resolve().then(() => window.settleRoom(child.key)).catch(() => {});
        return;
      }
      if (data.status !== 'waiting' || data.isPublic !== true) return;
      const host = players.find(([uid]) => uid === data.host);
      rooms.push({ roomId: child.key, title: data.title || null, hostName: host ? host[1].displayName : '알 수 없음', playerCount: players.length, hasPassword: !!data.password });
    });
    callback(rooms.reverse());
  };
  ref.on('value', handler);
  return () => ref.off('value', handler);
};

window.sendChatMessage = async function (roomId, userId, displayName, text) {
  if (!text || !text.trim()) return;
  await MP_ref(roomId + '/chat').push({ userId, displayName, text: text.trim().slice(0, 120), timestamp: Date.now() });
};

window.listenChat = function (roomId, callback) {
  const ref = MP_ref(roomId + '/chat').limitToLast(60);
  const handler = snap => {
    const msgs = [];
    snap.forEach(child => { msgs.push({ id: child.key, ...child.val() }); });
    callback(msgs);
  };
  ref.on('value', handler);
  return () => ref.off('value', handler);
};
