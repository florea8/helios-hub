import { useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useNotifications } from './useNotifications';

// One open conversation with a friend: its messages, the ones arriving live, and sending.
// onError gets any request error, for the page to show.
export function useDirectChat(onError) {
  const { user } = useAuth();
  const { getSocket, sendMessage } = useSocket();
  const { markMessagesAsRead, setActiveChat } = useNotifications();
  const [friend, setFriend] = useState(null);
  const [messages, setMessages] = useState([]);
  const openId = useRef(null); // the friend whose conversation should be on screen

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !friend) return;
    const onMessage = (message) => {
      // Their messages, and ones this person sent them from another tab.
      const isOwn = message.sender_id === user?.id;
      if ((isOwn ? message.receiver_id : message.sender_id) !== friend.id) return;
      setMessages((prev) => [...prev, { ...message, isOwn }]);
      if (!isOwn) markMessagesAsRead(friend.id);
    };
    socket.on('receive_message', onMessage);
    return () => socket.off('receive_message', onMessage);
  }, [getSocket, friend, user, markMessagesAsRead]);

  // Messages from the friend on screen need no alert.
  useEffect(() => {
    setActiveChat(friend?.id ?? null);
    return () => setActiveChat(null);
  }, [friend, setActiveChat]);

  const open = async (next) => {
    openId.current = next.id;
    setFriend(next);
    setMessages([]);
    try {
      const { data } = await api.get(`/api/direct-messages/${next.id}`);
      // Another friend may have been picked while this loaded.
      if (openId.current !== next.id) return;
      setMessages(data.map((msg) => ({ ...msg, isOwn: Number(msg.sender_id) === Number(user?.id) })));
      markMessagesAsRead(next.id);
    } catch (err) {
      onError(err);
    }
  };

  const send = (content) => {
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, content, isOwn: true }]);
    sendMessage(friend.id, content);
  };

  const close = () => {
    openId.current = null;
    setFriend(null);
  };

  return { friend, messages, open, send, close };
}
