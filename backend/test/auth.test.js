const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

let app;
before(async () => (app = await startServer()));
after(() => app.stop());

test('a new account can sign in and load its profile', async () => {
  const person = await app.signUp('ana');
  const { status, body } = await app.request('GET', '/api/auth/profile', { token: person.token });
  assert.equal(status, 200);
  assert.equal(body.username, person.username);
});

test('the same email cannot register twice', async () => {
  const body = { username: 'twice1', email: 'twice@example.com', password: 'sunrise1' };
  assert.equal((await app.request('POST', '/api/auth/register', { body })).status, 201);
  const again = await app.request('POST', '/api/auth/register', { body: { ...body, username: 'twice2' } });
  assert.equal(again.status, 409);
});

test('emails and usernames do not depend on capital letters', async () => {
  const register = (username, email) =>
    app.request('POST', '/api/auth/register', { body: { username, email, password: 'sunrise1' } });
  assert.equal((await register('Casey', 'Casey@Example.com')).status, 201);

  assert.equal((await register('casey2', 'CASEY@example.COM')).status, 409);
  assert.equal((await register('CASEY', 'someone@example.com')).status, 409);

  const login = await app.request('POST', '/api/auth/login', { body: { email: ' casey@EXAMPLE.com ', password: 'sunrise1' } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.email, 'casey@example.com');
  assert.equal(login.body.user.username, 'Casey');
});

test('registration needs a password of 8 characters to 72 bytes', async () => {
  const register = (username, password) =>
    app.request('POST', '/api/auth/register', { body: { username, email: `${username}@example.com`, password } });
  assert.equal((await register('sevenchars', 'seven77')).status, 400);
  assert.equal((await register('toolong', 'c'.repeat(73))).status, 400);
  assert.equal((await register('eightchars', 'eight888')).status, 201);
});

test('a wrong password is refused', async () => {
  const person = await app.signUp('wrong');
  const { status } = await app.request('POST', '/api/auth/login', {
    body: { email: `${person.username}@example.com`, password: 'not-the-password' },
  });
  assert.equal(status, 401);
});

test('registration checks its input', async () => {
  const { status } = await app.request('POST', '/api/auth/register', {
    body: { username: 'has spaces', email: 'not-an-email', password: '123' },
  });
  assert.equal(status, 400);
});

test('the server will not start with a weak or published secret', async () => {
  // Anyone who knows the secret can sign in as anyone, so a guessable one is refused everywhere.
  const published = 'your-super-secret-jwt-key-change-this-in-production';
  for (const JWT_SECRET of ['', 'short-secret', published]) {
    await assert.rejects(startServer({ JWT_SECRET }), /JWT_SECRET/);
  }
  const strong = await startServer({ JWT_SECRET: 'a'.repeat(32), NODE_ENV: 'production' });
  await strong.stop();
});

test('wrong passwords for one account are limited, wherever they come from', async () => {
  // The per-address limit stays high here, so only the per-account one can stop these.
  const limited = await startServer({ RATE_LIMIT_LOGIN_ACCOUNT_MAX: '3' });
  try {
    const target = await limited.signUp('target');
    const other = await limited.signUp('other');
    const login = (username, password) =>
      limited.request('POST', '/api/auth/login', { body: { email: `${username}@example.com`, password } });

    for (let i = 0; i < 3; i++) assert.equal((await login(target.username, 'wrong-' + i)).status, 401);
    // The same address in capitals is the same account.
    assert.equal((await login(target.username.toUpperCase(), 'wrong-again')).status, 429);
    assert.equal((await login(target.username, 'sunrise1')).status, 429);
    assert.equal((await login(other.username, 'sunrise1')).status, 200);
  } finally {
    await limited.stop();
  }
});

test('one address can only create a few accounts in a row', async () => {
  const limited = await startServer({ RATE_LIMIT_REGISTER_MAX: '2' });
  try {
    const register = (username, email = `${username}@example.com`) =>
      limited.request('POST', '/api/auth/register', { body: { username, email, password: 'sunrise1' } });

    // A refused form does not use up an attempt.
    assert.equal((await register('bad name')).status, 400);
    assert.equal((await register('first')).status, 201);
    assert.equal((await register('second')).status, 201);
    assert.equal((await register('third')).status, 429);
  } finally {
    await limited.stop();
  }
});

test('responses carry security headers and do not name the framework', async () => {
  const me = await app.signUp('headers');
  const pixel =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const post = await app.request('POST', '/api/posts', {
    token: me.token,
    body: { title: 'With a picture', description: 'Checking the headers on uploads.', image: pixel },
  });
  const picture = (await app.request('GET', `/api/posts/${post.body.postId}`, { token: me.token })).body.image;

  for (const url of ['/api/tags', '/api/nothing-here', `/${picture}`]) {
    const res = await fetch(app.base + url);
    assert.equal(res.headers.get('x-powered-by'), null, url);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', url);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', url);
    assert.match(res.headers.get('content-security-policy') || '', /default-src 'none'/, url);
  }
});

test('signed-in routes need a valid token', async () => {
  assert.equal((await app.request('GET', '/api/posts')).status, 401);
  assert.equal((await app.request('GET', '/api/posts', { token: 'forged.token.value' })).status, 401);
});
