/**
 * IICPA Final Assessment + Certificate system: THE ONE CONFIG FILE.
 * ------------------------------------------------------------------
 * Everything that depends on YOUR existing project (model names, field
 * names, how course progress is stored, how a student is looked up, where
 * the certificate template lives) is in this file. Search for "TODO(dev)".
 *
 * Rules for this file:
 *  - No heavy work at load time. Mongoose models are looked up lazily inside
 *    functions, so unit tests can require this file without a database.
 *  - Secrets come only from environment variables (see .env.example).
 */
'use strict';

const path = require('path');

const env = (key, fallback) =>
  process.env[key] !== undefined && process.env[key] !== '' ? process.env[key] : fallback;
const envBool = (key, fallback) => {
  const v = env(key, undefined);
  if (v === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
};
const envInt = (key, fallback) => {
  const v = parseInt(env(key, ''), 10);
  return Number.isFinite(v) ? v : fallback;
};

/** Lazily fetch a registered Mongoose model by name (throws a clear error if missing). */
function getModel(name) {
  // eslint-disable-next-line global-require
  const mongoose = require('mongoose');
  if (mongoose.models[name]) return mongoose.models[name];
  throw new Error(
    `[finalAssessment.config] Mongoose model "${name}" is not registered. ` +
      'Require your model file before mounting the Final Assessment routes, ' +
      'or fix the model name in backend/config/finalAssessment.config.js.'
  );
}

const config = {
  /* ------------------------------------------------------------------ */
  /* 1. General                                                           */
  /* ------------------------------------------------------------------ */
  siteBaseUrl: env('SITE_BASE_URL', 'https://www.iicpa.in'), // used in QR + emails
  apiBaseUrl: env('API_BASE_URL', 'https://api.iicpa.in/api'),
  cdnBaseUrl: env('CDN_BASE_URL', 'https://cdn.iicpa.in'),
  instituteName: 'IICPA Private Limited', // legal name shown on the verify page and in emails
  instituteShortName: 'IICPA',
  timezone: 'Asia/Kolkata',

  /* ------------------------------------------------------------------ */
  /* 2. Exam rules                                                        */
  /* ------------------------------------------------------------------ */
  exam: {
    questionsPerAttempt: envInt('FA_QUESTIONS_PER_ATTEMPT', 30),
    durationMinutes: envInt('FA_DURATION_MINUTES', 30),
    // Network grace: answers arriving up to this many seconds after expiry
    // are still accepted (slow mobile networks). Anything later is rejected.
    graceSeconds: envInt('FA_GRACE_SECONDS', 10),
    passPercent: envInt('FA_PASS_PERCENT', 60),
    negativeMarkPerWrong: 0, // e.g. 0.25 for bank-exam style negative marking
    marksPerCorrect: 1,

    // Difficulty mix per level. Values are fractions (must add up to 1).
    // "medium" may be omitted. Edit freely.
    levels: {
      1: { label: 'Level 1', mix: { easy: 0.7, medium: 0, hard: 0.3 } },
      2: { label: 'Level 2', mix: { easy: 0.4, medium: 0.3, hard: 0.3 } },
      3: { label: 'Level 3', mix: { easy: 0.2, medium: 0.4, hard: 0.4 } },
    },
    // When a difficulty bucket runs short, borrow from these buckets in order.
    fallbackOrder: {
      easy: ['medium', 'hard'],
      medium: ['easy', 'hard'],
      hard: ['medium', 'easy'],
    },

    maxAttemptsPerLevel: { 1: 3, 2: 3, 3: 3 },
    cooldownMinutesAfterFail: envInt('FA_COOLDOWN_MINUTES', 60), // wait before next attempt (same level) after a fail
    allowRetakeAfterPass: false, // once a level is passed, block that level

    avoidLastAttemptQuestions: true, // prefer questions not shown in the student's previous attempt
    minQuestionsRequired: 30, // refuse to start if the bank pool is smaller than this

    // Anti-cheat policy sent to the browser (the server also logs every event).
    proctoring: {
      blockCopyAndRightClick: true,
      warnOnTabSwitch: true,
      autoSubmitAfterTabSwitches: null, // e.g. 5 -> auto-submit on the 5th switch; null = only warn & log
      requireFullscreenPrompt: true,
    },
    showAnswerReviewAfterSubmit: true, // correct answers + explanations shown only AFTER submission
  },

  /* ------------------------------------------------------------------ */
  /* 3. Course structure + question banks                                 */
  /* ------------------------------------------------------------------ */
  course: {
    // TODO(dev): your Course model name (Mongoose). Observed shape:
    // { _id, title, chapters:[{ _id, title, topics:[{ _id, title, publishStatus }] }] }
    modelName: env('FA_COURSE_MODEL', 'Course'),

    // Chapters whose titles match these patterns are NOT used for questions and
    // are not required for completion (the Final Assessment chapter itself, etc.)
    excludeChapterTitlePatterns: [/final\s*assessment/i, /certificat/i],
    // Only topics with this publishStatus count (null = all topics).
    requiredTopicPublishStatus: 'published',

    // Short code used in certificate numbers, per course id. Fallback: first
    // letters of the course title.
    certificateCodeByCourseId: {
      '6a3f7871aeca25bb17a4fd1e': 'VAT',
    },
  },

  bank: {
    // 'http'  -> read banks through your existing endpoint
    //            GET {apiBaseUrl}/ai-course/mcq-bank/:topicId?questions=1
    // 'mongo' -> read banks directly from your MCQ bank collection (faster;
    //            fill modelName + field paths below)
    // 'mongo' reads the portal's own MCQ banks (Quiz collection, one per topic).
    // 'http' would need an admin token: the /api/ai-course routes require admin login.
    source: env('FA_BANK_SOURCE', 'mongo'),
    httpToken: env('FA_BANK_API_TOKEN', ''), // service token if the bank endpoint needs auth
    cacheSeconds: 600,
    mongo: {
      modelName: env('FA_BANK_MODEL', 'Quiz'), // portal MCQ bank model (models/Content/Quiz.js)
      topicIdField: env('FA_BANK_TOPIC_FIELD', 'topic'),
      questionsField: env('FA_BANK_QUESTIONS_FIELD', 'questions'), // [{_id, question, options, answer (option text), explanation}]
    },
  },

  /**
   * Load the course structure. Return
   * { _id, title, chapters:[{ _id, title, topics:[{ _id, title, publishStatus }] }] }
   */
  async loadCourse(courseId) {
    const Course = getModel(config.course.modelName);
    const course = await Course.findById(courseId)
      .populate({
        path: 'chapters',
        select: 'title topics order status',
        populate: { path: 'topics', select: 'title publishStatus' },
      })
      .lean();
    return course || null;
  },

  /* ------------------------------------------------------------------ */
  /* 4. Students + authentication                                         */
  /* ------------------------------------------------------------------ */
  student: {
    modelName: env('FA_USER_MODEL', 'Student'),
    nameFields: ['name', 'fullName', 'firstName'],
    emailField: 'email',
  },

  /** Return { _id, name, email } for a student. */
  async getStudentProfile(studentId) {
    const User = getModel(config.student.modelName);
    const u = await User.findById(studentId).lean();
    if (!u) return null;
    let name = '';
    for (const f of config.student.nameFields) {
      if (u[f]) {
        name = f === 'firstName' ? `${u.firstName} ${u.lastName || ''}`.trim() : String(u[f]);
        break;
      }
    }
    return { _id: String(u._id), name: name || 'Student', email: u[config.student.emailField] || '' };
  },

  auth: {
    // The default middleware (backend/middleware/faAuth.js) verifies a Bearer JWT
    // with this secret. TODO(dev): better: plug in YOUR existing middlewares in
    // faAuth.js (one line each) and ignore these settings.
    jwtSecret: env('JWT_SECRET', ''),
    adminJwtSecret: env('ADMIN_JWT_SECRET', env('JWT_SECRET', '')),
    idClaims: ['id', '_id', 'userId', 'sub'],
    adminRoleClaim: 'role',
    adminRoleValues: ['admin', 'superadmin', 'super_admin'],
  },

  /* ------------------------------------------------------------------ */
  /* 5. Course completion rule (when does the button appear?)             */
  /* ------------------------------------------------------------------ */
  completion: {
    // 'custom'   -> use isCourseComplete() below wired to YOUR progress model (production)
    // 'fallback' -> use the FaCourseProgress collection created by seedTestStudent.js (local testing)
    source: env('FA_COMPLETION_SOURCE', 'custom'),
    requireCaseStudies: false,
    requireAssignments: true,
    // DEV ONLY: makes every student eligible. Never set in production.
    // Ignored on the live site (NODE_ENV=production) even if set by mistake.
    devForceEligible: envBool('FA_DEV_FORCE_ELIGIBLE', false) && process.env.NODE_ENV !== 'production',
  },

  /**
   * Return the ids (strings) of topics the student has completed in a course.
   * TODO(dev): wire this to your progress storage. Examples:
   *   - Progress.findOne({ user: studentId, course: courseId }).completedTopics
   *   - Enrollment.findOne(...).progress.topics.filter(t => t.completed)
   */
  async getCompletedTopicIds(studentId, courseId) {
    if (config.completion.source === 'fallback') {
      const P = require('../models/FaCourseProgress'); // eslint-disable-line global-require
      const doc = await P.findOne({ studentId, courseId }).lean();
      return (doc && doc.completedTopicIds.map(String)) || [];
    }
    const Progress = getModel(env('FA_PROGRESS_MODEL', 'DigitalHubChapterProgress'));
    const records = await Progress.find({ studentId, courseId })
      .select('topicCompletion')
      .lean();
    return records.flatMap((record) => (record.topicCompletion || []).map(String));
  },

  /**
   * Case studies / assignments status. Return { required, done } counts.
   * TODO(dev): wire to your Case Study / Assignment submission models.
   */
  async getCaseStudyAndAssignmentStatus(studentId, courseId) {
    if (config.completion.source === 'fallback') {
      const P = require('../models/FaCourseProgress'); // eslint-disable-line global-require
      const doc = await P.findOne({ studentId, courseId }).lean();
      return {
        caseStudies: { required: doc ? doc.caseStudiesRequired : 0, done: doc ? doc.caseStudiesDone : 0 },
        assignments: { required: doc ? doc.assignmentsRequired : 0, done: doc ? doc.assignmentsDone : 0 },
      };
    }
    const course = await config.loadCourse(courseId);
    if (!course) return { caseStudies: { required: 0, done: 0 }, assignments: { required: 0, done: 0 } };

    const chapterIds = (course.chapters || [])
      .filter((chapter) => !config.course.excludeChapterTitlePatterns.some((pattern) => pattern.test(chapter.title || '')))
      .map((chapter) => chapter._id);
    const Assignment = getModel(env('FA_ASSIGNMENT_MODEL', 'Assignment'));
    const Progress = getModel(env('FA_PROGRESS_MODEL', 'DigitalHubChapterProgress'));
    const [assignments, records] = await Promise.all([
      Assignment.find({ chapterId: { $in: chapterIds }, isActive: true }).select('_id').lean(),
      Progress.find({ studentId, courseId }).select('assignmentCompletion').lean(),
    ]);
    const completed = new Set(records.flatMap((record) => (record.assignmentCompletion || []).map(String)));
    const done = assignments.reduce((count, assignment) => count + (completed.has(String(assignment._id)) ? 1 : 0), 0);
    return {
      caseStudies: { required: 0, done: 0 },
      assignments: { required: assignments.length, done },
    };
  },

  /**
   * THE completion rule. Return { complete: boolean, percent, missing: [strings] }.
   * `requiredTopicIds` = published topics of the course outside excluded chapters.
   */
  async isCourseComplete({ studentId, courseId, requiredTopicIds }) {
    if (config.completion.devForceEligible) return { complete: true, percent: 100, missing: [] };
    const done = new Set(await config.getCompletedTopicIds(studentId, courseId));
    const missingTopics = requiredTopicIds.filter((id) => !done.has(String(id)));
    const missing = [];
    if (missingTopics.length) missing.push(`${missingTopics.length} topic(s) not completed`);
    const cs = await config.getCaseStudyAndAssignmentStatus(studentId, courseId);
    if (config.completion.requireCaseStudies && cs.caseStudies.done < cs.caseStudies.required) {
      missing.push(`${cs.caseStudies.required - cs.caseStudies.done} case study(ies) pending`);
    }
    if (config.completion.requireAssignments && cs.assignments.done < cs.assignments.required) {
      missing.push(`${cs.assignments.required - cs.assignments.done} assignment(s) pending`);
    }
    const totalUnits = requiredTopicIds.length + cs.caseStudies.required + cs.assignments.required;
    const doneUnits =
      requiredTopicIds.length - missingTopics.length +
      Math.min(cs.caseStudies.done, cs.caseStudies.required) +
      Math.min(cs.assignments.done, cs.assignments.required);
    const percent = totalUnits ? Math.round((doneUnits / totalUnits) * 100) : 0;
    return { complete: missing.length === 0 && totalUnits > 0, percent, missing };
  },

  /* ------------------------------------------------------------------ */
  /* 6. Certificates                                                      */
  /* ------------------------------------------------------------------ */
  certificate: {
    signingSecret: env('CERT_SIGNING_SECRET', ''), // REQUIRED in production (min 32 chars)
    numberFormat: '{PREFIX}-{CODE}-{YEAR}-{SEQ}', // -> IICPA-VAT-2026-000123
    prefix: 'IICPA',
    seqDigits: 6,
    // 'upgrade' -> a pass at a HIGHER level than the current certificate issues
    //              a new certificate and marks the old one "superseded".
    // 'first'   -> only the first pass ever issues a certificate.
    policy: env('CERT_POLICY', 'upgrade'),
    levelNames: { 1: 'Level 1', 2: 'Level 2', 3: 'Level 3' }, // exam levels (course level is Executive / Professional)

    // Approved artwork from the four-page certificate pack. Keep each design unchanged.
    templatePath: env('CERT_TEMPLATE_PATH', path.join(__dirname, '..', 'assets', 'course-completion-certificate.jpg')),
    templatePathByType: {
      course: path.join(__dirname, '..', 'assets', 'course-completion-certificate.jpg'),
      'cca-level-1': path.join(__dirname, '..', 'assets', 'cca-level-1-certificate.jpg'),
      'cca-level-2': path.join(__dirname, '..', 'assets', 'cca-level-2-certificate.jpg'),
      'cca-level-1-and-2': path.join(__dirname, '..', 'assets', 'cca-level-1-and-2-certificate.jpg'),
    },
    templatePathByCourseId: {},
    layoutByCourseId: {},
    layoutByType: {
      course: {
        studentPrompt: { x: 0.5, y: 0.398, size: 16, align: 'center', color: '#475569', font: 'body', text: 'This is to certify that' },
        studentName: { x: 0.5, y: 0.469, size: 21, align: 'center', color: '#0b2a5b', font: 'nameBold', maxWidth: 0.7 },
        courseTitle: { x: 0.472, y: 0.513, size: 10, align: 'left', color: '#111111', font: 'body', maxWidth: 0.155 },
        qr: { x: 0.87, y: 0.0612, sizeFraction: 0.0668, whitePatch: true },
      },
      'cca-level-1': {
        studentPrompt: null,
        studentName: { x: 0.415, y: 0.432, size: 16, align: 'center', color: '#8b5a16', font: 'nameBold', maxWidth: 0.115 },
        courseTitle: null,
        levelAndScore: null,
        issueDate: null,
        certificateNo: null,
        qr: { x: 0.8621, y: 0.1007, sizeFraction: 0.0668, whitePatch: true },
      },
      'cca-level-2': {
        studentPrompt: null,
        studentName: { x: 0.402, y: 0.486, size: 16, align: 'center', color: '#8b5a16', font: 'nameBold', maxWidth: 0.105 },
        courseTitle: null,
        levelAndScore: null,
        issueDate: null,
        certificateNo: null,
        qr: { x: 0.8224, y: 0.0882, sizeFraction: 0.0811, whitePatch: true },
      },
      'cca-level-1-and-2': {
        studentPrompt: null,
        studentName: { x: 0.402, y: 0.486, size: 16, align: 'center', color: '#8b5a16', font: 'nameBold', maxWidth: 0.105 },
        courseTitle: null,
        levelAndScore: null,
        issueDate: null,
        certificateNo: null,
        qr: { x: 0.8224, y: 0.0882, sizeFraction: 0.0811, whitePatch: true },
      },
    },
    // If the template is an image, the page is created at this size (points). A4 landscape = 842 x 595.
    imagePageSize: { width: 842, height: 595 },
    // Optional TTF/OTF font for names with non-Latin characters (needs @pdf-lib/fontkit).
    nameFontPath: env('CERT_NAME_FONT_PATH', ''),
    bodyFontPath: env('CERT_BODY_FONT_PATH', ''),

    // FIELD POSITIONS. x / y are FRACTIONS of page width / height measured
    // from the TOP-LEFT corner (0.5 = middle). Run scripts/calibrateCertificate.js
    // to print a grid on your template and read the numbers off it.
    // align: 'center' | 'left' | 'right'. size in points. color hex.
    layout: {
      studentPrompt: { x: 0.5, y: 0.398, size: 16, align: 'center', color: '#475569', font: 'body', text: 'This is to certify that' },
      studentName: { x: 0.5, y: 0.469, size: 21, align: 'center', color: '#0b2a5b', font: 'nameBold', maxWidth: 0.7 },
      courseTitle: { x: 0.472, y: 0.513, size: 10, align: 'left', color: '#111111', font: 'body', maxWidth: 0.155 },
      qr: { x: 0.87, y: 0.0612, sizeFraction: 0.0668, whitePatch: true },
      levelAndScore: null,
      issueDate: null,
      certificateNo: null,
      qrCaption: null,
      initialsSeal: null,
      signatories: [],
      microText: null,
      guilloche: null,
      watermark: null,
    },

    // Where generated PDFs are stored: 'mongo' (CertificateFile collection, works
    // with several servers) or 'disk' (CERT_STORAGE_DIR). TODO(dev): or plug a CDN upload into services/certificateStorage.js
    storage: env('CERT_STORAGE', 'mongo'),
    storageDir: env('CERT_STORAGE_DIR', path.join(__dirname, '..', 'storage', 'certificates')),
    verifyPath: '/verify', // public page in Next.js: /verify/<certNo>?s=<signature>
  },

  /* ------------------------------------------------------------------ */
  /* 7. Email                                                             */
  /* ------------------------------------------------------------------ */
  // If no SMTP_* settings are given, the certificate mail uses the same Gmail
  // account as the rest of the portal (EMAIL_USER / EMAIL_PASS), so it works on
  // the live server without extra settings.
  mail: {
    host: env('SMTP_HOST', process.env.EMAIL_USER ? 'smtp.gmail.com' : ''),
    port: envInt('SMTP_PORT', process.env.SMTP_HOST ? 587 : 465),
    secure: envBool('SMTP_SECURE', !process.env.SMTP_HOST), // true for port 465
    user: env('SMTP_USER', process.env.EMAIL_USER || ''),
    pass: env('SMTP_PASS', process.env.EMAIL_PASS || ''),
    // Gmail only sends "from" the signed-in account, so default to it.
    from: env(
      'MAIL_FROM',
      process.env.EMAIL_USER && !process.env.SMTP_HOST
        ? `IICPA Private Limited <${process.env.EMAIL_USER}>`
        : 'IICPA Certificates <certificates@iicpa.in>'
    ),
    replyTo: env('MAIL_REPLY_TO', ''),
    bcc: env('MAIL_BCC', ''), // optional office copy
    maxAttempts: 4,
    retryDelaysSeconds: [0, 30, 120, 600], // in-process retries; scripts/retryFailedEmails.js handles the rest
    disabled: envBool('MAIL_DISABLED', false), // true -> log only (local testing)
  },

  /* ------------------------------------------------------------------ */
  /* 8. Marks hook                                                        */
  /* ------------------------------------------------------------------ */
  /**
   * Called after every submitted attempt. Default: nothing extra (the attempt is
   * already stored in fa_exam_attempts). TODO(dev): link to your marks model,
   * e.g. Marks.updateOne({student, course}, {$set:{finalAssessment:{...}}}, {upsert:true})
   */
  async onAttemptRecorded(/* { studentId, courseId, attempt } */) {
    return null;
  },
};

module.exports = config;
module.exports.getModel = getModel;
