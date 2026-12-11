'use strict';
const { scoreAttempt, resolveAnswerIndex } = require('../services/scoring');

const qs = Array.from({ length: 10 }, (_, i) => ({ correctKey: i % 4, difficulty: i < 5 ? 'easy' : 'hard', chapterId: `c${i % 2}`, chapterTitle: `Chapter ${i % 2}` }));

describe('scoreAttempt', () => {
  test('counts correct / wrong / unanswered and pass mark', () => {
    const responses = qs.map((q, i) => ({ qIndex: i, selectedKey: i < 6 ? q.correctKey : i < 8 ? (q.correctKey + 1) % 4 : null }));
    const { result } = scoreAttempt(qs, responses, { passPercent: 60 });
    expect(result).toMatchObject({ total: 10, correct: 6, wrong: 2, unanswered: 2, percent: 60, passed: true });
    expect(result.byDifficulty.easy).toEqual({ total: 5, correct: 5 });
  });

  test('59.99% fails, negative marking floors at 0', () => {
    const { result } = scoreAttempt(qs, [{ qIndex: 0, selectedKey: 3 }], { passPercent: 60, negativeMarkPerWrong: 0.25 });
    expect(result.score).toBe(0);
    expect(result.passed).toBe(false);
  });

  test('time taken is capped at the exam duration', () => {
    const { result } = scoreAttempt(qs, [], { passPercent: 60 }, { startedAt: new Date(0), submittedAt: new Date(3600 * 1000), durationMinutes: 30 });
    expect(result.timeTakenSeconds).toBe(1800);
  });
});

describe('resolveAnswerIndex', () => {
  const opts = ['5%', '0%', 'Exempt', 'Out of scope'];
  test('exact text', () => expect(resolveAnswerIndex(opts, 'Exempt')).toBe(2));
  test('case / spacing / trailing dot', () => expect(resolveAnswerIndex(opts, ' out of  scope. ')).toBe(3));
  test('letter answers', () => expect(resolveAnswerIndex(opts, 'B')).toBe(1));
  test('unknown -> -1', () => expect(resolveAnswerIndex(opts, '12%')).toBe(-1));
});
