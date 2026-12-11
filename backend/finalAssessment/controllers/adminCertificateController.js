/** Admin endpoints (Manage Students -> Certificate column, revoke/reissue/resend). */
'use strict';
const Certificate = require('../models/Certificate');
const ExamAttempt = require('../models/ExamAttempt');
const QuestionMeta = require('../models/QuestionMeta');
const certificateService = require('../services/certificateService');
const { handle } = require('./examController');

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const view = (c) => ({
  certNo: c.certNo,
  studentId: c.studentId,
  studentName: c.studentName,
  studentEmail: c.studentEmail,
  courseId: c.courseId,
  courseTitle: c.courseTitle,
  level: c.level,
  levelName: c.levelName,
  score: c.score,
  issuedAt: c.issuedAt,
  status: c.status,
  revokedAt: c.revokedAt,
  revokeReason: c.revokeReason,
  supersededBy: c.supersededBy,
  email: { status: c.email && c.email.status, attempts: c.email && c.email.attempts, sentAt: c.email && c.email.sentAt, lastError: c.email && c.email.lastError },
  verifyUrl: certificateService.verifyUrlFor(c),
  downloadPath: `/admin/final-assessment/certificates/${encodeURIComponent(c.certNo)}/download`,
});

module.exports = {
  /** GET /api/admin/final-assessment/certificates?status=&courseId=&q=&emailStatus=&from=&to=&page=&limit= */
  list: handle(async (req) => {
    const { status, courseId, q, emailStatus, from, to } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const filter = {};
    if (status) filter.status = status;
    if (courseId) filter.courseId = String(courseId);
    if (emailStatus) filter['email.status'] = emailStatus;
    if (from || to) filter.issuedAt = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
    if (q) {
      const re = new RegExp(escapeRe(String(q).slice(0, 60)), 'i');
      filter.$or = [{ certNo: re }, { studentName: re }, { studentEmail: re }];
    }
    const [items, total] = await Promise.all([
      Certificate.find(filter).sort({ issuedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Certificate.countDocuments(filter),
    ]);
    return { page, limit, total, items: items.map(view) };
  }),

  /**
   * GET /api/admin/final-assessment/certificates/by-students?ids=a,b,c[&courseId=]
   * -> { [studentId]: [cert, ...] } (valid + revoked; newest first). Used by the
   * Manage Students "Certificate" column for one page of students at a time.
   */
  byStudents: handle(async (req) => {
    const ids = String(req.query.ids || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 500);
    const filter = { studentId: { $in: ids }, status: { $ne: 'superseded' } };
    if (req.query.courseId) filter.courseId = String(req.query.courseId);
    const list = await Certificate.find(filter).sort({ issuedAt: -1 }).lean();
    const out = {};
    ids.forEach((id) => {
      out[id] = [];
    });
    list.forEach((c) => out[c.studentId] && out[c.studentId].push(view(c)));
    return out;
  }),

  /** GET /api/admin/final-assessment/students-with-certificate?courseId=  -> ids (for the Issued / Not issued filter) */
  studentIdsWithCertificate: handle(async (req) => {
    const filter = { status: 'valid' };
    if (req.query.courseId) filter.courseId = String(req.query.courseId);
    return { studentIds: await Certificate.distinct('studentId', filter) };
  }),

  revoke: handle(async (req, res) => {
    const reason = String((req.body && req.body.reason) || '').slice(0, 500);
    if (!reason) {
      res.status(400);
      return { message: 'A reason is required to revoke a certificate' };
    }
    const c = await certificateService.revoke(req.params.certNo, req.faAdminId, reason);
    if (!c) {
      const completionQr = require('../services/completionQrService');
      const result = await completionQr.revoke(String(req.params.certNo).toUpperCase(), reason);
      if (result.revoked) return { ok: true, kind: 'completion', certNo: String(req.params.certNo).toUpperCase() };
      res.status(404);
      return { message: 'Not found or already revoked' };
    }
    return { ok: true, certificate: view(c) };
  }),

  reissue: handle(async (req, res) => {
    const c = await certificateService.reissue(req.params.certNo, req.faAdminId, {
      reason: String((req.body && req.body.reason) || '').slice(0, 500),
      nameOverride: req.body && req.body.nameOverride ? String(req.body.nameOverride).slice(0, 120) : undefined,
    });
    if (!c) {
      res.status(404);
      return { message: 'Not found' };
    }
    return { ok: true, certificate: view(c) };
  }),

  resend: handle(async (req) => certificateService.resend(req.params.certNo)),

  /** GET /api/admin/final-assessment/attempts?studentId=&courseId= */
  attempts: handle(async (req) => {
    const filter = {};
    if (req.query.studentId) filter.studentId = String(req.query.studentId);
    if (req.query.courseId) filter.courseId = String(req.query.courseId);
    const list = await ExamAttempt.find(filter)
      .select('studentId courseId courseTitle level attemptNo status startedAt submittedAt submitReason tabSwitchCount lateWritesRejected result certificateNo proctorEvents')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return list.map((a) => ({ ...a, proctorEvents: (a.proctorEvents || []).slice(-50) }));
  }),

  /** PATCH /api/admin/final-assessment/questions/:questionId/meta { difficulty?, excluded? } */
  updateQuestionMeta: handle(async (req, res) => {
    const $set = { method: 'manual' };
    if (req.body.difficulty) {
      if (!['easy', 'medium', 'hard'].includes(req.body.difficulty)) {
        res.status(400);
        return { message: 'difficulty must be easy, medium or hard' };
      }
      $set.difficulty = req.body.difficulty;
    }
    if (typeof req.body.excluded === 'boolean') $set.excluded = req.body.excluded;
    if (req.body.topicId) $set.topicId = String(req.body.topicId);
    const doc = await QuestionMeta.findOneAndUpdate({ questionId: req.params.questionId }, { $set }, { new: true, upsert: !!$set.difficulty && !!$set.topicId });
    if (!doc) {
      res.status(404);
      return { message: 'No meta for this question yet (send topicId + difficulty to create it)' };
    }
    return doc;
  }),
};
