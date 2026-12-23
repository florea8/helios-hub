const { Server } = require('socket.io');
const db = require('../config/db');
const { allowedOrigins } = require('../config/settings');
const { startDeadlineChecker } = require('../utils/deadlineChecker');
const { accountOf } = require('../utils/tokens');

// userId -> ids of that user's open sockets. Someone with two tabs stays online until both close.
const onlineUsers = new Map();
let ioInstance = null;

// Who is online, and when they left, is only shared with their friends.
const friendIdsOf = (userId) =>
  db.prepare(`
    SELECT CASE WHEN user_id = ? THEN friend_id ELSE user_id END AS id FROM friends
    WHERE (user_id = ? OR friend_id = ?) AND status = 'ACCEPTED'
  `).all(userId, userId, userId).map((row) => row.id);

const tellFriends = (io, userId, event) => {
  const rooms = friendIdsOf(userId).map((id) => `user-${id}`);
  if (rooms.length) io.to(rooms).emit(event, { userId });
};

// Two people who just became friends learn whether the other is online, without reloading.
const introduce = (a, b) => {
  if (!ioInstance) return;
  if (onlineUsers.has(a)) ioInstance.to(`user-${b}`).emit('user_online', { userId: a });
  if (onlineUsers.has(b)) ioInstance.to(`user-${a}`).emit('user_online', { userId: b });
};

function initializeSocket(server) {
  const io = new Server(server, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST"],
      credentials: true
    }
  });

  // Middleware pentru autentificare Socket.io
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    
    if (!token) {
      return next(new Error('Authentication error'));
    }

    try {
      const account = accountOf(token);
      if (!account) return next(new Error('Authentication error'));
      socket.userId = account.id;
      socket.data.userId = account.id; // readable from other sockets through fetchSockets()
      next();
    } catch (err) {
      next(new Error('Authentication error'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.userId;

    const sockets = onlineUsers.get(userId) || new Set();
    const cameOnline = sockets.size === 0;
    sockets.add(socket.id);
    onlineUsers.set(userId, sockets);

    // Join a personal room for notifications
    socket.join(`user-${userId}`);

    if (cameOnline) tellFriends(io, userId, 'user_online');

    // The friends who are online right now
    socket.emit('online_users', friendIdsOf(userId).filter((id) => onlineUsers.has(id)));

    // Anyone signed in can send any data with an event. An error escaping a handler would stop the whole
    // server, so a bad event is logged and refused instead.
    const on = (event, handler) =>
      socket.on(event, async (data, ack) => {
        try {
          // answer() replies to a client that asked for one with a callback; otherwise it does nothing.
          await handler(data ?? {}, typeof ack === 'function' ? ack : () => {});
        } catch (error) {
          console.error(`Socket event ${event} from user ${userId} failed:`, error.message);
          socket.emit('error', { message: 'That could not be processed.' });
        }
      });

    // Tells a friend that this person started or stopped writing to them. It fires often, so anything
    // that is not for a friend is dropped without an answer.
    on('typing', (data) => {
      const recipientId = Number(data.recipientId);
      if (!Number.isInteger(recipientId) || recipientId === userId) return;
      const friends = db.prepare(`
        SELECT 1 FROM friends
        WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) AND status = 'ACCEPTED'
      `).get(userId, recipientId, recipientId, userId);
      if (!friends) return;
      io.to(`user-${recipientId}`).emit('typing', { userId, typing: data.typing === true });
    });

    // Handle sending direct messages
    on('send_message', async (data) => {
      const recipientId = Number(data.recipientId);
      const content = typeof data.content === 'string' ? data.content.trim() : '';
      if (!content || content.length > 1000) {
        socket.emit('error', { message: 'Messages need 1 to 1000 characters.' });
        return;
      }

      try {
        // Verify friendship
        const friendship = db.prepare(`
          SELECT * FROM friends 
          WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))
          AND status = 'ACCEPTED'
        `).get(userId, recipientId, recipientId, userId);

        if (!friendship) {
          socket.emit('error', { message: 'Not friends with this user' });
          return;
        }

        // Save message to database
        const stmt = db.prepare(`
          INSERT INTO direct_messages (sender_id, receiver_id, content)
          VALUES (?, ?, ?)
        `);
        const result = stmt.run(userId, recipientId, content);

        const sender = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
        const message = {
          id: result.lastInsertRowid,
          sender_id: userId,
          sender_username: sender.username,
          receiver_id: recipientId,
          content,
          created_at: new Date().toISOString()
        };

        // Every tab the recipient has open gets it; the message waits in the database otherwise.
        io.to(`user-${recipientId}`).emit('receive_message', message);
        // The sender's other tabs and devices show it too; the tab that sent it already does.
        socket.to(`user-${userId}`).emit('receive_message', message);


      } catch (error) {
        console.error('Error sending message:', error);
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // Room events
    const isMember = (roomId) =>
      Boolean(db.prepare('SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?').get(roomId, userId));

    // Only members hear a room's live messages.
    on('join-room', (roomId) => {
      if (isMember(roomId)) socket.join(`room_${roomId}`);
    });

    on('leave-room', (roomId) => {
      socket.leave(`room_${roomId}`);
    });

    // Voice chat WebRTC signaling events
    // The one joining hears back who is already in the call, muted or not; mute changes only reach
    // the people present when they happen.
    on('voice-join-room', async (data, answer) => {
      const { roomId } = data;
      if (!isMember(roomId)) return;
      const call = `voice_${roomId}`;
      // Joined before the wait below, so a mute sent straight after joining finds this socket in the call.
      socket.data.muted = false;
      socket.join(call);
      const present = (await io.in(call).fetchSockets()).filter((other) => other.data.userId !== userId);

      // Names come from the database, not from the client.
      const people = db.prepare('SELECT id, username, profile_picture FROM users WHERE id IN (SELECT value FROM json_each(?))');
      const byId = new Map(people.all(JSON.stringify([userId, ...present.map((other) => other.data.userId)])).map((p) => [p.id, p]));
      const me = byId.get(userId);
      socket.to(call).emit('voice-user-joined', { userId, username: me.username, profilePicture: me.profile_picture });
      answer({
        participants: present.map(({ data: { userId: id, muted } }) => ({
          userId: id,
          username: byId.get(id)?.username,
          profilePicture: byId.get(id)?.profile_picture,
          isMuted: Boolean(muted),
        })),
      });
    });

    on('voice-leave-room', (data) => {
      const { roomId } = data;
      
      // Leave voice channel
      socket.leave(`voice_${roomId}`);
      
      // Notify others that user left voice
      socket.to(`voice_${roomId}`).emit('voice-user-left', { userId });
    });

    // A signal opens a microphone connection, so it only passes between people in the same call.
    on('voice-signal', async (data) => {
      const { roomId, targetUserId, signal } = data;
      const call = `voice_${roomId}`;
      if (!socket.rooms.has(call)) return;
      const targets = await io.in(`user-${Number(targetUserId)}`).fetchSockets();
      targets
        .filter((target) => target.rooms.has(call))
        .forEach((target) => target.emit('voice-signal', { fromUserId: userId, signal }));
    });

    on('voice-mute-toggle', (data) => {
      const { roomId, isMuted } = data;
      if (!socket.rooms.has(`voice_${roomId}`)) return;
      socket.data.muted = Boolean(isMuted);

      // Broadcast mute status to others in voice room
      socket.to(`voice_${roomId}`).emit('voice-user-muted', {
        userId,
        isMuted: socket.data.muted
      });
    });

    // A page that closes or loses its connection never says it left the call, so the server does.
    socket.on('disconnecting', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('voice_')) socket.to(room).emit('voice-user-left', { userId });
      }
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      
      const remaining = onlineUsers.get(userId);
      remaining?.delete(socket.id);
      if (remaining?.size) return; // another tab is still open

      onlineUsers.delete(userId);
      try {
        db.prepare("UPDATE users SET last_seen = datetime('now') WHERE id = ?").run(userId);
      } catch (error) {
        console.error('Error updating last_seen on disconnect:', error);
      }
      tellFriends(io, userId, 'user_offline');
    });
  });

  ioInstance = io;
  
  // Pass io instance to controllers that need it
  const tasksController = require('../controllers/tasks');
  tasksController.setSocketInstance(io);

  const postsController = require('../controllers/posts');
  postsController.setSocketInstance(io);

  // Start deadline checker
  startDeadlineChecker();

  return io;
}

function getIO() {
  if (!ioInstance) {
    throw new Error('Socket.io not initialized');
  }
  return ioInstance;
}

module.exports = initializeSocket;
module.exports.getIO = getIO;
module.exports.introduce = introduce;
