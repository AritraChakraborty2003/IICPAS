/** Student exam routes -> mounted at /api/final-assessment */
'use strict';
const express = require('express');
const c = require('../controllers/examController');
const { requireStudent } = require('../middleware/faAuth');
const { rateLimit } = require('../middleware/rateLimit');

const router = express.Router();
router.use(express.json({ limit: '64kb' }));
router.use(requireStudent);
router.use(rateLimit({ windowMs: 60000, max: 240, key: (req) => `fa:${req.faUserId}` }));

// attempt routes first (fixed first segment)
router.get('/attempts/:attemptId', c.getAttempt);
router.put('/attempts/:attemptId/answer', c.saveAnswer);
router.post('/attempts/:attemptId/visit', c.visit);
router.post('/attempts/:attemptId/events', c.event);
router.post('/attempts/:attemptId/submit', c.submit);
router.get('/attempts/:attemptId/result', c.result);

router.get('/:courseId/eligibility', c.eligibility);
router.post('/:courseId/start', c.start);

module.exports = router;
