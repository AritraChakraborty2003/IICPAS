/**
 * ExamAttempt: one row per Final Assessment attempt.
 * Correct answers live in questions[].correctKey with select:false, so they
 * are never returned by a normal query (and never sent to the browser).
 */
'use strict';
const mongoose = require('mongoose');

const { Schema } = mongoose;

const AttemptQuestionSchema = new Schema(
  {
    questionId: { type: String, required: true }, // bank question _id
    topicId: { type: String, required: true },
    chapterId: { type: String, required: true },
    chapterTitle: String,
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
    text: { type: String, required: true },
    // Options in the order DISPLAYED to this student (shuffled per attempt).
    options: [{ key: Number, text: String, _id: false }],
    correctKey: { type: Number, select: false }, // displayed index of the right option
    explanation: { type: String, select: false },
  },
  { _id: false }
);

const ResponseSchema = new Schema(
  {
    qIndex: { type: Number, required: true },
    selectedKey: { type: Number, default: null }, // null = not answered
    markedForReview: { type: Boolean, default: false },
    visited: { type: Boolean, default: false },
    savedAt: Date,
  },
  { _id: false }
);

const ProctorEventSchema = new Schema(
  {
    type: { type: String, enum: ['tab_switch', 'fullscreen_exit', 'copy_attempt', 'right_click', 'devtools_key', 'window_blur'] },
    at: { type: Date, default: Date.now },
    meta: Schema.Types.Mixed,
  },
  { _id: false }
);

const ExamAttemptSchema = new Schema(
  {
    studentId: { type: String, required: true, index: true },
    courseId: { type: String, required: true, index: true },
    courseTitle: String,
    level: { type: Number, enum: [1, 2, 3], required: true },
    attemptNo: { type: Number, required: true }, // per student+course+level
    // Fingerprint of this paper's question SET; no two students in a course get the same set
    paperHash: { type: String, index: true },
    status: { type: String, enum: ['in_progress', 'submitting', 'submitted', 'expired_submitted', 'void'], default: 'in_progress', index: true },

    startedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    submittedAt: Date,
    autoSubmitted: { type: Boolean, default: false },
    submitReason: { type: String, enum: ['manual', 'timer', 'server_expiry', 'tab_switch_limit', null], default: null },

    questions: { type: [AttemptQuestionSchema], required: true },
    responses: { type: [ResponseSchema], default: [] },
    proctorEvents: { type: [ProctorEventSchema], default: [] },
    tabSwitchCount: { type: Number, default: 0 },
    lateWritesRejected: { type: Number, default: 0 },

    // Results (filled on submit)
    result: {
      total: Number,
      attempted: Number,
      correct: Number,
      wrong: Number,
      unanswered: Number,
      score: Number,
      maxScore: Number,
      percent: Number,
      passed: Boolean,
      passPercent: Number,
      timeTakenSeconds: Number,
      byDifficulty: Schema.Types.Mixed,
      byChapter: Schema.Types.Mixed,
    },
    certificateNo: { type: String, default: null },
    client: { ip: String, userAgent: String },
  },
  { timestamps: true, collection: 'fa_exam_attempts' }
);

// Only one in-progress attempt per student per course.
ExamAttemptSchema.index(
  { studentId: 1, courseId: 1 },
  { unique: true, partialFilterExpression: { status: 'in_progress' }, name: 'one_active_attempt' }
);
ExamAttemptSchema.index({ studentId: 1, courseId: 1, level: 1, createdAt: -1 });

module.exports = mongoose.models.FaExamAttempt || mongoose.model('FaExamAttempt', ExamAttemptSchema);
