import mongoose from "mongoose";
const { Schema, model } = mongoose;

// Saved AI questions for student self-assessment tests. One bank per course
// scope: topic = null is the "All topics" bank, otherwise one topic's bank.
// Tests add new AI questions until the bank is full (BANK_LIMIT in
// assessmentService); after that tests are drawn from the bank, with no AI call.
const BankQuestionSchema = new Schema(
  {
    type: { type: String, enum: ["mcq", "truefalse", "order"], required: true },
    question: { type: String, required: true },
    options: { type: [String], default: undefined }, // mcq
    answer: { type: Schema.Types.Mixed }, // mcq: correct option index; truefalse: boolean
    steps: { type: [String], default: undefined }, // order: steps in the correct order
    explanation: { type: String, default: "" },
    key: { type: String, required: true }, // normalised question text, for de-duplication
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const AssessmentQuestionBankSchema = new Schema(
  {
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    topic: { type: Schema.Types.ObjectId, ref: "Topic", default: null },
    questions: { type: [BankQuestionSchema], default: [] },
  },
  { timestamps: true }
);

AssessmentQuestionBankSchema.index({ course: 1, topic: 1 }, { unique: true });

export default model("AssessmentQuestionBank", AssessmentQuestionBankSchema);
