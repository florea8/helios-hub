const { AppError } = require('./errorHandler');
const { accountOf } = require('../utils/tokens');

exports.authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return next(new AppError('Sign in to continue.', 401));
  }

  const token = authHeader.split(' ')[1]; // Bearer TOKEN

  try {
    const account = accountOf(token);
    if (!account) return next(new AppError('Your session has ended. Sign in again.', 401));

    req.user = account;
    next();
  } catch (err) {
    return next(new AppError('Your session has ended. Sign in again.', 401));
  }
};
