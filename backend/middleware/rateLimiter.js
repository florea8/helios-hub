const rateLimit = require('express-rate-limit');

// General API rate limiter - more permissive for development
const apiLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 1000, // 1000 requests per 15 min (was 100)
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip rate limiting for GET requests in development
    if (process.env.NODE_ENV === 'development' && req.method === 'GET') {
      return true;
    }
    return false;
  }
});

// Strict rate limiter for authentication endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_AUTH_MAX) || 10, // 10 attempts (was 5)
  skipSuccessfulRequests: true,
  message: 'Too many login attempts, please try again after 15 minutes.',
  standardHeaders: true,
  legacyHeaders: false,
});

// Wrong passwords for one account, from any address. The per-address limit above cannot stop guesses
// spread over many addresses. The cost: someone who knows an email can lock that account for 15 minutes.
const loginAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_LOGIN_ACCOUNT_MAX) || 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.body?.email || '').trim().toLowerCase(),
  message: 'Too many wrong passwords for this account. Try again in 15 minutes.',
  standardHeaders: true,
  legacyHeaders: false,
});

// New accounts from one address; refused forms do not count.
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_REGISTER_MAX) || 5,
  skipFailedRequests: true,
  message: 'Too many new accounts from this address. Try again in an hour.',
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiter for post creation
const createLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: parseInt(process.env.RATE_LIMIT_CREATE_MAX) || 50, // 50 posts per hour (was 10)
  message: 'Too many posts created, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiter for message sending
const messageLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: parseInt(process.env.RATE_LIMIT_MESSAGE_MAX) || 100, // 100 messages per minute (was 30)
  message: 'Too many messages sent, please slow down.',
  standardHeaders: true,
  legacyHeaders: false,
});

// Questions to the room assistant, per account. Each one is a paid call to the AI service, so this is
// far below the message limit. It runs after sign-in, so it counts the person and not their address.
const assistantLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_ASSISTANT_MAX) || 20,
  keyGenerator: (req) => String(req.user.id),
  message: 'You have asked the assistant a lot of questions. Try again in a few minutes.',
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  apiLimiter,
  assistantLimiter,
  authLimiter,
  loginAccountLimiter,
  registerLimiter,
  createLimiter,
  messageLimiter
};
