/**
 * Server-side scoring (pure function, unit-tested).
 * The browser never sees correctKey before submission.
 */
'use strict';

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * @param {Array<{correctKey:number,difficulty:string,chapterId:string,chapterTitle?:string}>} questions
 * @param {Array<{qIndex:number,selectedKey:number|null}>} responses
 * @param {{passPercent:number, marksPerCorrect?:number, negativeMarkPerWrong?:number}} rules
 * @param {{startedAt:Date, submittedAt:Date, durationMinutes:number}} [timing]
 */
function scoreAttempt(questions, responses, rules, timing) {
  const perCorrect = rules.marksPerCorrect == null ? 1 : rules.marksPerCorrect;
  const perWrong = rules.negativeMarkPerWrong || 0;
  const byIndex = new Map((responses || []).map((r) => [r.qIndex, r]));
  let correct = 0;
  let wrong = 0;
  const byDifficulty = {};
  const byChapter = {};
  const perQuestion = questions.map((q, i) => {
    const r = byIndex.get(i);
    const sel = r && r.selectedKey !== null && r.selectedKey !== undefined ? Number(r.selectedKey) : null;
    const isCorrect = sel !== null && sel === Number(q.correctKey);
    if (sel !== null) {
      if (isCorrect) correct += 1;
      else wrong += 1;
    }
    const d = q.difficulty || 'medium';
    byDifficulty[d] = byDifficulty[d] || { total: 0, correct: 0 };
    byDifficulty[d].total += 1;
    if (isCorrect) byDifficulty[d].correct += 1;
    const c = q.chapterTitle || q.chapterId || 'Other';
    byChapter[c] = byChapter[c] || { total: 0, correct: 0 };
    byChapter[c].total += 1;
    if (isCorrect) byChapter[c].correct += 1;
    return { qIndex: i, selectedKey: sel, correctKey: q.correctKey, isCorrect };
  });

  const total = questions.length;
  const maxScore = total * perCorrect;
  const score = Math.max(0, round2(correct * perCorrect - wrong * perWrong));
  const percent = maxScore ? round2((score / maxScore) * 100) : 0;
  let timeTakenSeconds = null;
  if (timing && timing.startedAt && timing.submittedAt) {
    const raw = Math.round((new Date(timing.submittedAt) - new Date(timing.startedAt)) / 1000);
    timeTakenSeconds = Math.max(0, Math.min(raw, (timing.durationMinutes || 0) * 60 || raw));
  }
  return {
    result: {
      total,
      attempted: correct + wrong,
      correct,
      wrong,
      unanswered: total - correct - wrong,
      score,
      maxScore,
      percent,
      passed: percent >= rules.passPercent,
      passPercent: rules.passPercent,
      timeTakenSeconds,
      byDifficulty,
      byChapter,
    },
    perQuestion,
  };
}

/** Map a bank "answer" (text of correct option, or a letter) to an option index. */
function resolveAnswerIndex(options, answer) {
  if (answer === undefined || answer === null) return -1;
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim();
  const a = norm(answer);
  let idx = options.findIndex((o) => String(o).trim() === String(answer).trim());
  if (idx >= 0) return idx;
  idx = options.findIndex((o) => norm(o) === a);
  if (idx >= 0) return idx;
  const letter = a.match(/^(?:option\s*)?\(?([a-d])\)?$/i); // "B", "option b", "(c)"
  if (letter) return 'abcd'.indexOf(letter[1].toLowerCase());
  if (/^[0-3]$/.test(a)) return Number(a);
  // "B. Some text" style answers
  const prefixed = a.match(/^\(?([a-d])[).:-]\s*(.+)$/i);
  if (prefixed) {
    idx = options.findIndex((o) => norm(o) === prefixed[2]);
    if (idx >= 0) return idx;
  }
  return -1;
}

module.exports = { scoreAttempt, resolveAnswerIndex };
