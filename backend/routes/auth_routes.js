const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth');
const { authenticate } = require('../middleware/mid');
const { validate } = require('../middleware/validation');
const { loginAccountLimiter, registerLimiter } = require('../middleware/rateLimiter');

router.post('/register', registerLimiter, validate('register'), authController.register);
router.post('/login', loginAccountLimiter, validate('login'), authController.login);
router.delete('/account', authenticate, validate('deleteAccount'), authController.deleteAccount);
router.put('/password', authenticate, validate('changePassword'), authController.changePassword);
router.post('/upload-profile-picture', authenticate, authController.uploadProfilePicture);
router.get('/profile', authenticate, authController.getProfile);

module.exports = router;
