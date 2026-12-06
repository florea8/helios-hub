// The lookups made on every page or message must find their rows through an index. Without one, SQLite reads
// the whole table, and because the database is used synchronously, a slow query holds up every other request:
// at 5,000 posts one page of the feed took over 3 seconds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createSchema } = require('../config/schema');

const db = new Database(':memory:');
createSchema(db);

// The same shapes as the queries in the controllers, with placeholders filled in.
const LOOKUPS = {
  'feed page': `SELECT p.*, (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id),
      (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id)
    FROM posts p ORDER BY p.created_at DESC, p.id DESC LIMIT 10`,
  'posts with a tag': 'SELECT post_id FROM post_tags WHERE tag_id = 1',
  "one person's posts": 'SELECT id FROM posts WHERE user_id = 1',
  'replies to a post': 'SELECT * FROM post_comments WHERE post_id = 1 ORDER BY created_at, id',
  'room messages': 'SELECT * FROM (SELECT * FROM messages WHERE room_id = 1 ORDER BY id DESC LIMIT 50) ORDER BY id',
  'room message count': 'SELECT COUNT(*) FROM messages WHERE room_id = 1',
  'room file download': "SELECT room_id FROM messages WHERE file_path = 'uploads/room-files/x.png'",
  'room tasks': 'SELECT * FROM room_tasks WHERE room_id = 1',
  notifications: 'SELECT * FROM notifications WHERE user_id = 1 ORDER BY created_at DESC, id DESC LIMIT 50',
  'unread notifications': 'SELECT COUNT(*) FROM notifications WHERE user_id = 1 AND read = 0',
  'direct conversation':
    'SELECT * FROM direct_messages WHERE (sender_id = 1 AND receiver_id = 2) OR (sender_id = 2 AND receiver_id = 1)',
  'unread direct messages': 'SELECT sender_id, COUNT(*) FROM direct_messages WHERE receiver_id = 1 AND read_at IS NULL GROUP BY sender_id',
  'friend requests received': "SELECT * FROM friends WHERE friend_id = 1 AND status = 'PENDING'",
};

for (const [name, sql] of Object.entries(LOOKUPS)) {
  test(`${name} does not read a whole table`, () => {
    const steps = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((step) => step.detail);
    // "SCAN x" alone reads every row; "SCAN x USING INDEX" walks an index in order, which is fine.
    assert.deepEqual(steps.filter((step) => /^SCAN \w+$/.test(step)), [], steps.join('\n'));
  });
}
