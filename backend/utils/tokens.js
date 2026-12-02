const jwt = require('jsonwebtoken');
const db = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

// Anyone who knows the secret can sign in as anyone, so a short one or the one once published
// in .env.example is refused, wherever the server runs.
const PUBLISHED_SECRET = 'your-super-secret-jwt-key-change-this-in-production';
if (!JWT_SECRET || JWT_SECRET.length < 32 || JWT_SECRET === PUBLISHED_SECRET) {
  throw new Error(
    'JWT_SECRET must be at least 32 random characters. Make one with: ' +
      'node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
  );
}

// The token carries the account's token_version. Changing the password raises it, which ends every older session.
const signToken = ({ id, role, token_version }) =>
  jwt.sign({ id, role, version: token_version }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });

// The account a token belongs to, marked as seen just now. Undefined when the account is gone or the session
// was ended; throws when the token is invalid or expired. Tokens made before versions existed count as 0.
const accountOf = (token) => {
  const { id, version = 0 } = jwt.verify(token, JWT_SECRET);
  return db
    .prepare("UPDATE users SET last_seen = datetime('now') WHERE id = ? AND token_version = ? RETURNING id, username, role")
    .get(id, version);
};

module.exports = { signToken, accountOf };
