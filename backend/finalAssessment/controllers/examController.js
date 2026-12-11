/** Student exam endpoints. All need req.faUserId (set by faAuth.requireStudent). */
'use strict';
const exam = require('../services/examService');

/** Wrap async handlers and turn ExamError into clean JSON. */
const handle = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out);
  } catch (e) {
    if (e instanceof exam.ExamError) {
      return res.status(e.status).json({ code: e.code, message: e.message, ...(e.extra || {}) });
    }
    console.error('[finalAssessment]', e);
    return res.status(500).json({ code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' });
  }
};

const noStore = (res) => res.set('Cache-Control', 'no-store');

module.exports = {
  handle,
  eligibility: handle((req, res) => {
    noStore(res);
    return exam.getEligibility(req.faUserId, req.params.courseId);
  }),
  start: handle((req, res) => {
    noStore(res);
    return exam.startAttempt(req.faUserId, req.params.courseId, req.body && req.body.level, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }),
  getAttempt: handle((req, res) => {
    noStore(res);
    return exam.getAttempt(req.params.attemptId, req.faUserId);
  }),
  saveAnswer: handle((req) => exam.saveAnswer(req.params.attemptId, req.faUserId, req.body || {})),
  visit: handle((req) => exam.markVisited(req.params.attemptId, req.faUserId, (req.body || {}).qIndex)),
  event: handle((req) => exam.logEvent(req.params.attemptId, req.faUserId, req.body || {})),
  submit: handle((req, res) => {
    noStore(res);
    return exam.submitAttempt(req.params.attemptId, req.faUserId, req.body || {});
  }),
  result: handle((req, res) => {
    noStore(res);
    return exam.getResult(req.params.attemptId, req.faUserId);
  }),
};
