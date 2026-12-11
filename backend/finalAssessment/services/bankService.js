/**
 * Reads the course structure and the MCQ banks, and builds the question pool
 * for the Final Assessment. Order of preference:
 *   1) the course's own Final Assessment bank (fa_question_banks, one per course,
 *      built once for the WHOLE course from Course Management),
 *   2) an older "Final Assessment" chapter's topic banks,
 *   3) every topic's MCQ bank. Your bank documents are READ ONLY;
 * difficulty tags come from the fa_question_meta collection (or the heuristic).
 */
'use strict';
const crypto = require('crypto');
const config = require('../config/finalAssessment.config');
const QuestionMeta = require('../models/QuestionMeta');
const { scoreQuestion } = require('./difficultyHeuristic');
const { resolveAnswerIndex } = require('./scoring');

const cache = new Map(); // key -> { at, value }
function cached(key, ttlSec, loader) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlSec * 1000) return hit.value;
  const value = loader().catch((e) => {
    cache.delete(key);
    throw e;
  });
  cache.set(key, { at: Date.now(), value });
  return value;
}
function clearCache() {
  cache.clear();
}

const textHash = (s) => crypto.createHash('sha1').update(String(s || '')).digest('hex');

/** Course + chapters/topics that count for the exam and for completion. */
async function loadCourseStructure(courseId) {
  return cached(`course:${courseId}`, 120, async () => {
    const course = await config.loadCourse(courseId);
    if (!course) return null;
    const excluded = config.course.excludeChapterTitlePatterns || [];
    const wantStatus = config.course.requiredTopicPublishStatus;
    // Topics inside the "Final Assessment" chapter hold the dedicated exam question bank
    const examPattern = config.course.examBankChapterPattern || /final\s*assessment/i;
    const examTopics = (course.chapters || [])
      .filter((ch) => examPattern.test(ch.title || ''))
      .flatMap((ch) => (ch.topics || []).map((t) => ({ _id: String(t._id), title: t.title, chapterId: String(ch._id), chapterTitle: ch.title })));
    const chapters = (course.chapters || [])
      .filter((ch) => !excluded.some((re) => re.test(ch.title || '')))
      .map((ch) => ({
        _id: String(ch._id),
        title: ch.title,
        topics: (ch.topics || [])
          .filter((t) => !wantStatus || t.publishStatus === undefined || t.publishStatus === wantStatus)
          .map((t) => ({ _id: String(t._id), title: t.title })),
      }))
      .filter((ch) => ch.topics.length);
    const requiredTopicIds = chapters.flatMap((ch) => ch.topics.map((t) => t._id));
    return { _id: String(course._id), title: course.title, chapters, requiredTopicIds, examTopics };
  });
}

/** Raw bank questions for one topic: [{_id, question, options[], answer, explanation}] */
async function loadTopicBank(topicId) {
  return cached(`bank:${topicId}`, config.bank.cacheSeconds, async () => {
    if (config.bank.source === 'mongo') {
      const { modelName, topicIdField, questionsField } = config.bank.mongo;
      const Bank = config.getModel(modelName);
      const doc = await Bank.findOne({ [topicIdField]: topicId }).lean();
      return (doc && doc[questionsField]) || [];
    }
    const url = `${config.apiBaseUrl.replace(/\/+$/, '')}/ai-course/mcq-bank/${encodeURIComponent(topicId)}?questions=1`;
    const headers = { Accept: 'application/json' };
    if (config.bank.httpToken) headers.Authorization = `Bearer ${config.bank.httpToken}`;
    const res = await fetch(url, { headers });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Bank fetch failed for topic ${topicId}: HTTP ${res.status}`);
    const json = await res.json();
    return (json && json.bank && json.bank.questions) || [];
  });
}

/** The course's Final Assessment bank document (read only), or null. */
async function loadCourseBankDoc(courseId) {
  return cached(`coursebankdoc:${courseId}`, config.bank.cacheSeconds, async () => {
    if (config.loadCourseBankDoc) return (await config.loadCourseBankDoc(courseId)) || null;
    const mongoose = require('mongoose');
    if (!mongoose.connection || !mongoose.connection.db) return [];
    let id = courseId;
    try {
      id = new mongoose.Types.ObjectId(String(courseId));
    } catch (_) {
      return [];
    }
    const doc = await mongoose.connection.db
      .collection(config.bank.courseBankCollection || 'fa_question_banks')
      .findOne({ course: id }, { projection: { questions: 1, shuffleCount: 1, durationMinutes: 1 } });
    return doc || null;
  });
}

/** The course bank's questions (or the test hook). */
async function loadCourseExamBank(courseId) {
  if (config.loadCourseExamBank) return (await config.loadCourseExamBank(courseId)) || [];
  const doc = await loadCourseBankDoc(courseId);
  return (doc && doc.questions) || [];
}

/**
 * Exam rules for a course: the admin's settings in the course's Final
 * Assessment window (questions per exam, minutes), else the defaults.
 */
async function examRules(courseId) {
  let doc = null;
  try {
    doc = config.loadCourseExamBank && !config.loadCourseBankDoc ? null : await loadCourseBankDoc(courseId);
  } catch (_) {
    doc = null;
  }
  const n = Number(doc && doc.shuffleCount);
  const m = Number(doc && doc.durationMinutes);
  return {
    questionsPerAttempt: Number.isInteger(n) && n >= 5 && n <= 100 ? n : config.exam.questionsPerAttempt,
    durationMinutes: Number.isInteger(m) && m >= 5 && m <= 300 ? m : config.exam.durationMinutes,
  };
}

/**
 * Build the exam pool for a course.
 * @returns {{course, pool:Array, skipped:Array}}
 */
async function loadCoursePool(courseId) {
  const course = await loadCourseStructure(courseId);
  if (!course) return null;
  // 1) The course's whole-course Final Assessment bank (300-500 questions), used
  //    when it holds at least one full paper of valid questions.
  const rules = await examRules(course._id);
  const courseBank = await loadCourseExamBank(course._id);
  if (courseBank.length) {
    const own = await buildPool(
      [{ _id: 'final-assessment', title: 'Final Assessment', topics: [{ _id: `course:${course._id}`, title: 'Final Assessment' }] }],
      { [`course:${course._id}`]: courseBank }
    );
    if (own.pool.length >= rules.questionsPerAttempt) {
      return { course, pool: own.pool, skipped: own.skipped, source: 'course_final_bank', rules };
    }
  }
  // 2) Older setup: a "Final Assessment" chapter whose topics hold the bank
  if (course.examTopics && course.examTopics.length) {
    const dedicated = await buildPool([{ _id: 'final-assessment', title: 'Final Assessment', topics: course.examTopics }]);
    if (dedicated.pool.length >= rules.questionsPerAttempt) {
      return { course, pool: dedicated.pool, skipped: dedicated.skipped, source: 'final_assessment_bank', rules };
    }
  }
  // 3) Otherwise: every topic's MCQ bank across the course chapters
  const all = await buildPool(course.chapters);
  return { course, pool: all.pool, skipped: all.skipped, source: 'topic_banks', rules };
}

async function buildPool(chapters, preloaded = {}) {
  const pool = [];
  const skipped = [];
  for (const ch of chapters) {
    for (const t of ch.topics) {
      const questions = preloaded[t._id] || (await loadTopicBank(t._id));
      for (const q of questions) {
        const options = (q.options || []).map((o) => (typeof o === 'string' ? o : o && (o.text || o.option || '')));
        const correctIndex = resolveAnswerIndex(options, q.answer);
        if (!q.question || options.length < 2 || options.some((o) => !String(o).trim()) || correctIndex < 0) {
          skipped.push({ id: String(q._id), topicId: t._id, reason: correctIndex < 0 ? 'answer does not match any option' : 'incomplete question' });
          continue;
        }
        pool.push({
          id: String(q._id),
          topicId: t._id,
          chapterId: t.chapterId || ch._id,
          chapterTitle: t.chapterId ? t.title : ch.title,
          text: String(q.question),
          options,
          correctIndex,
          explanation: q.explanation || '',
          difficulty: null,
        });
      }
    }
  }
  // difficulty: stored tag first, otherwise the heuristic on the fly
  const metas = await QuestionMeta.find({ questionId: { $in: pool.map((q) => q.id) } })
    .select('questionId difficulty excluded')
    .lean();
  const metaById = new Map(metas.map((m) => [m.questionId, m]));
  const finalPool = [];
  for (const q of pool) {
    const m = metaById.get(q.id);
    if (m && m.excluded) {
      skipped.push({ id: q.id, topicId: q.topicId, reason: 'excluded by admin' });
      continue;
    }
    q.difficulty = (m && m.difficulty) || scoreQuestion({ question: q.text, options: q.options }).difficulty;
    finalPool.push(q);
  }
  return { pool: finalPool, skipped };
}

module.exports = { loadCourseStructure, loadTopicBank, loadCourseExamBank, loadCourseBankDoc, examRules, loadCoursePool, clearCache, textHash };
