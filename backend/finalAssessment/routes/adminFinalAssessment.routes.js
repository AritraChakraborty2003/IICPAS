/** Admin routes -> mounted at /api/admin/final-assessment */
'use strict';
const express = require('express');
const c = require('../controllers/adminCertificateController');
const cert = require('../controllers/certificateController');
const { requireAdmin } = require('../middleware/faAuth');

const router = express.Router();
router.use(express.json({ limit: '32kb' }));
router.use(requireAdmin);

router.get('/certificates', c.list);
router.get('/certificates/by-students', c.byStudents);
router.get('/students-with-certificate', c.studentIdsWithCertificate);
router.get('/certificates/:certNo/download', cert.download);
router.post('/certificates/:certNo/revoke', c.revoke);
router.post('/certificates/:certNo/reissue', c.reissue);
router.post('/certificates/:certNo/resend', c.resend);
router.get('/attempts', c.attempts);
router.patch('/questions/:questionId/meta', c.updateQuestionMeta);

module.exports = router;
