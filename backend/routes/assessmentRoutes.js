// Student self-assessment tests: /api/assessments (student login required)
import { Router } from "express";
import mongoose from "mongoose";
import isStudent from "../middleware/isStudent.js";
import Course from "../models/Content/Course.js";
import AssessmentAttempt from "../models/AssessmentAttempt.js";
import {
  QUESTION_COUNTS,
  getCourseOutline,
  publicAttempt,
  startAttempt,
  submitAttempt,
} from "../services/ai/assessmentService.js";

const router = Router();
router.use(isStudent);

const validId = (id) => mongoose.Types.ObjectId.isValid(String(id || ""));

// Courses a test can be taken for
router.get("/courses", async (req, res) => {
  try {
    const courses = await Course.find({ status: "Active", "chapters.0": { $exists: true } })
      .select("title category level image dashboardImage position")
      .sort({ position: 1, title: 1 })
      .lean();
    res.json({ success: true, courses, questionCounts: QUESTION_COUNTS });
  } catch (err) {
    console.error("Assessment courses error:", err);
    res.status(500).json({ message: "Failed to load courses" });
  }
});

// Chapters and topics of a course, for the "Start Test" topic picker
router.get("/courses/:courseId/topics", async (req, res) => {
  try {
    if (!validId(req.params.courseId)) return res.status(400).json({ message: "Invalid course" });
    const outline = await getCourseOutline(req.params.courseId);
    if (!outline) return res.status(404).json({ message: "Course not found" });
    res.json({ success: true, chapters: outline.chapters.filter((ch) => ch.topics.length) });
  } catch (err) {
    console.error("Assessment topics error:", err);
    res.status(500).json({ message: "Failed to load topics" });
  }
});

// Start a test: { courseId, topicId (omit or null for all topics), count }
router.post("/start", async (req, res) => {
  try {
    const { courseId } = req.body || {};
    const topicId = req.body?.topicId || null;
    const count = Number(req.body?.count);
    if (!validId(courseId)) return res.status(400).json({ message: "Choose a course." });
    if (topicId && !validId(topicId)) return res.status(400).json({ message: "Invalid topic." });
    if (!QUESTION_COUNTS.includes(count)) {
      return res.status(400).json({ message: `Choose ${QUESTION_COUNTS.join(", ")} questions.` });
    }
    const attempt = await startAttempt({ studentId: req.user.id, courseId, topicId, count });
    res.status(201).json({ success: true, attempt: publicAttempt(attempt) });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ message: err.message });
    console.error("Assessment start error:", err);
    res.status(500).json({ message: "Failed to start the test" });
  }
});

// The student's recent tests
router.get("/attempts", async (req, res) => {
  try {
    const attempts = await AssessmentAttempt.find({ student: req.user.id, status: "submitted" })
      .sort({ submittedAt: -1 })
      .limit(20)
      .select("course topic scopeTitle score total submittedAt createdAt status source")
      .lean();
    res.json({ success: true, attempts: attempts.map((a) => ({ ...publicAttempt(a), questions: undefined })) });
  } catch (err) {
    console.error("Assessment attempts error:", err);
    res.status(500).json({ message: "Failed to load your tests" });
  }
});

// One test (polled while it is being generated)
router.get("/attempts/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid test" });
    const attempt = await AssessmentAttempt.findOne({ _id: req.params.id, student: req.user.id }).lean();
    if (!attempt) return res.status(404).json({ message: "Test not found" });
    res.json({ success: true, attempt: publicAttempt(attempt) });
  } catch (err) {
    console.error("Assessment attempt error:", err);
    res.status(500).json({ message: "Failed to load the test" });
  }
});

// Submit answers: { answers: [optionIndex | true/false | [stepId, ...] | null, ...] }
router.post("/attempts/:id/submit", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid test" });
    const attempt = await AssessmentAttempt.findOne({ _id: req.params.id, student: req.user.id });
    if (!attempt) return res.status(404).json({ message: "Test not found" });
    if (attempt.status === "submitted") return res.json({ success: true, attempt: publicAttempt(attempt) });
    if (attempt.status !== "ready") return res.status(400).json({ message: "This test is not ready yet." });
    const answers = Array.isArray(req.body?.answers) ? req.body.answers.slice(0, attempt.questions.length) : [];
    await submitAttempt({ attempt, answers });
    res.json({ success: true, attempt: publicAttempt(attempt) });
  } catch (err) {
    console.error("Assessment submit error:", err);
    res.status(500).json({ message: "Failed to submit the test" });
  }
});

export default router;
