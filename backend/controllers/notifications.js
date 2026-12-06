const db = require('../config/db');

// Saves a notification and shows it at once on every page the person has open.
// It runs after the action it reports has succeeded, so a failure here is logged instead of undoing that.
exports.notify = (userId, { type, title, message, link = null, relatedUserId = null, relatedId = null }) => {
  try {
    const { lastInsertRowid: id } = db
      .prepare(
        'INSERT INTO notifications (user_id, type, title, message, link, related_user_id, related_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(userId, type, title, message, link, relatedUserId, relatedId);
    // Required here, not at the top: the socket module loads this one while it starts.
    require('../socket')
      .getIO()
      .to(`user-${userId}`)
      .emit('new_notification', { id, type, title, message, link, created_at: new Date().toISOString() });
  } catch (err) {
    console.error(`Could not notify user ${userId} (${type}):`, err.message);
  }
};

// Get all notifications for a user
exports.getNotifications = (req, res) => {
  try {
    const userId = req.user.id;
    const limit = parseInt(req.query.limit) || 50;
    const unreadOnly = req.query.unreadOnly === 'true';

    let query = `
      SELECT 
        n.*,
        u.username as related_username,
        u.profile_picture as related_user_picture
      FROM notifications n
      LEFT JOIN users u ON n.related_user_id = u.id
      WHERE n.user_id = ?
    `;

    if (unreadOnly) {
      query += ' AND n.read = 0';
    }

    query += ' ORDER BY n.created_at DESC, n.id DESC LIMIT ?';

    const stmt = db.prepare(query);
    const notifications = stmt.all(userId, limit);

    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Get unread notification count
exports.getUnreadCount = (req, res) => {
  try {
    const userId = req.user.id;
    const stmt = db.prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND read = 0');
    const result = stmt.get(userId);
    res.json({ count: result.count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Mark notification as read
exports.markAsRead = (req, res) => {
  try {
    const { notificationId } = req.params;
    const userId = req.user.id;

    const stmt = db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?');
    stmt.run(notificationId, userId);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Mark all notifications as read
exports.markAllAsRead = (req, res) => {
  try {
    const userId = req.user.id;

    const stmt = db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0');
    const result = stmt.run(userId);

    res.json({ success: true, updated: result.changes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Delete a notification
exports.deleteNotification = (req, res) => {
  try {
    const { notificationId } = req.params;
    const userId = req.user.id;

    const stmt = db.prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?');
    stmt.run(notificationId, userId);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

