/**
 * QuestionMeta: difficulty tags for bank questions, kept in a SEPARATE
 * collection so your existing MCQ bank documents are never modified.
 * Written by scripts/tagDifficulty.js; editable by admins later.
 */
'use strict';
const mongoose = require('mongoose');

const QuestionMetaSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true, unique: true },
    topicId: { type: String, required: true, index: true },
    courseId: { type: String, index: true },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
    heuristicScore: Number,
    reasons: [String],
    method: { type: String, enum: ['heuristic', 'llm', 'manual'], default: 'heuristic' },
    llmModel: String,
    textHash: String, // sha1 of question text, to detect later edits in the bank
    taggedAt: { type: Date, default: Date.now },
    excluded: { type: Boolean, default: false }, // admin can exclude a faulty question from the final exam
  },
  { timestamps: true, collection: 'fa_question_meta' }
);

module.exports = mongoose.models.FaQuestionMeta || mongoose.model('FaQuestionMeta', QuestionMetaSchema);
