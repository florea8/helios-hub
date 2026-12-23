// Live events: direct messages, room channels and voice calls.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { startServer } = require('./helpers');

let app;
let open = [];
before(async () => (app = await startServer()));
afterEach(() => {
  open.forEach((socket) => socket.close());
  open = [];
});
after(() => app.stop());

const connect = (person) =>
  new Promise((resolve, reject) => {
    const socket = io(app.base, { auth: { token: person.token }, transports: ['websocket'], reconnection: false });
    open.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });

const next = (socket, event) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No ${event} arrived`)), 3000);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });

const befriend = async (from, to) => {
  const { body } = await app.request('POST', '/api/friends/request', { token: from.token, body: { friendId: to.id } });
  await app.request('POST', `/api/friends/accept/${body.requestId}`, { token: to.token });
};

// Objects like these arrive as plain JSON but throw when turned into text or a number.
const trap = { toString: 1, valueOf: 1 };
const everyField = { recipientId: trap, content: 'hi', roomId: trap, targetUserId: trap };
const events = [
  'typing',
  'send_message',
  'join-room',
  'leave-room',
  'voice-join-room',
  'voice-leave-room',
  'voice-signal',
  'voice-mute-toggle',
];

for (const event of events) {
  test(`a malformed ${event} does not stop the server`, async () => {
    const socket = await connect(await app.signUp('rough'));
    socket.emit(event);
    for (const data of [null, 'text', {}, [], trap, everyField]) socket.emit(event, data);
    socket.emit(event, () => {}); // an acknowledgement callback where the data should be

    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal((await app.request('GET', '/test-db')).status, 200);
    assert.ok(socket.connected);
  });
}

test('a direct message reaches a friend, and nobody else', async () => {
  const ana = await app.signUp('ana');
  const ben = await app.signUp('ben');
  const stranger = await app.signUp('stranger');
  await befriend(ana, ben);
  const [anaSocket, benSocket, strangerSocket] = [await connect(ana), await connect(ben), await connect(stranger)];

  const refused = next(strangerSocket, 'error');
  strangerSocket.emit('send_message', { recipientId: ben.id, content: 'hello?' });
  await refused;

  const arrived = next(benSocket, 'receive_message');
  anaSocket.emit('send_message', { recipientId: ben.id, content: 'hello' });
  const message = await arrived;
  assert.equal(message.content, 'hello');
  assert.equal(message.sender_id, ana.id);

  const { body } = await app.request('GET', `/api/direct-messages/${ben.id}`, { token: ana.token });
  assert.deepEqual(body.map((row) => row.content), ['hello']);
});

test("a direct message also reaches the sender's other tabs, but not the one that sent it", async () => {
  const ana = await app.signUp('ana');
  const ben = await app.signUp('ben');
  await befriend(ana, ben);
  const [sending, otherTab] = [await connect(ana), await connect(ana)];
  await connect(ben);

  let echoed = false;
  sending.on('receive_message', () => (echoed = true));
  const arrived = next(otherTab, 'receive_message');
  sending.emit('send_message', { recipientId: ben.id, content: 'from my laptop' });
  const message = await arrived;
  assert.equal(message.content, 'from my laptop');
  assert.equal(message.sender_id, ana.id);
  assert.equal(message.receiver_id, ben.id);

  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(echoed, false);
});

// Connects and also returns the list of online people the server sends right after.
const connectWithList = (person) =>
  new Promise((resolve, reject) => {
    const socket = io(app.base, { auth: { token: person.token }, transports: ['websocket'], reconnection: false });
    open.push(socket);
    socket.once('online_users', (online) => resolve({ socket, online }));
    socket.on('connect_error', reject);
  });

test('only friends learn when someone comes online and leaves', async () => {
  const ana = await app.signUp('ana');
  const ben = await app.signUp('ben');
  const stranger = await app.signUp('stranger');
  await befriend(ana, ben);
  const [benSocket, strangerSocket] = [await connect(ben), await connect(stranger)];

  const strangerHeard = [];
  for (const event of ['user_online', 'user_offline']) {
    strangerSocket.on(event, ({ userId }) => userId === ana.id && strangerHeard.push(event));
  }

  const cameOnline = next(benSocket, 'user_online');
  const { socket: anaSocket, online } = await connectWithList(ana);
  assert.deepEqual(await cameOnline, { userId: ana.id });
  assert.deepEqual(online, [ben.id]); // the stranger is online too, but is not listed

  const left = next(benSocket, 'user_offline');
  anaSocket.close();
  assert.deepEqual(await left, { userId: ana.id });

  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(strangerHeard, []);
});

test('two people who become friends learn that the other is online', async () => {
  const ana = await app.signUp('ana');
  const ben = await app.signUp('ben');
  const [anaSocket, benSocket] = [await connect(ana), await connect(ben)];

  const { body } = await app.request('POST', '/api/friends/request', { token: ana.token, body: { friendId: ben.id } });
  const anaHears = next(anaSocket, 'user_online');
  const benHears = next(benSocket, 'user_online');
  await app.request('POST', `/api/friends/accept/${body.requestId}`, { token: ben.token });
  assert.deepEqual(await anaHears, { userId: ben.id });
  assert.deepEqual(await benHears, { userId: ana.id });
});

test('typing reaches a friend, and nobody else', async () => {
  const ana = await app.signUp('ana');
  const ben = await app.signUp('ben');
  const stranger = await app.signUp('stranger');
  await befriend(ana, ben);
  const [anaSocket, benSocket, strangerSocket] = [await connect(ana), await connect(ben), await connect(stranger)];

  let leaked = false;
  benSocket.on('typing', (data) => {
    if (data.userId === stranger.id) leaked = true;
  });
  strangerSocket.emit('typing', { recipientId: ben.id, typing: true });

  const started = next(benSocket, 'typing');
  anaSocket.emit('typing', { recipientId: ben.id, typing: true });
  assert.deepEqual(await started, { userId: ana.id, typing: true });

  const stopped = next(benSocket, 'typing');
  anaSocket.emit('typing', { recipientId: ben.id, typing: 'yes' }); // anything but true means stopped
  assert.deepEqual(await stopped, { userId: ana.id, typing: false });
  assert.equal(leaked, false);
});

test('voice signals pass only between people in the same call', async () => {
  const owner = await app.signUp('owner');
  const member = await app.signUp('member');
  const outsider = await app.signUp('outsider');
  const { roomId } = await app.openRoom(owner);
  await app.request('POST', `/api/rooms/${roomId}/join`, { token: member.token });
  const [ownerSocket, memberSocket, outsiderSocket] = [await connect(owner), await connect(member), await connect(outsider)];

  const joined = next(ownerSocket, 'voice-user-joined');
  ownerSocket.emit('voice-join-room', { roomId });
  await new Promise((resolve) => setTimeout(resolve, 100));
  memberSocket.emit('voice-join-room', { roomId });
  await joined;

  const from = [];
  ownerSocket.on('voice-signal', ({ fromUserId }) => from.push(fromUserId));
  outsiderSocket.emit('voice-join-room', { roomId });
  outsiderSocket.emit('voice-signal', { roomId, targetUserId: owner.id, signal: 'outsider' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  memberSocket.emit('voice-signal', { roomId, targetUserId: owner.id, signal: 'member' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(from, [member.id]);
});

// Whoever stops being in a call must drop off the others' screens and connections,
// even when their page never says goodbye.
const inCall = async () => {
  const owner = await app.signUp('host');
  const member = await app.signUp('caller');
  const { roomId } = await app.openRoom(owner);
  await app.request('POST', `/api/rooms/${roomId}/join`, { token: member.token });
  const [ownerSocket, memberSocket] = [await connect(owner), await connect(member)];
  const joined = next(ownerSocket, 'voice-user-joined');
  ownerSocket.emit('voice-join-room', { roomId });
  await new Promise((resolve) => setTimeout(resolve, 100));
  memberSocket.emit('voice-join-room', { roomId });
  await joined;
  return { owner, member, roomId, ownerSocket, memberSocket };
};

test('a caller whose connection drops is announced as gone', async () => {
  const { member, ownerSocket, memberSocket } = await inCall();
  const left = next(ownerSocket, 'voice-user-left');
  memberSocket.close();
  assert.equal((await left).userId, member.id);
});

test('a caller removed from the room is announced as gone and cannot signal', async () => {
  const { owner, member, roomId, ownerSocket, memberSocket } = await inCall();
  const left = next(ownerSocket, 'voice-user-left');
  await app.request('DELETE', `/api/rooms/${roomId}/members/${member.id}`, { token: owner.token });
  assert.equal((await left).userId, member.id);

  const signals = [];
  ownerSocket.on('voice-signal', (data) => signals.push(data));
  memberSocket.emit('voice-signal', { roomId, targetUserId: owner.id, signal: 'still here' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(signals, []);
});

test('a caller who leaves the room is announced as gone', async () => {
  const { member, roomId, ownerSocket } = await inCall();
  const left = next(ownerSocket, 'voice-user-left');
  await app.request('POST', `/api/rooms/${roomId}/leave`, { token: member.token });
  assert.equal((await left).userId, member.id);
});

test('someone joining a call learns who is already in it and who is muted', async () => {
  const { owner, member, roomId, ownerSocket, memberSocket } = await inCall();
  const muted = next(memberSocket, 'voice-user-muted');
  ownerSocket.emit('voice-mute-toggle', { roomId, isMuted: true });
  await muted;

  const late = await app.signUp('late');
  await app.request('POST', `/api/rooms/${roomId}/join`, { token: late.token });
  const lateSocket = await connect(late);
  const { participants } = await lateSocket.timeout(3000).emitWithAck('voice-join-room', { roomId });
  const byId = Object.fromEntries(participants.map((p) => [p.userId, p]));
  assert.deepEqual(Object.keys(byId).map(Number).sort(), [owner.id, member.id].sort());
  assert.equal(byId[owner.id].isMuted, true);
  assert.equal(byId[owner.id].username, owner.username);
  assert.equal(byId[member.id].isMuted, false);
});
