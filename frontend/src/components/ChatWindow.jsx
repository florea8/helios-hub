import React, { useRef, useEffect, useState, useCallback } from 'react';
import ChatMessage from './ChatMessage';
import MessageInput from './MessageInput';
import { useSocket } from '../context/SocketContext';
import '../styles/Chat.css';

// While someone keeps writing, "typing" is repeated this often; the other side drops the line
// when it has heard nothing for HIDE_AFTER, so a closed tab never leaves it up.
const REPEAT_EVERY = 3000;
const HIDE_AFTER = 5000;

const ChatWindow = ({
  recipient,
  messages = [],
  onSendMessage,
  onClose = null,
  loading = false,
  className = ''
}) => {
  const { socket } = useSocket();
  const messagesEndRef = useRef(null);
  const [typingFrom, setTypingFrom] = useState(null); // id of the friend currently writing
  const theyType = typingFrom === recipient.id;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, theyType]);

  // Shows the line while the friend writes, and hides it once their message lands.
  useEffect(() => {
    if (!socket) return;
    let timer;
    const onTyping = ({ userId, typing }) => {
      if (userId !== recipient.id) return;
      clearTimeout(timer);
      setTypingFrom(typing ? userId : null);
      if (typing) timer = setTimeout(() => setTypingFrom(null), HIDE_AFTER);
    };
    const onMessage = (message) => {
      if (message.sender_id !== recipient.id) return;
      clearTimeout(timer);
      setTypingFrom(null);
    };
    socket.on('typing', onTyping);
    socket.on('receive_message', onMessage);
    return () => {
      clearTimeout(timer);
      socket.off('typing', onTyping);
      socket.off('receive_message', onMessage);
    };
  }, [socket, recipient.id]);

  // Tells the friend when this person starts and stops writing to them.
  const sentAt = useRef(0);
  const idleTimer = useRef(null);
  const stopTyping = useCallback(() => {
    clearTimeout(idleTimer.current);
    if (!sentAt.current) return;
    sentAt.current = 0;
    socket?.emit('typing', { recipientId: recipient.id, typing: false });
  }, [socket, recipient.id]);

  const onDraftChange = (text) => {
    if (!socket || !text.trim()) return stopTyping();
    if (Date.now() - sentAt.current > REPEAT_EVERY) {
      sentAt.current = Date.now();
      socket.emit('typing', { recipientId: recipient.id, typing: true });
    }
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(stopTyping, REPEAT_EVERY);
  };

  // Switching to another friend or closing the chat counts as stopping.
  useEffect(() => stopTyping, [stopTyping]);

  const send = (content) => {
    stopTyping();
    onSendMessage(content);
  };

  return (
    <div className={`chat-container ${className}`}>
      {/* Header */}
      <div className="chat-header">
        <div className="chat-header-info">
          <b>{recipient.username}</b>
          <span className="label">{theyType ? 'Typing…' : recipient.isOnline ? 'Online' : 'Offline'}</span>
        </div>
        {onClose && (
          <button onClick={onClose} className="chat-close" aria-label="Close chat">&times;</button>
        )}
      </div>

      {/* Messages */}
      <div className="chat-messages">
        {loading ? (
          <div className="chat-empty">Loading...</div>
        ) : messages.length === 0 && !theyType ? (
          <div className="chat-empty">
            <p>No messages yet. Start the conversation!</p>
          </div>
        ) : (
          messages.map((msg, index) => (
            <ChatMessage
              key={msg.id || index}
              message={msg}
              isOwn={msg.isOwn}
            />
          ))
        )}
        {theyType && (
          <p className="chat-typing label" aria-live="polite">
            {recipient.username} is typing…
          </p>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <MessageInput
        onSend={send}
        onChange={onDraftChange}
        placeholder={`Message ${recipient.username}...`}
      />
    </div>
  );
};

export default ChatWindow;
