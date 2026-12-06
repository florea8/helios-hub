// Every kind of notification is saved for its recipient and shows up at once on their open pages.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { startServer } = require('./helpers');

let app;
let sockets = [];
before(async () => (app = await startServer()));
after(async () => {
  sockets.forEach((socket) => socket.close());
  await app.stop();
});

// Signs someone up and connects them, collecting the notifications that arrive live.
const person = async (name) => {
  const account = await app.signUp(name);
  const socket = io(app.base, { auth: { token: account.token }, transports: ['websocket'], reconnection: false });
  sockets.push(socket);
  await new Promise((resolve) => socket.on('connect', resolve));
  account.live = [];
  socket.on('new_notification', (notification) => account.live.push(notification));
  return account;
};

// Waits for the action's notification, then checks it matches what was saved.
const expectNotification = async (recipient, action, { type, message, link }) => {
  const before = recipient.live.length;
  await action();
  for (let i = 0; i < 30 && recipient.live.length === before; i++) await new Promise((r) => setTimeout(r, 50));
  const live = recipient.live.at(-1);
  assert.ok(live, `no ${type} notification arrived`);
  assert.equal(live.type, type);
  assert.match(live.message, message);
  assert.equal(live.link, link);

  const saved = (await app.request('GET', '/api/notifications', { token: recipient.token })).body.find((n) => n.id === live.id);
  assert.ok(saved, `the ${type} notification was not saved`);
  assert.deepEqual([saved.type, saved.title, saved.message, saved.link], [live.type, live.title, live.message, live.link]);
};

test('friend requests and acceptances', async () => {
  const ana = await person('ana');
  const ben = await person('ben');
  await expectNotification(
    ben,
    () => app.request('POST', '/api/friends/request', { token: ana.token, body: { friendId: ben.id } }),
    { type: 'FRIEND_REQUEST', message: /ana\d+ sent you a friend request/, link: '/friends' }
  );
  const [request] = (await app.request('GET', '/api/friends/requests/pending', { token: ben.token })).body;
  await expectNotification(ana, () => app.request('POST', `/api/friends/accept/${request.request_id}`, { token: ben.token }), {
    type: 'FRIEND_ACCEPT',
    message: /ben\d+ accepted your friend request/,
    link: '/friends',
  });
});

test('likes and replies on a post', async () => {
  const author = await person('author');
  const fan = await person('fan');
  const other = await person('other');
  const { body } = await app.request('POST', '/api/posts', {
    token: author.token,
    body: { title: 'Need a hand', description: 'Looking for someone who knows SQL.' },
  });
  const link = `/posts/${body.postId}`;
  await expectNotification(author, () => app.request('POST', `/api/posts/${body.postId}/like`, { token: fan.token }), {
    type: 'POST_LIKE',
    message: /fan\d+ liked your post/,
    link,
  });
  await expectNotification(
    author,
    () => app.request('POST', `/api/posts/${body.postId}/comments`, { token: fan.token, body: { content: 'I can help.' } }),
    { type: 'COMMENT_REPLY', message: /fan\d+ replied to your post "Need a hand"/, link }
  );
  // Earlier repliers hear about later replies.
  await expectNotification(
    fan,
    () => app.request('POST', `/api/posts/${body.postId}/comments`, { token: other.token, body: { content: 'Me too.' } }),
    { type: 'COMMENT_REPLY', message: /other\d+ also replied to "Need a hand"/, link }
  );
});

test('room joins, tasks and mentions', async () => {
  const owner = await person('owner');
  const member = await person('member');
  const { roomId } = await app.openRoom(owner, 'Robotics');
  const link = `/rooms?roomId=${roomId}`;
  await expectNotification(owner, () => app.request('POST', `/api/rooms/${roomId}/join`, { token: member.token }), {
    type: 'ROOM_INVITE',
    message: /member\d+ joined room "Robotics"/,
    link,
  });

  let taskId;
  await expectNotification(
    member,
    async () => {
      const task = await app.request('POST', `/api/tasks/${roomId}`, {
        token: owner.token,
        body: { title: 'Order parts', start_date: '2026-05-01', end_date: '2026-05-03' },
      });
      taskId = task.body.id;
    },
    { type: 'TASK_NEW', message: /owner\d+ created task "Order parts" in Robotics/, link }
  );
  await expectNotification(
    member,
    () =>
      app.request('PUT', `/api/tasks/${roomId}/${taskId}`, {
        token: owner.token,
        body: { title: 'Order parts', start_date: '2026-05-01', end_date: '2026-05-03', status: 'DONE' },
      }),
    { type: 'TASK_UPDATE', message: /owner\d+ marked task "Order parts" as done in Robotics/, link }
  );
  await expectNotification(
    member,
    () => app.request('POST', `/api/messages/${roomId}`, { token: owner.token, body: { content: `Hi @${member.username}` } }),
    { type: 'MENTION', message: /owner\d+ mentioned you in Robotics/, link }
  );
});
