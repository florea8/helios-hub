// Unexpected failures answer with a plain message: database errors, table names and stack traces stay in
// the server log. Mistakes the person can fix keep their own message.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Database = require('better-sqlite3');
const { startServer } = require('./helpers');

let app;
let me;
let roomId;
before(async () => {
  // Development is where details used to be added, so check there.
  app = await startServer({ NODE_ENV: 'development' });
  me = await app.signUp('broken');
  await app.signUp('brother'); // someone for the search to find
  ({ roomId } = await app.openRoom(me));
  // Breaks the tables these requests read, as a corrupt or half-migrated database would.
  const db = new Database(path.join(app.dir, 'test.sqlite'));
  db.exec('DROP TABLE notifications; DROP TABLE room_tasks; DROP TABLE friends');
  db.close();
});
after(() => app.stop());

for (const [name, method, url] of [
  ['notifications', 'GET', '/api/notifications'],
  ['notification count', 'GET', '/api/notifications/unread-count'],
  ['room tasks', 'GET', () => `/api/tasks/${roomId}`],
  ['friends list', 'GET', '/api/friends/list'],
  ['friend search', 'GET', '/api/friends/search?query=bro'],
]) {
  test(`a failing ${name} request does not show what went wrong inside`, async () => {
    const { status, body } = await app.request(method, typeof url === 'function' ? url() : url, { token: me.token });
    assert.equal(status, 500);
    // One plain sentence, and nothing about tables, queries or code.
    assert.deepEqual(Object.keys(body), ['error']);
    assert.doesNotMatch(body.error, /table|sqlite|syntax|stack|at /i);
  });
}

test('mistakes the person can fix keep their message', async () => {
  const missing = await app.request('GET', '/api/no-such-page', { token: me.token });
  assert.equal(missing.status, 404);
  assert.match(missing.body.error, /not found/);

  const res = await fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(res.status, 400);
  assert.ok(!('stack' in (await res.json())));

  const wrong = await app.request('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'whatever1' } });
  assert.deepEqual([wrong.status, wrong.body.error], [401, 'Invalid credentials']);
});
