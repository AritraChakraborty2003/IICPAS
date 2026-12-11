import mongoose from "mongoose";
const { Schema, model } = mongoose;

// One Final Assessment question bank per COURSE (not per chapter or topic).
// Built once from every chapter of the course (AI or typed/pasted by staff);
// each student's exam draws its own random paper from it.
const QuestionSchema = new Schema({
  question: { type: String, required: true },
  options: [{ type: String, required: true }],
  answer: { type: String, required: true }, // text of the correct option
  explanation: { type: String, default: "" },
});

const FinalAssessmentBankSchema = new Schema(
  {
    course: { type: Schema.Types.ObjectId, ref: "Course", required: true, unique: true },
    questions: [QuestionSchema],
    // Exam settings for this course, set by admin in the Final Assessment window
    shuffleCount: { type: Number, default: 30, min: 5, max: 100 }, // questions in each exam paper
    durationMinutes: { type: Number, default: 30, min: 5, max: 300 }, // time allowed for each exam
    // Chapters the last AI generation drew from, with question counts
    generatedFrom: [{ _id: false, chapterId: String, title: String, count: Number }],
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: "fa_question_banks" }
);

const FinalAssessmentBank = model("FinalAssessmentBank", FinalAssessmentBankSchema);
export default FinalAssessmentBank;
