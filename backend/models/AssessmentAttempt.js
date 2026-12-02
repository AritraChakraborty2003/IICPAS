import mongoose from "mongoose";
const { Schema, model } = mongoose;

// One student self-assessment test. The questions are a snapshot (answers
// included) so grading never depends on the bank changing later. Answers are
// only sent to the student after the test is submitted.
const AttemptQuestionSchema = new Schema(
  {
    type: { type: String, enum: ["mcq", "truefalse", "order"], required: true },
    question: { type: String, required: true },
    options: { type: [String], default: undefined }, // mcq, in the order shown
    answer: { type: Schema.Types.Mixed }, // mcq: option index; truefalse: boolean
    steps: { type: [{ id: String, text: String }], default: undefined }, // order: correct order
    displaySteps: { type: [{ id: String, text: String }], default: undefined }, // order: shuffled
    explanation: { type: String, default: "" },
    key: { type: String, default: "" },
    response: { type: Schema.Types.Mixed, default: null },
    correct: { type: Boolean, default: false },
  },
  { _id: false }
);

const AssessmentAttemptSchema = new Schema(
  {
    student: { type: Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    topic: { type: Schema.Types.ObjectId, ref: "Topic", default: null },
    scopeTitle: { type: String, default: "All topics" },
    requestedCount: { type: Number, default: 10 },
    status: {
      type: String,
      enum: ["generating", "ready", "failed", "submitted"],
      default: "generating",
    },
    source: { type: String, enum: ["ai", "bank"], default: "ai" },
    error: { type: String, default: "" },
    questions: { type: [AttemptQuestionSchema], default: [] },
    score: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    submittedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default model("AssessmentAttempt", AssessmentAttemptSchema);
