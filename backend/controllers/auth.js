const db = require('../config/db');
const bcrypt = require('bcryptjs');
const { getIO } = require('../socket');
const { AppError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');
const { saveImage, removeUpload } = require('../utils/images');
const { interestsOf, setInterests } = require('../utils/interests');
const { signToken } = require('../utils/tokens');
const { removePost } = require('./posts');

exports.register = async (req, res) => {
  const { username, email, password, interests } = req.body;

  try {
    const passwordHash = await bcrypt.hash(password, 10);

    // The account and its first interests are saved together.
    db.transaction(() => {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)')
        .run(username, email, passwordHash, 'NORMAL');
      setInterests(lastInsertRowid, interests);
    })();

    logger.info('User registered', { username });
    res.status(201).json({ message: 'User created' });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw new AppError('User already exists', 409);
    }
    throw err;
  }
};

// LOGIN
exports.login = async (req, res) => {
  const { email, password } = req.body;

  const stmt = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE');
  const user = stmt.get(email);

  if (!user) {
    throw new AppError('Invalid credentials', 401);
  }

  const valid = await bcrypt.compare(password, user.password_hash);

  if (!valid) {
    throw new AppError('Invalid credentials', 401);
  }

  const token = signToken(user);

  logger.info('User logged in', { userId: user.id });

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      profile_picture: user.profile_picture
    }
  });
};

// CHANGE PASSWORD: ends every other session and answers with a token for this one
exports.changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);

  // 400 and not 401, which would sign the person out for a typo.
  if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
    throw new AppError('That is not your current password.', 400);
  }
  if (newPassword === currentPassword) {
    throw new AppError('Choose a password different from the current one.', 400);
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const account = db
    .prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ? RETURNING id, role, token_version')
    .get(passwordHash, req.user.id);

  getIO().in(`user-${account.id}`).disconnectSockets(true);
  res.json({ token: signToken(account) });
};

// DELETE ACCOUNT: everything the person made goes, the database's ON DELETE CASCADE does most of it.
exports.deleteAccount = async (req, res) => {
  const userId = req.user.id;
  const user = db.prepare('SELECT password_hash, profile_picture FROM users WHERE id = ?').get(userId);
  // 400 and not 401, which would sign the person out for a typo.
  if (!(await bcrypt.compare(req.body.password, user.password_hash))) {
    throw new AppError('That is not your password.', 400);
  }

  // Their posts go through removePost, so their rooms close for anyone inside and the files go too.
  // Files they sent in other people's rooms are collected before the messages disappear.
  const sentFiles = db.prepare('SELECT file_path FROM messages WHERE user_id = ? AND file_path IS NOT NULL').all(userId);
  const posts = db.prepare('SELECT id, image FROM posts WHERE user_id = ?').all(userId);
  db.transaction(() => {
    posts.forEach(removePost);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  })();
  removeUpload(user.profile_picture);
  sentFiles.forEach((file) => removeUpload(file.file_path));

  getIO().in(`user-${userId}`).disconnectSockets(true);
  res.json({ message: 'Account deleted' });
};

// Upload profile picture
exports.uploadProfilePicture = async (req, res) => {
  try {
    const userId = req.user.id;
    const saved = saveImage(req.body.file, 'profiles', userId);
    if (saved.error) {
      return res.status(400).json({ message: saved.error });
    }

    const old = db.prepare('SELECT profile_picture FROM users WHERE id = ?').get(userId);
    removeUpload(old?.profile_picture);

    const relativePath = saved.path;
    db.prepare('UPDATE users SET profile_picture = ? WHERE id = ?').run(relativePath, userId);

    res.json({
      message: 'Profile picture uploaded',
      profile_picture: relativePath
    });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ message: 'Upload failed' });
  }
};

// Get user profile
exports.getProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = db.prepare('SELECT id, username, email, profile_picture, role, points, created_at FROM users WHERE id = ?').get(userId);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({ ...user, interests: interestsOf(userId) });
  } catch (err) {
    console.error('Error:', err);
    res.status(500).json({ message: 'Failed to get profile' });
  }
};
