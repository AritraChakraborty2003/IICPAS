/** Public verification + download endpoints. */
'use strict';
const crypto = require('crypto');
const Certificate = require('../models/Certificate');
const certificateService = require('../services/certificateService');
const { loadPdf } = require('../services/certificateStorage');
const { checkCompletion } = require('../services/completionService');
const { handle } = require('./examController');
const completionQr = require('../services/completionQrService');
const config = require('../config/finalAssessment.config');
const { ExamError } = require('../services/examService');

const CERT_RE = /^[A-Z0-9-]{6,40}$/;
const fail = (status, code, message) => { throw new ExamError(status, code, message); };
const clean = (value, max = 120) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

const FA_CHAPTER_RE = /final\s*assessment/i;

/**
 * Course-wise record for the verify page: chapters / topics in the course,
 * how many topics this student completed, and the Final Assessment result.
 * Never throws (verify must keep working even if a model is missing).
 */
async function courseRecord(course, studentId) {
  const out = {
    courseId: String(course._id),
    title: course.title,
    category: course.category || '',
    level: course.level || '',
    chapters: 0,
    topics: 0,
    topicsCompleted: null,
    exam: null,
  };
  try {
    const Chapter = config.getModel('Chapter');
    const chapters = await Chapter.find({ _id: { $in: course.chapters || [] } }).select('title topics status').lean();
    const live = chapters.filter((ch) => ch && String(ch.status || '').toLowerCase() !== 'inactive' && !FA_CHAPTER_RE.test(ch.title || ''));
    out.chapters = live.length;
    const topicIds = new Set();
    live.forEach((ch) => (ch.topics || []).forEach((t) => topicIds.add(String(t))));
    out.topics = topicIds.size;
    if (studentId && /^[a-f0-9]{24}$/i.test(String(studentId))) {
      try {
        const Progress = config.getModel('DigitalHubChapterProgress');
        const rows = await Progress.find({ studentId, courseId: course._id }).select('topicCompletion').lean();
        const done = new Set();
        rows.forEach((r) => (r.topicCompletion || []).forEach((t) => topicIds.has(String(t)) && done.add(String(t))));
        out.topicsCompleted = done.size;
      } catch (_) { /* progress model not available */ }
      const cert = await Certificate.findOne({ studentId: String(studentId), courseId: String(course._id), status: 'valid' })
        .sort({ issuedAt: -1 })
        .select('certNo level score levelsCleared issuedAt')
        .lean();
      if (cert) {
        const best = (cert.levelsCleared || []).reduce((a, l) => (!a || l.level > a.level ? l : a), null);
        out.exam = {
          passed: true,
          certNo: cert.certNo,
          level: best ? best.level : cert.level,
          score: best && best.score != null ? best.score : cert.score,
          passedAt: (best && best.passedAt) || cert.issuedAt,
        };
      } else {
        out.exam = { passed: false };
      }
    }
  } catch (_) { /* keep partial record */ }
  return out;
}

/** Course category + course level for the verify page (read from the course record). */
async function courseFacts(certNo) {
  try {
    const row =
      (await Certificate.findOne({ certNo }).select('courseId studentId').lean()) ||
      (await require('../models/CompletionCertificate').findOne({ certNo }).select('courseId studentId').lean()); // eslint-disable-line global-require
    if (!row || !/^[a-f0-9]{24}$/i.test(String(row.courseId))) return {};
    const Course = config.getModel(config.course.modelName);
    const course = await Course.findById(row.courseId).select('title category level chapters').lean();
    if (course) {
      const record = await courseRecord(course, row.studentId);
      return {
        courseCategory: course.category || '',
        courseLevel: course.level || '',
        courseRecord: { chapters: record.chapters, topics: record.topics, topicsCompleted: record.topicsCompleted },
      };
    }
    // Group / combo package certificate (e.g. CCA Level 1 & 2): list the courses it covers
    const GroupPricing = config.getModel('GroupPricing');
    const pkg = await GroupPricing.findById(row.courseId).populate('courseIds', 'title category level chapters').lean();
    if (!pkg) return {};
    const courses = (pkg.courseIds || []).filter((c) => c && c.title);
    const levels = [...new Set(courses.map((c) => c.level).filter(Boolean))];
    const categories = [...new Set(courses.map((c) => c.category).filter(Boolean))];
    const breakdown = await Promise.all(courses.map((c) => courseRecord(c, row.studentId)));
    return {
      isPackage: true,
      coursesIncluded: courses.map((c) => c.title),
      courseBreakdown: breakdown,
      courseCategory: categories.join(', '),
      courseLevel: levels.join(', '),
    };
  } catch (_) {
    return {};
  }
}

module.exports = {
  /** GET /api/certificates/verify/:certNo?s=<signature>  (PUBLIC) */
  verify: handle(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const certNo = String(req.params.certNo || '').toUpperCase();
    if (!CERT_RE.test(certNo)) return { found: false };
    const signature = req.query.s ? String(req.query.s) : '';
    const exam = await certificateService.verify(certNo, signature);
    const result = exam.found ? exam : await completionQr.verify(certNo, signature);
    if (result.found) Object.assign(result, await courseFacts(result.certNo));
    return result;
  }),

  completionQr: handle(async (req) => {
    const courseId = clean(req.body && req.body.courseId, 40);
    const groupPackageId = clean(req.body && req.body.groupPackageId, 40);
    if (Boolean(courseId) === Boolean(groupPackageId)) {
      fail(400, 'BAD_REQUEST', 'Provide either courseId or groupPackageId');
    }

    let certificateId = courseId;
    let courseTitle = '';
    if (groupPackageId) {
      if (!/^[a-f0-9]{24}$/i.test(groupPackageId)) {
        fail(400, 'BAD_REQUEST', 'Invalid groupPackageId');
      }
      const GroupPricing = config.getModel('GroupPricing');
      const CourseBooking = config.getModel('CourseBooking');
      const [groupPackage, booking] = await Promise.all([
        GroupPricing.findById(groupPackageId).populate('courseIds', 'title').lean(),
        CourseBooking.findOne({
          studentId: req.faUserId,
          groupPackageId,
          itemType: 'group_package',
          status: { $ne: 'cancelled' },
          paymentStatus: { $ne: 'failed' },
        }).lean(),
      ]);
      if (!groupPackage || !booking || !groupPackage.courseIds.length) {
        fail(403, 'GROUP_PACKAGE_UNAVAILABLE', 'A completed group-package enrollment is required');
      }
      for (const course of groupPackage.courseIds) {
        const completion = await checkCompletion(req.faUserId, String(course._id));
        if (!completion.complete) {
          fail(403, 'NOT_COMPLETED', 'Complete every course in the group package to get its certificate');
        }
        if (!(await completionQr.examUnlock(req.faUserId, course._id))) {
          fail(403, 'EXAM_NOT_PASSED', 'Pass the Final Assessment of every course in the package to unlock its certificate');
        }
      }
      certificateId = groupPackageId;
      courseTitle = clean(groupPackage.groupName);
    } else {
      if (!/^[a-f0-9]{24}$/i.test(courseId)) {
        fail(400, 'BAD_REQUEST', 'Invalid courseId');
      }
      const completion = await checkCompletion(req.faUserId, courseId);
      if (!completion.complete) {
        fail(403, 'NOT_COMPLETED', 'Complete the course to get the verified certificate');
      }
      courseTitle = clean((completion.course && completion.course.title) || req.body.courseTitle);

      // Final Assessment rule: the certificate unlocks only after the exam is passed.
      const unlock = await completionQr.examUnlock(req.faUserId, courseId);
      if (!unlock) {
        fail(403, 'EXAM_NOT_PASSED', 'Pass the Final Assessment to unlock your certificate');
      }
      if (unlock.source === 'passed') {
        fail(409, 'CERT_PENDING', 'Your certificate is being prepared. Please try again in a minute.');
      }
      if (unlock.source === 'exam') {
        // one student + one course = one certificate number: reuse the exam certificate
        const cert = unlock.certificate;
        const verifyUrl = certificateService.verifyUrlFor(cert);
        return {
          certNo: cert.certNo,
          issuedAt: cert.issuedAt,
          studentName: cert.studentName,
          verifyUrl,
          qrDataUrl: await completionQr.qrDataUrl(verifyUrl),
        };
      }
      // unlock.source === 'existing' -> falls through and returns the existing completion certificate
    }
    const profile = await config.getStudentProfile(req.faUserId);
    const studentName = clean((profile && profile.name) || req.body.studentName);
    if (!studentName || !courseTitle) {
      fail(400, 'BAD_REQUEST', 'Student name and course title are required');
    }

    return completionQr.issueOrGet({
      studentId: req.faUserId,
      courseId: certificateId,
      studentName,
      courseTitle,
    });
  }),

  /**
   * GET /api/certificates/unlock-status?courseIds=a,b,c  (student)
   * -> { [courseId]: { unlocked, source } }  used by the Certificates page.
   */
  unlockStatus: handle(async (req) => {
    const ids = String(req.query.courseIds || '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => /^[a-f0-9]{24}$/i.test(v))
      .slice(0, 100);
    const out = {};
    await Promise.all(
      ids.map(async (id) => {
        const unlock = await completionQr.examUnlock(req.faUserId, id);
        const cert = unlock && unlock.source === 'exam' ? unlock.certificate : null;
        out[id] = {
          unlocked: Boolean(unlock),
          source: unlock ? unlock.source : null,
          level: cert ? cert.level : null,
          levelName: cert ? `Level ${cert.level}` : null,
        };
      })
    );
    return out;
  }),

  /** POST /api/certificates/verify/:certNo/hash  { sha256 }  (PUBLIC) */
  compareHash: handle(async (req) => {
    const sha = String((req.body && req.body.sha256) || '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha)) return { found: true, match: false, error: 'bad hash' };
    return certificateService.compareHash(String(req.params.certNo).toUpperCase(), sha);
  }),

  /** POST /api/certificates/verify/:certNo/file  (raw application/pdf body; PUBLIC) */
  compareFile: handle(async (req) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return { found: true, match: false, error: 'no file' };
    const sha = crypto.createHash('sha256').update(req.body).digest('hex');
    return certificateService.compareHash(String(req.params.certNo).toUpperCase(), sha);
  }),

  /** GET /api/certificates/:certNo/download  (owner student or admin) */
  download: async (req, res) => {
    try {
      const cert = await Certificate.findOne({ certNo: String(req.params.certNo).toUpperCase() }).lean();
      if (!cert) return res.status(404).json({ message: 'Certificate not found' });
      if (!req.faAdminId && String(cert.studentId) !== String(req.faUserId)) return res.status(403).json({ message: 'Not your certificate' });
      if (!req.faAdminId && cert.status === 'revoked') return res.status(410).json({ message: 'This certificate has been revoked' });
      const pdf = await loadPdf(cert);
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${req.query.inline ? 'inline' : 'attachment'}; filename="${cert.certNo}.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Certificate-Sha256': cert.pdfSha256,
      });
      return res.send(pdf);
    } catch (e) {
      console.error('[finalAssessment] download', e);
      return res.status(500).json({ message: 'Could not load the certificate' });
    }
  },

  /** GET /api/certificates/mine  (student) */
  mine: handle(async (req) => {
    const list = await Certificate.find({ studentId: req.faUserId, status: { $ne: 'superseded' } })
      .select('certNo courseId courseTitle level levelName score issuedAt status signature')
      .sort({ issuedAt: -1 })
      .lean();
    return list.map((c) => ({ ...c, signature: undefined, verifyUrl: certificateService.verifyUrlFor(c) }));
  }),
};
