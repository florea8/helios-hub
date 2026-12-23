const express = require('express');
const router = express.Router();
const chatbotController = require('../controllers/chatbot');
const { authenticate } = require('../middleware/mid');
const { assistantLimiter } = require('../middleware/rateLimiter');
const { validate, validateId } = require('../middleware/validation');
const { requireRoomMember } = require('../middleware/roomAccess');

router.post(
  '/:roomId',
  authenticate,
  validateId('roomId'),
  requireRoomMember(),
  validate('askAssistant'),
  assistantLimiter,
  chatbotController.handleChatbotMessage
);

module.exports = router;
