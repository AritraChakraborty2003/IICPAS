/**
 * recordAssessmentMarks(studentId, courseId, attempt)
 * Called once per submitted attempt. The attempt itself is already saved in
 * fa_exam_attempts (that IS the default marks record). This hook forwards it
 * to your existing marks/assessment model via config.onAttemptRecorded().
 * TODO(dev): implement config.onAttemptRecorded to update your marks model.
 */
'use strict';
const config = require('../config/finalAssessment.config');

async function recordAssessmentMarks(studentId, courseId, attempt) {
  const summary = {
    attemptId: String(attempt._id),
    level: attempt.level,
    attemptNo: attempt.attemptNo,
    percent: attempt.result.percent,
    score: attempt.result.score,
    maxScore: attempt.result.maxScore,
    passed: attempt.result.passed,
    submittedAt: attempt.submittedAt,
  };
  try {
    await config.onAttemptRecorded({ studentId, courseId, attempt, summary });
  } catch (e) {
    // Never fail the student's submission because of the marks hook.
    console.error('[finalAssessment] recordAssessmentMarks hook failed:', e.message);
  }
  return summary;
}

module.exports = { recordAssessmentMarks };
