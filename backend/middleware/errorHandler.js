const logger = require('../utils/logger');

// An error whose message is meant for the person, with the status to answer with.
class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
  }
}

// Express 5 sends here whatever a handler throws, async ones included.
// A mistake the person can fix (status below 500) keeps its message. Anything else gets a plain one:
// its own message would show database errors and table names, so it goes only to the server log.
const errorHandler = (err, req, res, next) => {
  const status = err.statusCode || err.status || 500;
  if (status >= 500) {
    logger.error('Request failed', err, { method: req.method, url: req.originalUrl, userId: req.user?.id });
  }
  res.status(status).json({ error: status < 500 ? err.message : 'Something went wrong. Please try again.' });
};

// 404 handler
const notFound = (req, res, next) => {
  next(new AppError(`Route ${req.originalUrl} not found`, 404));
};

module.exports = { errorHandler, notFound, AppError };
