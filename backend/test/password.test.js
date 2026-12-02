const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { io } = require('socket.io-client');
const { startServer } = require('./helpers');

let app;
before(async () => (app = await startServer()));
after(() => app.stop());

const change = (token, currentPassword, newPassword) =>
  app.request('PUT', '/api/auth/password', { token, body: { currentPassword, newPassword } });
const signIn = (person, password) =>
  app.request('POST', '/api/auth/login', { body: { email: `${person.username}@example.com`, password } });
const profileStatus = async (token) => (await app.request('GET', '/api/auth/profile', { token })).status;

const connect = (token) =>
  new Promise((resolve, reject) => {
    const socket = io(app.base, { auth: { token }, transports: ['websocket'], reconnection: false });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });

test('changing the password needs the current one and a valid new one', async () => {
  const me = await app.signUp('careful');
  assert.equal((await change(undefined, 'sunrise1', 'moonrise2')).status, 401);
  // Not 401: the app signs people out on that.
  assert.equal((await change(me.token, 'wrong-one', 'moonrise2')).status, 400);
  assert.equal((await change(me.token, 'sunrise1', 'short')).status, 400);
  assert.equal((await change(me.token, 'sunrise1', 'x'.repeat(101))).status, 400);
  assert.equal((await change(me.token, 'sunrise1', 'sunrise1')).status, 400);
  assert.equal((await change(me.token, { not: 'text' }, 'moonrise2')).status, 400);

  // Nothing above changed anything.
  assert.equal(await profileStatus(me.token), 200);
  assert.equal((await signIn(me, 'sunrise1')).status, 200);
});

test('a new password has 8 characters to 72 bytes, the most bcrypt checks', async () => {
  const me = await app.signUp('lengths');
  assert.equal((await change(me.token, 'sunrise1', 'seven77')).status, 400);
  assert.equal((await change(me.token, 'sunrise1', 'a'.repeat(73))).status, 400);
  // 37 letters, but 74 bytes: anything past byte 72 would be ignored.
  assert.equal((await change(me.token, 'sunrise1', 'ă'.repeat(37))).status, 400);

  const longest = 'b'.repeat(72);
  assert.equal((await change(me.token, 'sunrise1', longest)).status, 200);
  assert.equal((await signIn(me, longest)).status, 200);
  assert.equal((await signIn(me, longest.slice(0, 71))).status, 401);
});

test('only the new password works afterwards, and only that account changes', async () => {
  const me = await app.signUp('changer');
  const other = await app.signUp('bystander');
  const { status, body } = await change(me.token, 'sunrise1', 'moonrise2');
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body), ['token']);

  assert.equal((await signIn(me, 'sunrise1')).status, 401);
  assert.equal((await signIn(me, 'moonrise2')).status, 200);
  assert.equal(await profileStatus(other.token), 200);
  assert.equal((await signIn(other, 'sunrise1')).status, 200);
});

test('other sessions end, the one that changed the password goes on', async () => {
  const me = await app.signUp('devices');
  const phone = (await signIn(me, 'sunrise1')).body.token;
  const { body } = await change(me.token, 'sunrise1', 'moonrise2');

  assert.equal(await profileStatus(phone), 401);
  assert.equal(await profileStatus(me.token), 401);
  assert.equal(await profileStatus(body.token), 200);

  const again = await change(body.token, 'moonrise2', 'daybreak3');
  assert.equal(again.status, 200);
  assert.equal(await profileStatus(body.token), 401);
  assert.equal(await profileStatus(again.body.token), 200);
});

test('live connections of older sessions close and cannot come back', async () => {
  const me = await app.signUp('live');
  const other = await app.signUp('neighbour');
  const [mine, theirs] = [await connect(me.token), await connect(other.token)];
  const closed = new Promise((resolve, reject) => {
    mine.on('disconnect', resolve);
    setTimeout(() => reject(new Error('The connection stayed open')), 3000).unref();
  });
  try {
    const { body } = await change(me.token, 'sunrise1', 'moonrise2');
    await closed;
    assert.ok(theirs.connected);
    await assert.rejects(connect(me.token));
    (await connect(body.token)).close();
  } finally {
    mine.close();
    theirs.close();
  }
});

test('a session from before token versions existed works until the password changes', async () => {
  const me = await app.signUp('early');
  const old = jwt.sign({ id: me.id, role: 'NORMAL' }, 'test-only-secret-not-used-anywhere-else', { expiresIn: '7d' });
  assert.equal(await profileStatus(old), 200);
  await change(me.token, 'sunrise1', 'moonrise2');
  assert.equal(await profileStatus(old), 401);
});
