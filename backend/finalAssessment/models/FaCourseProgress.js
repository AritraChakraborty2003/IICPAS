/**
 * LOCAL TESTING ONLY: a tiny progress store used when
 * FA_COMPLETION_SOURCE=fallback (see config.completion). In production your
 * own progress model is used via config.getCompletedTopicIds().
 */
'use strict';
const mongoose = require('mongoose');

const FaCourseProgressSchema = new mongoose.Schema(
  {
    studentId: { type: String, required: true },
    courseId: { type: String, required: true },
    completedTopicIds: { type: [String], default: [] },
    caseStudiesRequired: { type: Number, default: 0 },
    caseStudiesDone: { type: Number, default: 0 },
    assignmentsRequired: { type: Number, default: 0 },
    assignmentsDone: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'fa_course_progress_test' }
);
FaCourseProgressSchema.index({ studentId: 1, courseId: 1 }, { unique: true });

module.exports = mongoose.models.FaCourseProgress || mongoose.model('FaCourseProgress', FaCourseProgressSchema);
