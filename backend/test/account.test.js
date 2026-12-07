const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { io } = require('socket.io-client');
const { startServer } = require('./helpers');

let app;
before(async () => (app = await startServer()));
after(() => app.stop());

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const remove = (person, password) => app.request('DELETE', '/api/auth/account', { token: person.token, body: { password } });
const onDisk = (stored) => fs.existsSync(path.join(app.dir, stored));

test('deleting an account needs its password', async () => {
  const me = await app.signUp('keeper');
  // Not 401: the app signs people out on that.
  assert.equal((await remove(me, 'wrong-password')).status, 400);
  assert.equal((await remove(me, undefined)).status, 400);
  assert.equal((await app.request('DELETE', '/api/auth/account', { body: { password: 'sunrise1' } })).status, 401);
  assert.equal((await app.request('GET', '/api/auth/profile', { token: me.token })).status, 200);
});

test('a deleted account takes its data and files with it, and leaves others alone', async () => {
  const leaver = await app.signUp('leaver');
  const friend = await app.signUp('stays');
  const rq = await app.request('POST', '/api/friends/request', { token: leaver.token, body: { friendId: friend.id } });
  await app.request('POST', `/api/friends/accept/${rq.body.requestId}`, { token: friend.token });

  const picture = (await app.request('POST', '/api/auth/upload-profile-picture', { token: leaver.token, body: { file: PIXEL } })).body.profile_picture;
  const post = await app.request('POST', '/api/posts', {
    token: leaver.token,
    body: { title: 'My question', description: 'A question with a picture.', image: PIXEL },
  });
  const postImage = (await app.request('GET', `/api/posts/${post.body.postId}`, { token: friend.token })).body.image;
  const ownRoom = await app.openRoom(leaver, 'Leaver room');
  await app.request('POST', `/api/rooms/${ownRoom.roomId}/join`, { token: friend.token });
  // A file the leaver sends in someone else's room, and the friend's own post, which must stay.
  const friendsRoom = await app.openRoom(friend, 'Friend room');
  await app.request('POST', `/api/rooms/${friendsRoom.roomId}/join`, { token: leaver.token });
  const form = new FormData();
  form.append('file', new Blob(['notes']), 'notes.txt');
  const sent = (await app.request('POST', `/api/messages/${friendsRoom.roomId}`, { token: leaver.token, form })).body;
  await app.request('POST', `/api/messages/${friendsRoom.roomId}`, { token: friend.token, body: { content: 'friend message' } });
  for (const stored of [picture, postImage, sent.file_path]) assert.ok(onDisk(stored), stored);

  const live = io(app.base, { auth: { token: leaver.token }, transports: ['websocket'], reconnection: false });
  await new Promise((resolve) => live.on('connect', resolve));
  const closed = new Promise((resolve) => live.on('disconnect', resolve));

  assert.equal((await remove(leaver, 'sunrise1')).status, 200);
  await closed;

  assert.equal((await app.request('GET', '/api/auth/profile', { token: leaver.token })).status, 401);
  const login = await app.request('POST', '/api/auth/login', { body: { email: `${leaver.username}@example.com`, password: 'sunrise1' } });
  assert.equal(login.status, 401);
  assert.equal((await app.request('GET', `/api/posts/${post.body.postId}`, { token: friend.token })).status, 404);
  assert.equal((await app.request('GET', `/api/rooms/${ownRoom.roomId}`, { token: friend.token })).status, 404);
  assert.equal((await app.request('GET', `/api/posts/${ownRoom.postId}`, { token: friend.token })).status, 404);
  for (const stored of [picture, postImage, sent.file_path]) assert.ok(!onDisk(stored), stored);

  // The friend keeps their room and their own messages, and no longer has the leaver as a friend.
  const messages = (await app.request('GET', `/api/messages/room/${friendsRoom.roomId}`, { token: friend.token })).body.messages;
  assert.deepEqual(messages.map((m) => m.content), ['friend message']);
  assert.deepEqual((await app.request('GET', '/api/friends/list', { token: friend.token })).body, []);
  // The name is free again.
  const again = await app.request('POST', '/api/auth/register', {
    body: { username: leaver.username, email: `${leaver.username}@example.com`, password: 'sunrise1' },
  });
  assert.equal(again.status, 201);
});
