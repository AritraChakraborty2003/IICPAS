/** Certificate routes -> mounted at /api/certificates (verify is PUBLIC). */
'use strict';
const express = require('express');
const c = require('../controllers/certificateController');
const { requireStudent, requireStudentOrAdmin } = require('../middleware/faAuth');
const { rateLimit } = require('../middleware/rateLimit');

const router = express.Router();
const publicLimit = rateLimit({ windowMs: 60000, max: 30 });

router.get('/verify/:certNo', publicLimit, c.verify);
router.post('/verify/:certNo/hash', publicLimit, express.json({ limit: '4kb' }), c.compareHash);
router.post('/verify/:certNo/file', publicLimit, express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '20mb' }), c.compareFile);

router.get('/mine', requireStudent, c.mine);
router.post('/completion-qr', requireStudent, express.json({ limit: '8kb' }), c.completionQr);
router.get('/unlock-status', requireStudent, c.unlockStatus);
router.get('/:certNo/download', requireStudentOrAdmin, c.download);

module.exports = router;
