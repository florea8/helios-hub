const express = require('express');
const router = express.Router();
const roomsController = require('../controllers/rooms');
const { authenticate } = require('../middleware/mid');
const { validate, validateId } = require('../middleware/validation');
const { requireRoomMember } = require('../middleware/roomAccess');

router.get('/', authenticate, roomsController.getAllRooms);
router.post('/', authenticate, validate('createRoom'), roomsController.createRoom);
router.get('/:id', authenticate, validateId(), roomsController.getRoomById);
router.post('/:id/join', authenticate, validateId(), roomsController.joinRoom);
router.post('/:id/leave', authenticate, validateId(), roomsController.leaveRoom);
router.get('/:id/members', authenticate, validateId(), requireRoomMember('id'), roomsController.getRoomMembers);
router.get('/:id/check-membership', authenticate, validateId(), roomsController.checkMembership);
router.put('/:id/music', authenticate, validateId(), validate('roomMusic'), roomsController.updateMusic);
router.put('/:id/settings', authenticate, validateId(), validate('roomSettings'), roomsController.updateRoomSettings);
router.put('/:id/members/:memberId/role', authenticate, roomsController.updateMemberRole);
router.delete('/:id/members/:memberId', authenticate, roomsController.removeMember);
router.post('/:id/transfer-ownership', authenticate, roomsController.transferOwnership);
router.delete('/:id', authenticate, roomsController.deleteRoom);

module.exports = router;