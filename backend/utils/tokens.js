const jwt = require('jsonwebtoken');
const db = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET must be defined in environment variables');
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
