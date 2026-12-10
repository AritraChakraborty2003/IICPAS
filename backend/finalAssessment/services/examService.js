/**
 * Final Assessment exam engine: eligibility, start, save answer, proctor
 * events, submit (manual / timer / server expiry), result.
 *
 * Timer is enforced on the SERVER: startedAt / expiresAt are stored; writes
 * after expiresAt + graceSeconds are rejected and the attempt is finalised
 * with whatever was saved in time.
 */
'use strict';
const config = require('../config/finalAssessment.config');
const ExamAttempt = require('../models/ExamAttempt');
const Certificate = require('../models/Certificate');
const { checkCompletion } = require('./completionService');
const { loadCoursePool, examRules } = require('./bankService');
const { pickUniquePaper } = require('./questionPicker');
const { scoreAttempt } = require('./scoring');
const { recordAssessmentMarks } = require('./marksHook');
const certificateService = require('./certificateService');
const { shuffle } = require('../utils/random');

const E = () => config.exam;
const SUBMITTED = ['submitted', 'expired_submitted'];

class ExamError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/* ------------------------------------------------------------------ */
/* Eligibility + per-level status                                       */
/* ------------------------------------------------------------------ */

async function levelStatus(studentId, courseId) {
  const attempts = await ExamAttempt.find({ studentId, courseId, status: { $in: SUBMITTED } })
    .select('level attemptNo submittedAt result.passed result.percent')
    .sort({ submittedAt: -1 })
    .lean();
  const now = Date.now();
  return Object.keys(E().levels).map((k) => {
    const level = Number(k);
    const mine = attempts.filter((a) => a.level === level);
    const max = E().maxAttemptsPerLevel[level] || 1;
    const passed = mine.some((a) => a.result && a.result.passed);
    const last = mine[0];
    let cooldownUntil = null;
    if (last && !(last.result && last.result.passed) && E().cooldownMinutesAfterFail > 0) {
      const until = new Date(new Date(last.submittedAt).getTime() + E().cooldownMinutesAfterFail * 60000);
      if (until.getTime() > now) cooldownUntil = until;
    }
    const best = mine.reduce((m, a) => Math.max(m, (a.result && a.result.percent) || 0), 0);
    let blockedReason = null;
    if (passed && !E().allowRetakeAfterPass) blockedReason = 'already_passed';
    else if (mine.length >= max) blockedReason = 'no_attempts_left';
    else if (cooldownUntil) blockedReason = 'cooldown';
    return {
      level,
      label: E().levels[level].label,
      mix: E().levels[level].mix,
      attemptsUsed: mine.length,
      maxAttempts: max,
      attemptsLeft: Math.max(0, max - mine.length),
      passed,
      bestPercent: mine.length ? best : null,
      cooldownUntil,
      canStart: !blockedReason,
      blockedReason,
    };
  });
}

async function getEligibility(studentId, courseId) {
  const completion = await checkCompletion(studentId, courseId);
  // Questions per exam and time come from the course's Final Assessment settings
  const rules = await examRules(courseId).catch(() => ({ questionsPerAttempt: E().questionsPerAttempt, durationMinutes: E().durationMinutes }));
  const base = {
    courseId,
    courseTitle: completion.course ? completion.course.title : null,
    eligible: !!completion.complete,
    completionPercent: completion.percent,
    missing: completion.missing,
    rules: {
      questions: rules.questionsPerAttempt,
      durationMinutes: rules.durationMinutes,
      passPercent: E().passPercent,
      negativeMarkPerWrong: E().negativeMarkPerWrong,
      cooldownMinutesAfterFail: E().cooldownMinutesAfterFail,
    },
  };
  if (!base.eligible) return base;
  const [levels, active, cert] = await Promise.all([
    levelStatus(studentId, courseId),
    ExamAttempt.findOne({ studentId, courseId, status: 'in_progress' }).select('_id level expiresAt').lean(),
    Certificate.findOne({ studentId, courseId, status: 'valid' }).sort({ level: -1 }).lean(),
  ]);
  return {
    ...base,
    levels,
    activeAttempt: active && new Date(active.expiresAt).getTime() + E().graceSeconds * 1000 > Date.now() ? { attemptId: String(active._id), level: active.level, expiresAt: active.expiresAt } : null,
    certificate: cert ? { certNo: cert.certNo, level: cert.level, levelName: cert.levelName, score: cert.score, issuedAt: cert.issuedAt, verifyUrl: certificateService.verifyUrlFor(cert) } : null,
  };
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

function sanitize(attempt, profileName) {
  return {
    attemptId: String(attempt._id),
    courseId: attempt.courseId,
    courseTitle: attempt.courseTitle,
    level: attempt.level,
    levelLabel: (E().levels[attempt.level] || {}).label,
    status: attempt.status,
    candidateName: profileName || undefined,
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    serverNow: new Date(),
    // Each attempt keeps the time it was started with
    durationSeconds: Math.round((new Date(attempt.expiresAt).getTime() - new Date(attempt.startedAt).getTime()) / 1000),
    proctoring: E().proctoring,
    tabSwitchCount: attempt.tabSwitchCount || 0,
    // NO correctKey / explanation / difficulty here
    questions: attempt.questions.map((q, i) => ({
      qIndex: i,
      section: q.chapterTitle || '',
      text: q.text,
      options: q.options.map((o) => ({ key: o.key, text: o.text })),
    })),
    responses: (attempt.responses || []).map((r) => ({
      qIndex: r.qIndex,
      selectedKey: r.selectedKey,
      markedForReview: r.markedForReview,
      visited: r.visited,
    })),
  };
}

async function startAttempt(studentId, courseId, level, client = {}) {
  level = Number(level);
  if (!E().levels[level]) throw new ExamError(400, 'BAD_LEVEL', 'Choose Level 1, 2 or 3');

  // 1) resume an active attempt (or close an expired one)
  const active = await ExamAttempt.findOne({ studentId, courseId, status: 'in_progress' });
  if (active) {
    if (await finalizeIfExpired(active)) {
      // fall through: the old attempt is now closed
    } else if (active.level === level) {
      const profile = await config.getStudentProfile(studentId).catch(() => null);
      return { resumed: true, attempt: sanitize(active, profile && profile.name) };
    } else {
      throw new ExamError(409, 'ACTIVE_ATTEMPT', `You already have a Level ${active.level} attempt running. Finish it first.`, { attemptId: String(active._id), level: active.level });
    }
  }

  // 2) eligibility + attempt rules
  const elig = await getEligibility(studentId, courseId);
  if (!elig.eligible) throw new ExamError(403, 'NOT_ELIGIBLE', 'Complete the whole course to unlock the Final Assessment.', { missing: elig.missing });
  const ls = elig.levels.find((l) => l.level === level);
  if (!ls.canStart) {
    const msg = {
      already_passed: 'You have already passed this level.',
      no_attempts_left: 'No attempts left for this level.',
      cooldown: `Please wait until ${new Date(ls.cooldownUntil).toISOString()} before the next attempt.`,
    }[ls.blockedReason];
    throw new ExamError(403, ls.blockedReason.toUpperCase(), msg, { cooldownUntil: ls.cooldownUntil });
  }

  // 3) pick questions
  const data = await loadCoursePool(courseId);
  const rules = (data && data.rules) || { questionsPerAttempt: E().questionsPerAttempt, durationMinutes: E().durationMinutes };
  if (!data || data.pool.length < rules.questionsPerAttempt) {
    throw new ExamError(503, 'POOL_TOO_SMALL', 'The question bank for this course is not ready yet. Please contact IICPA support.');
  }
  let excludeIds = [];
  if (E().avoidLastAttemptQuestions) {
    const last = await ExamAttempt.findOne({ studentId, courseId, status: { $in: SUBMITTED } })
      .sort({ submittedAt: -1 })
      .select('questions.questionId')
      .lean();
    if (last) excludeIds = last.questions.map((q) => q.questionId);
  }
  // Random questions, random order; the SET must be new for this course, so
  // students sitting at the same time never share an identical paper
  const { picked, stats, paperHash } = await pickUniquePaper(
    {
      pool: data.pool,
      count: rules.questionsPerAttempt,
      mix: E().levels[level].mix,
      fallbackOrder: E().fallbackOrder,
      excludeIds,
    },
    async (hash) => !!(await ExamAttempt.exists({ courseId, paperHash: hash }))
  );

  // 4) shuffle options per question; remember where the right one went
  const questions = picked.map((q) => {
    const order = shuffle(q.options.map((text, i) => ({ text, orig: i })));
    return {
      questionId: q.id,
      topicId: q.topicId,
      chapterId: q.chapterId,
      chapterTitle: q.chapterTitle,
      difficulty: q.difficulty,
      text: q.text,
      options: order.map((o, key) => ({ key, text: o.text })),
      correctKey: order.findIndex((o) => o.orig === q.correctIndex),
      explanation: q.explanation,
    };
  });

  const now = new Date();
  const attemptNo = (ls.attemptsUsed || 0) + 1;
  let attempt;
  try {
    attempt = await ExamAttempt.create({
      studentId,
      courseId,
      courseTitle: data.course.title,
      level,
      attemptNo,
      paperHash,
      status: 'in_progress',
      startedAt: now,
      expiresAt: new Date(now.getTime() + rules.durationMinutes * 60000),
      questions,
      responses: questions.map((_, i) => ({ qIndex: i, selectedKey: null, markedForReview: false, visited: i === 0 })),
      client: { ip: client.ip, userAgent: String(client.userAgent || '').slice(0, 300) },
    });
  } catch (e) {
    if (e && e.code === 11000) {
      // double click / two tabs: return the attempt that won the race
      const again = await ExamAttempt.findOne({ studentId, courseId, status: 'in_progress' });
      if (again) return { resumed: true, attempt: sanitize(again) };
    }
    throw e;
  }
  if (process.env.NODE_ENV !== 'production') console.log('[finalAssessment] picker stats', JSON.stringify(stats));
  const profile = await config.getStudentProfile(studentId).catch(() => null);
  return { resumed: false, attempt: sanitize(attempt, profile && profile.name) };
}

/* ------------------------------------------------------------------ */
/* Load / save / events                                                 */
/* ------------------------------------------------------------------ */

async function loadOwned(attemptId, studentId, projection) {
  if (!/^[a-f0-9]{24}$/i.test(String(attemptId))) throw new ExamError(404, 'NOT_FOUND', 'Attempt not found');
  const q = ExamAttempt.findOne({ _id: attemptId, studentId });
  if (projection) q.select(projection);
  const a = await q;
  if (!a) throw new ExamError(404, 'NOT_FOUND', 'Attempt not found');
  return a;
}

const isLate = (attempt, at = Date.now()) => at > new Date(attempt.expiresAt).getTime() + E().graceSeconds * 1000;

async function getAttempt(attemptId, studentId) {
  const a = await loadOwned(attemptId, studentId);
  if (a.status === 'in_progress' && (await finalizeIfExpired(a))) {
    return { status: 'submitted', attemptId: String(a._id) };
  }
  if (a.status !== 'in_progress') return { status: 'submitted', attemptId: String(a._id) };
  const profile = await config.getStudentProfile(studentId).catch(() => null);
  return sanitize(a, profile && profile.name);
}

/**
 * Save one answer atomically. Rejected (409 TIME_OVER) after expiry + grace.
 * body: { qIndex, selectedKey (0-3 or null), markedForReview, visited }
 */
async function saveAnswer(attemptId, studentId, body) {
  const qIndex = Number(body.qIndex);
  const sel = body.selectedKey === null || body.selectedKey === undefined || body.selectedKey === '' ? null : Number(body.selectedKey);
  const a = await loadOwned(attemptId, studentId, 'status expiresAt questions.options.key');
  if (a.status !== 'in_progress') throw new ExamError(409, 'ALREADY_SUBMITTED', 'This attempt is already submitted.');
  if (!Number.isInteger(qIndex) || qIndex < 0 || qIndex >= a.questions.length) throw new ExamError(400, 'BAD_INDEX', 'Invalid question');
  if (sel !== null && !a.questions[qIndex].options.some((o) => o.key === sel)) throw new ExamError(400, 'BAD_OPTION', 'Invalid option');

  const now = new Date();
  const res = await ExamAttempt.updateOne(
    { _id: a._id, studentId, status: 'in_progress', expiresAt: { $gte: new Date(now.getTime() - E().graceSeconds * 1000) } },
    {
      $set: {
        [`responses.${qIndex}.selectedKey`]: sel,
        [`responses.${qIndex}.markedForReview`]: !!body.markedForReview,
        [`responses.${qIndex}.visited`]: true,
        [`responses.${qIndex}.savedAt`]: now,
      },
    }
  );
  if (!res.matchedCount) {
    await ExamAttempt.updateOne({ _id: a._id }, { $inc: { lateWritesRejected: 1 } });
    const full = await ExamAttempt.findById(a._id);
    await finalizeIfExpired(full);
    throw new ExamError(409, 'TIME_OVER', 'Time is over. Your saved answers have been submitted.');
  }
  return { ok: true, savedAt: now, serverNow: now };
}

/** Mark a question visited without changing its answer (palette status). */
async function markVisited(attemptId, studentId, qIndex) {
  const a = await loadOwned(attemptId, studentId, 'status expiresAt');
  if (a.status !== 'in_progress' || isLate(a)) return { ok: false };
  await ExamAttempt.updateOne({ _id: a._id, status: 'in_progress' }, { $set: { [`responses.${Number(qIndex)}.visited`]: true } });
  return { ok: true };
}

const EVENT_TYPES = ['tab_switch', 'fullscreen_exit', 'copy_attempt', 'right_click', 'devtools_key', 'window_blur'];

async function logEvent(attemptId, studentId, { type, meta }) {
  if (!EVENT_TYPES.includes(type)) throw new ExamError(400, 'BAD_EVENT', 'Unknown event');
  const a = await loadOwned(attemptId, studentId, 'status expiresAt tabSwitchCount');
  if (a.status !== 'in_progress') return { ok: false, status: a.status };
  const update = { $push: { proctorEvents: { $each: [{ type, at: new Date(), meta: meta && typeof meta === 'object' ? meta : undefined }], $slice: -500 } } };
  if (type === 'tab_switch') update.$inc = { tabSwitchCount: 1 };
  const after = await ExamAttempt.findOneAndUpdate({ _id: a._id, status: 'in_progress' }, update, { new: true }).select('tabSwitchCount');
  const count = after ? after.tabSwitchCount : a.tabSwitchCount;
  const limit = E().proctoring.autoSubmitAfterTabSwitches;
  if (type === 'tab_switch' && limit && count >= limit) {
    const result = await submitAttempt(attemptId, studentId, { reason: 'tab_switch_limit' });
    return { ok: true, tabSwitchCount: count, autoSubmitted: true, result };
  }
  return { ok: true, tabSwitchCount: count, limit: limit || null };
}

/* ------------------------------------------------------------------ */
/* Submit + finalise                                                    */
/* ------------------------------------------------------------------ */

/**
 * Submit. body.responses (optional) = last unsaved answers; applied ONLY if in time.
 * reason: 'manual' | 'timer' | 'tab_switch_limit'
 */
async function submitAttempt(attemptId, studentId, body = {}) {
  const a = await loadOwned(attemptId, studentId, 'status expiresAt questions.options.key');
  if (SUBMITTED.includes(a.status)) return getResult(attemptId, studentId);

  const late = isLate(a);
  if (!late && Array.isArray(body.responses)) {
    const $set = {};
    body.responses.forEach((r) => {
      const i = Number(r.qIndex);
      if (!Number.isInteger(i) || i < 0 || i >= a.questions.length) return;
      const sel = r.selectedKey === null || r.selectedKey === undefined ? null : Number(r.selectedKey);
      if (sel !== null && !a.questions[i].options.some((o) => o.key === sel)) return;
      $set[`responses.${i}.selectedKey`] = sel;
      $set[`responses.${i}.markedForReview`] = !!r.markedForReview;
      $set[`responses.${i}.visited`] = true;
    });
    if (Object.keys($set).length) await ExamAttempt.updateOne({ _id: a._id, status: 'in_progress' }, { $set });
  }
  const reason = late ? 'server_expiry' : ['manual', 'timer', 'tab_switch_limit'].includes(body.reason) ? body.reason : 'manual';
  await finalize(a._id, reason);
  return getResult(attemptId, studentId);
}

/** If the attempt is past expiry + grace, finalise it. Returns true if it did. */
async function finalizeIfExpired(attempt) {
  if (!attempt || attempt.status !== 'in_progress' || !isLate(attempt)) return false;
  await finalize(attempt._id, 'server_expiry');
  return true;
}

/** Score and close an attempt exactly once (atomic status transition). */
async function finalize(attemptId, reason) {
  const locked = await ExamAttempt.findOneAndUpdate(
    { _id: attemptId, status: 'in_progress' },
    { $set: { status: 'submitting' } },
    { new: true }
  ).select('+questions.correctKey +questions.explanation');
  if (!locked) return null; // someone else finalised it

  const submittedAt = new Date(Math.min(Date.now(), new Date(locked.expiresAt).getTime()));
  const { result } = scoreAttempt(
    locked.questions,
    locked.responses,
    { passPercent: E().passPercent, marksPerCorrect: E().marksPerCorrect, negativeMarkPerWrong: E().negativeMarkPerWrong },
    { startedAt: locked.startedAt, submittedAt, durationMinutes: (new Date(locked.expiresAt).getTime() - new Date(locked.startedAt).getTime()) / 60000 }
  );
  locked.status = reason === 'server_expiry' ? 'expired_submitted' : 'submitted';
  locked.submittedAt = submittedAt;
  locked.autoSubmitted = reason !== 'manual';
  locked.submitReason = reason;
  locked.result = result;
  await locked.save();

  await recordAssessmentMarks(locked.studentId, locked.courseId, locked);
  if (result.passed) {
    try {
      const cert = await certificateService.issueForAttempt(locked);
      if (cert) await ExamAttempt.updateOne({ _id: locked._id }, { $set: { certificateNo: cert.certNo } });
    } catch (e) {
      // the result is safe; getResult() retries certificate issue on next view
      console.error('[finalAssessment] certificate issue failed:', e.message);
    }
  }
  return locked;
}

/* ------------------------------------------------------------------ */
/* Result                                                               */
/* ------------------------------------------------------------------ */

async function getResult(attemptId, studentId) {
  let a = await loadOwned(attemptId, studentId);
  if (a.status === 'in_progress') {
    if (!(await finalizeIfExpired(a))) throw new ExamError(409, 'IN_PROGRESS', 'This attempt is still running.');
    a = await loadOwned(attemptId, studentId);
  }
  if (a.status === 'submitting') throw new ExamError(409, 'SUBMITTING', 'Your answers are being checked. Refresh in a moment.');

  // self-heal: passed but the certificate step failed earlier
  if (a.result && a.result.passed && !a.certificateNo) {
    try {
      const cert = await certificateService.issueForAttempt(a);
      if (cert) {
        a.certificateNo = cert.certNo;
        await ExamAttempt.updateOne({ _id: a._id }, { $set: { certificateNo: cert.certNo } });
      }
    } catch (e) {
      console.error('[finalAssessment] certificate retry failed:', e.message);
    }
  }

  let certificate = null;
  if (a.certificateNo) {
    const c = await Certificate.findOne({ certNo: a.certificateNo }).lean();
    if (c) certificate = { certNo: c.certNo, status: c.status, levelName: c.levelName, issuedAt: c.issuedAt, emailStatus: c.email.status, verifyUrl: certificateService.verifyUrlFor(c) };
  } else if (a.result && a.result.passed) {
    const c = await Certificate.findOne({ studentId, courseId: a.courseId, status: 'valid' }).sort({ level: -1 }).lean();
    if (c) certificate = { certNo: c.certNo, status: c.status, levelName: c.levelName, issuedAt: c.issuedAt, emailStatus: c.email.status, verifyUrl: certificateService.verifyUrlFor(c), note: 'You already hold a certificate at this or a higher level.' };
  }

  let review;
  if (E().showAnswerReviewAfterSubmit) {
    const full = await ExamAttempt.findById(a._id).select('+questions.correctKey +questions.explanation').lean();
    const byIdx = new Map(full.responses.map((r) => [r.qIndex, r]));
    review = full.questions.map((q, i) => ({
      qIndex: i,
      section: q.chapterTitle,
      text: q.text,
      options: q.options,
      selectedKey: byIdx.has(i) ? byIdx.get(i).selectedKey : null,
      correctKey: q.correctKey,
      explanation: q.explanation || '',
    }));
  }

  return {
    attemptId: String(a._id),
    courseId: a.courseId,
    courseTitle: a.courseTitle,
    level: a.level,
    levelLabel: (E().levels[a.level] || {}).label,
    attemptNo: a.attemptNo,
    status: a.status,
    startedAt: a.startedAt,
    submittedAt: a.submittedAt,
    autoSubmitted: a.autoSubmitted,
    submitReason: a.submitReason,
    tabSwitchCount: a.tabSwitchCount,
    result: a.result,
    certificate,
    levels: await levelStatus(studentId, a.courseId),
    review,
  };
}

/* ------------------------------------------------------------------ */
/* Background sweeper: closes abandoned attempts (browser closed)       */
/* ------------------------------------------------------------------ */

let sweeper = null;
function startExpirySweeper(intervalMs = 60000) {
  if (sweeper) return sweeper;
  sweeper = setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - E().graceSeconds * 1000);
      const stale = await ExamAttempt.find({ status: 'in_progress', expiresAt: { $lt: cutoff } }).select('_id').limit(200).lean();
      for (const s of stale) await finalize(s._id, 'server_expiry');
      // attempts stuck in "submitting" (server crashed mid-way) -> back to in_progress so they get re-finalised
      const stuck = await ExamAttempt.find({ status: 'submitting', updatedAt: { $lt: new Date(Date.now() - 5 * 60000) } }).select('_id').limit(50).lean();
      for (const s of stuck) {
        try {
          await ExamAttempt.updateOne({ _id: s._id, status: 'submitting' }, { $set: { status: 'in_progress' } });
          await finalize(s._id, 'server_expiry');
        } catch (err) {
          console.error('[finalAssessment] could not recover attempt', String(s._id), err.message);
        }
      }
    } catch (e) {
      console.error('[finalAssessment] sweeper', e.message);
    }
  }, intervalMs);
  if (sweeper.unref) sweeper.unref();
  return sweeper;
}

module.exports = {
  ExamError,
  getEligibility,
  levelStatus,
  startAttempt,
  getAttempt,
  saveAnswer,
  markVisited,
  logEvent,
  submitAttempt,
  getResult,
  finalize,
  finalizeIfExpired,
  startExpirySweeper,
  sanitize,
};
