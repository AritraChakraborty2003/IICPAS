/* The exam uses the dedicated "Final Assessment" bank when it holds a full paper; otherwise all topic banks. */
const config = require('../config/finalAssessment.config');

jest.mock('../models/QuestionMeta', () => ({
  find: () => ({ select: () => ({ lean: async () => [] }) }),
}));

const mkQuestions = (prefix, n) =>
  Array.from({ length: n }, (_, i) => ({
    _id: `${prefix}${i}`,
    question: `${prefix} question number ${i}?`,
    options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
    answer: 'Beta',
  }));

let banks = {};
beforeEach(() => {
  jest.resetModules();
});

function setup(faCount) {
  banks = { t1: mkQuestions('topic', 12), t2: mkQuestions('other', 12), fa1: mkQuestions('exam', faCount) };
  const cfg = require('../config/finalAssessment.config');
  cfg.bank.source = 'mongo';
  cfg.loadCourse = async () => ({
    _id: 'c1',
    title: 'Demo Course',
    chapters: [
      { _id: 'ch1', title: 'Chapter One', topics: [{ _id: 't1', title: 'T1', publishStatus: 'published' }] },
      { _id: 'ch2', title: 'Chapter Two', topics: [{ _id: 't2', title: 'T2', publishStatus: 'published' }] },
      { _id: 'chfa', title: 'Final Assessment', topics: [{ _id: 'fa1', title: 'MCQ test & Certification' }] },
    ],
  });
  cfg.getModel = () => ({ findOne: (q) => ({ lean: async () => ({ questions: banks[String(q.topic)] || [] }) }) });
  return require('../services/bankService');
}

test('dedicated Final Assessment bank (40 questions) is used on its own', async () => {
  const { loadCoursePool } = setup(40);
  const data = await loadCoursePool('c1');
  expect(data.source).toBe('final_assessment_bank');
  expect(data.pool).toHaveLength(40);
  expect(data.pool.every((q) => q.id.startsWith('exam'))).toBe(true);
  expect(data.pool[0].chapterTitle).toBe('MCQ test & Certification');
});

test('a dedicated bank smaller than one paper falls back to the topic banks', async () => {
  const { loadCoursePool } = setup(10);
  const data = await loadCoursePool('c1');
  expect(data.source).toBe('topic_banks');
  expect(data.pool).toHaveLength(24);
  expect(data.pool.some((q) => q.id.startsWith('exam'))).toBe(false);
});

test('the Final Assessment chapter never counts towards course completion', async () => {
  const { loadCourseStructure } = setup(40);
  const course = await loadCourseStructure('c1');
  expect(course.requiredTopicIds).toEqual(['t1', 't2']);
  expect(config.exam.questionsPerAttempt).toBe(30);
});

test('the course-level Final Assessment bank is used first, and each student gets a different paper', async () => {
  const { loadCoursePool } = setup(40);
  const cfg = require('../config/finalAssessment.config');
  cfg.loadCourseExamBank = async () => mkQuestions('course', 300);
  const data = await loadCoursePool('c1');
  expect(data.source).toBe('course_final_bank');
  expect(data.pool).toHaveLength(300);
  const { pickQuestions } = require('../services/questionPicker');
  const papers = Array.from({ length: 20 }, () => pickQuestions({ pool: data.pool, count: 30, mix: { easy: 1, medium: 1, hard: 1 } }));
  {
    const ids = papers.map((p) => (p.picked || p).map((q) => q.id).sort().join(','));
    expect(new Set(ids).size).toBe(20); // 20 students at the same time: 20 different papers
    expect((papers[0].picked || papers[0]).length).toBe(30);
  }
  delete cfg.loadCourseExamBank;
});

test('a course bank with fewer than 30 questions is not used on its own', async () => {
  const { loadCoursePool } = setup(40);
  const cfg = require('../config/finalAssessment.config');
  cfg.loadCourseExamBank = async () => mkQuestions('course', 12);
  const data = await loadCoursePool('c1');
  expect(data.source).toBe('final_assessment_bank');
  delete cfg.loadCourseExamBank;
});

test("the course's own settings (questions per exam, minutes) are used", async () => {
  const { loadCoursePool } = setup(40);
  const cfg = require('../config/finalAssessment.config');
  cfg.loadCourseBankDoc = async () => ({ questions: mkQuestions('course', 300), shuffleCount: 50, durationMinutes: 45 });
  const data = await loadCoursePool('c1');
  expect(data.source).toBe('course_final_bank');
  expect(data.rules).toEqual({ questionsPerAttempt: 50, durationMinutes: 45 });
  delete cfg.loadCourseBankDoc;
});

test('a course bank with fewer questions than its own per-exam setting is not used', async () => {
  const { loadCoursePool } = setup(40);
  const cfg = require('../config/finalAssessment.config');
  cfg.loadCourseBankDoc = async () => ({ questions: mkQuestions('course', 40), shuffleCount: 60, durationMinutes: 30 });
  const data = await loadCoursePool('c1');
  expect(data.source).not.toBe('course_final_bank');
  delete cfg.loadCourseBankDoc;
});

test('no settings saved: defaults of 30 questions and 30 minutes', async () => {
  const { examRules } = setup(40);
  const cfg = require('../config/finalAssessment.config');
  cfg.loadCourseBankDoc = async () => null;
  expect(await examRules('c1')).toEqual({ questionsPerAttempt: 30, durationMinutes: 30 });
  delete cfg.loadCourseBankDoc;
});
