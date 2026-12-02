// Student self-assessment tests (student dashboard › Assessment › Start Test).
//
// Each course has one question bank for "All topics" and one per topic. While
// a bank holds fewer than BANK_LIMIT questions, every test is written by
// Claude from the lesson text and its new questions are added to the bank.
// Once the bank is full, tests are drawn from it and Claude is not called.
import crypto from "crypto";
import Course from "../../models/Content/Course.js";
import Chapter from "../../models/Content/Chapter.js";
import Topic from "../../models/Content/Topic.js";
import AssessmentQuestionBank from "../../models/Content/AssessmentQuestionBank.js";
import AssessmentAttempt from "../../models/AssessmentAttempt.js";
import { claudeEnabled, generateWithClaude, describeClaudeError } from "./claudeAiService.js";
import { lessonText } from "./mcqBankService.js";
import { parseJsonLoose } from "../../utils/aiText.js";

export const BANK_LIMIT = 100;
export const QUESTION_COUNTS = [10, 15, 20];
// AI-written tests per student per 24 hours (tests drawn from a full bank don't count)
export const DAILY_AI_LIMIT = 20;
const MAX_LESSON_CHARS = 18000;
const MIN_LESSON_CHARS = 200;
const TOPICS_PER_ALL_TEST = 8;

const clean = (v, max = 600) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const questionKey = (q) => String(q || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const shortId = () => crypto.randomBytes(4).toString("hex");

// Topic content is saved either as HTML or as base64-encoded HTML
const decodeTopicContent = (raw) => {
  const s = String(raw || "").trim();
  if (s && !s.includes("<") && /^[A-Za-z0-9+/=\s]+$/.test(s)) {
    try {
      const decoded = Buffer.from(s, "base64").toString("utf8");
      if (decoded.includes("<") || /[a-z]{3,} [a-z]{3,}/i.test(decoded)) return decoded;
    } catch {
      // not base64 after all
    }
  }
  return s;
};

const topicText = (topic) => lessonText(decodeTopicContent(topic?.content));

// A random window of a long lesson, so tests built while the bank fills
// cover different parts of it
const lessonWindow = (text, max) => {
  if (text.length <= max) return text;
  const start = crypto.randomInt(text.length - max + 1);
  const from = text.lastIndexOf("\n", start) + 1;
  return text.slice(from, from + max);
};

/** Active chapters of a course with their topics, in course order */
export const getCourseOutline = async (courseId) => {
  const course = await Course.findOne({ _id: courseId, status: "Active" })
    .select("title category level chapters")
    .lean();
  if (!course) return null;
  const chapters = await Chapter.find({ _id: { $in: course.chapters || [] }, status: { $ne: "Inactive" } })
    .select("title order topics")
    .populate({ path: "topics", select: "title" })
    .lean();
  const position = new Map((course.chapters || []).map((id, i) => [String(id), i]));
  chapters.sort((a, b) => (a.order || 0) - (b.order || 0) || position.get(String(a._id)) - position.get(String(b._id)));
  return {
    course,
    chapters: chapters.map((ch) => ({
      _id: String(ch._id),
      title: ch.title,
      topics: (ch.topics || []).filter(Boolean).map((t) => ({ _id: String(t._id), title: t.title })),
    })),
  };
};

/** Lesson text for the prompt: one topic, or a sample of the course's topics */
const loadLesson = async ({ outline, topicId }) => {
  if (topicId) {
    const topic = await Topic.findById(topicId).select("title content").lean();
    const chapter = outline.chapters.find((ch) => ch.topics.some((t) => t._id === String(topicId)));
    return {
      chapterTitle: chapter?.title || "",
      text: lessonWindow(topicText(topic), MAX_LESSON_CHARS),
    };
  }
  const topicIds = outline.chapters.flatMap((ch) => ch.topics.map((t) => t._id));
  const picked = shuffle(topicIds).slice(0, TOPICS_PER_ALL_TEST);
  const topics = await Topic.find({ _id: { $in: picked } }).select("title content").lean();
  const share = Math.floor(MAX_LESSON_CHARS / Math.max(topics.length, 1));
  const parts = topics
    .map((t) => ({ title: t.title, text: lessonWindow(topicText(t), share) }))
    .filter((p) => p.text.length > 0)
    .map((p) => `## ${p.title}\n${p.text}`);
  return { chapterTitle: "", text: parts.join("\n\n") };
};

const buildPrompt = (x) => `You are an experienced examiner at IICPA Institute writing a short practice test for a student.

Write exactly ${x.count} questions that test the lesson material below.
Mix the formats:
- About 60% "mcq": exactly 4 options, one clearly correct, plausible distractors of similar length. Never "All of the above" or "None of the above". Vary the position of the correct option.
- About 25% "truefalse": a statement that is clearly true or clearly false according to the material.
- About 15% "order": a process or procedure from the material whose 3 to 6 steps must be put in order. Only use this format when the material really describes a sequence; otherwise write another mcq.

Rules:
- Base every question and answer strictly on the material. Do not use outside facts, rates, dates or thresholds that are not in it.
- Each question tests a different point. Mix easy recall, understanding and short practical scenarios.
- Keep questions under 40 words, options and steps under 20 words. The explanation is one short sentence saying why the answer is correct.
${x.avoid?.length ? `\nThese questions already exist. Do NOT repeat or rephrase them:\n${x.avoid.map((q) => `- ${q}`).join("\n")}\n` : ""}
Course: ${x.courseTitle}
${x.chapterTitle ? `Chapter: ${x.chapterTitle}\n` : ""}Scope: ${x.scopeTitle}

Material:
"""
${x.lessonText}
"""

Return ONLY valid JSON (no Markdown, no code fences, no commentary). Use exactly this shape:
{ "questions": [
  { "type": "mcq", "question": string, "options": [string, string, string, string], "answer": number (0-based index of the correct option), "explanation": string },
  { "type": "truefalse", "question": string (the statement), "answer": boolean, "explanation": string },
  { "type": "order", "question": string (what to arrange), "steps": [string, ...] (in the CORRECT order), "explanation": string }
] }`;

/** Validates one AI question; returns a bank question or null */
export const normalizeQuestion = (q) => {
  if (!q || typeof q !== "object") return null;
  const type = String(q.type || "mcq").toLowerCase().replace(/[^a-z]/g, "");
  const question = clean(q.question, 600);
  const explanation = clean(q.explanation, 600);
  if (!question) return null;
  const key = questionKey(question);
  if (!key) return null;

  if (type === "truefalse") {
    const raw = typeof q.answer === "string" ? q.answer.trim().toLowerCase() : q.answer;
    const answer = raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : null;
    if (answer === null) return null;
    return { type: "truefalse", question, answer, explanation, key };
  }
  if (type === "order") {
    const steps = (Array.isArray(q.steps) ? q.steps : []).map((s) => clean(s, 300)).filter(Boolean);
    if (steps.length < 3 || steps.length > 8) return null;
    if (new Set(steps.map((s) => s.toLowerCase())).size !== steps.length) return null;
    return { type: "order", question, steps, explanation, key };
  }
  const options = (Array.isArray(q.options) ? q.options : []).map((o) => clean(o, 300)).filter(Boolean);
  const answer = Number(q.answer);
  if (options.length < 2 || options.length > 6) return null;
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return null;
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  return { type: "mcq", question, options, answer, explanation, key };
};

/** A bank question as it appears in one attempt: options and steps shuffled */
export const toAttemptQuestion = (q) => {
  const base = { type: q.type, question: q.question, explanation: q.explanation || "", key: q.key };
  if (q.type === "mcq") {
    const order = shuffle(q.options.map((_, i) => i));
    return { ...base, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
  }
  if (q.type === "order") {
    const steps = q.steps.map((text) => ({ id: shortId(), text }));
    let displaySteps = shuffle(steps);
    // Never show the steps already in the right order
    if (displaySteps.every((s, i) => s.id === steps[i].id)) displaySteps = [...steps.slice(1), steps[0]];
    return { ...base, steps, displaySteps };
  }
  return { ...base, answer: q.answer };
};

/** What the student sees: answers stay hidden until the test is submitted */
export const publicAttempt = (attempt) => {
  const submitted = attempt.status === "submitted";
  return {
    _id: String(attempt._id),
    course: String(attempt.course),
    topic: attempt.topic ? String(attempt.topic) : null,
    scopeTitle: attempt.scopeTitle,
    status: attempt.status,
    source: attempt.source,
    error: attempt.error || "",
    score: attempt.score,
    total: attempt.total,
    submittedAt: attempt.submittedAt,
    createdAt: attempt.createdAt,
    questions: ((attempt.status === "ready" || submitted ? attempt.questions : []) || []).map((q) => ({
      type: q.type,
      question: q.question,
      options: q.options,
      steps: q.displaySteps,
      ...(submitted
        ? {
            answer: q.answer,
            correctSteps: q.steps,
            explanation: q.explanation,
            response: q.response,
            correct: q.correct,
          }
        : {}),
    })),
  };
};

const bankFilter = (courseId, topicId) => ({ course: courseId, topic: topicId || null });

/**
 * Creates an attempt. A full bank gives a ready test at once; otherwise the
 * attempt is "generating" and Claude writes it in the background.
 */
export const startAttempt = async ({ studentId, courseId, topicId, count }) => {
  const outline = await getCourseOutline(courseId);
  if (!outline) throw Object.assign(new Error("Course not found."), { status: 404 });
  let scopeTitle = "All topics";
  if (topicId) {
    const topic = outline.chapters.flatMap((ch) => ch.topics).find((t) => t._id === String(topicId));
    if (!topic) throw Object.assign(new Error("This topic is not part of the course."), { status: 400 });
    scopeTitle = topic.title;
  }

  const bank = await AssessmentQuestionBank.findOne(bankFilter(courseId, topicId)).lean();
  const bankQuestions = bank?.questions || [];
  const base = { student: studentId, course: courseId, topic: topicId || null, scopeTitle, requestedCount: count };

  if (bankQuestions.length >= BANK_LIMIT) {
    const questions = await pickFromBank({ studentId, courseId, topicId, bankQuestions, count });
    return AssessmentAttempt.create({ ...base, source: "bank", status: "ready", questions, total: questions.length });
  }

  if (!claudeEnabled()) {
    throw Object.assign(new Error("Test generation is not available right now."), { status: 503 });
  }
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const aiToday = await AssessmentAttempt.countDocuments({ student: studentId, source: "ai", createdAt: { $gte: since } });
  if (aiToday >= DAILY_AI_LIMIT) {
    throw Object.assign(new Error("You have reached today's limit for new tests. Please try again tomorrow."), { status: 429 });
  }

  const attempt = await AssessmentAttempt.create({ ...base, source: "ai", status: "generating" });
  generateAttempt(attempt._id, { outline, topicId, scopeTitle, count, bankQuestions }).catch(async (err) => {
    console.error(`Assessment attempt ${attempt._id} failed:`, err?.message || err);
    // Claude failed: fall back to the bank when it has enough questions
    const fallback =
      bankQuestions.length >= count
        ? await pickFromBank({ studentId, courseId, topicId, bankQuestions, count }).catch(() => null)
        : null;
    const update = fallback
      ? { status: "ready", source: "bank", questions: fallback, total: fallback.length }
      : { status: "failed", error: err?.status ? err.message : describeClaudeError(err) };
    await AssessmentAttempt.updateOne({ _id: attempt._id, status: "generating" }, { $set: update }).catch(() => {});
  });
  return attempt;
};

// Random questions from the bank, preferring ones this student has not had
// in their recent tests on the same scope
async function pickFromBank({ studentId, courseId, topicId, bankQuestions, count }) {
  const recent = await AssessmentAttempt.find({ student: studentId, ...bankFilter(courseId, topicId) })
    .sort({ createdAt: -1 })
    .limit(5)
    .select("questions.key")
    .lean();
  const seen = new Set(recent.flatMap((a) => (a.questions || []).map((q) => q.key)));
  const fresh = shuffle(bankQuestions.filter((q) => !seen.has(q.key)));
  const repeat = shuffle(bankQuestions.filter((q) => seen.has(q.key)));
  return shuffle([...fresh, ...repeat].slice(0, count)).map(toAttemptQuestion);
}

async function generateAttempt(attemptId, { outline, topicId, scopeTitle, count, bankQuestions }) {
  const lesson = await loadLesson({ outline, topicId });
  if (lesson.text.length < MIN_LESSON_CHARS) {
    throw Object.assign(new Error("This course does not have enough lesson content for a test yet."), { status: 400 });
  }

  const seen = new Set(bankQuestions.map((q) => q.key));
  const collected = [];
  const ask = async (n) => {
    const avoid = [...bankQuestions, ...collected].slice(-60).map((q) => String(q.question).slice(0, 140));
    const raw = await generateWithClaude({
      prompt: buildPrompt({
        count: n,
        avoid,
        courseTitle: outline.course.title,
        chapterTitle: lesson.chapterTitle,
        scopeTitle,
        lessonText: lesson.text,
      }),
      json: true,
      effort: "low",
    });
    for (const item of parseJsonLoose(raw)?.questions || []) {
      if (collected.length >= count) break;
      const q = normalizeQuestion(item);
      if (!q || seen.has(q.key)) continue;
      seen.add(q.key);
      collected.push(q);
    }
  };

  await ask(count);
  // One top-up for questions dropped as invalid or duplicate
  if (collected.length < count) await ask(count - collected.length + 2).catch(() => {});
  if (!collected.length) throw new Error("The AI did not return any usable questions. Please try again.");

  // Add the new questions to the bank, never beyond BANK_LIMIT
  const room = BANK_LIMIT - bankQuestions.length;
  if (room > 0) {
    await AssessmentQuestionBank.updateOne(
      bankFilter(outline.course._id, topicId),
      { $push: { questions: { $each: collected.slice(0, room), $slice: BANK_LIMIT } } },
      { upsert: true }
    ).catch((err) => console.warn("Could not save assessment questions to the bank:", err?.message || err));
  }

  const questions = collected.map(toAttemptQuestion);
  await AssessmentAttempt.updateOne(
    { _id: attemptId, status: "generating" },
    { $set: { status: "ready", questions, total: questions.length } }
  );
}

const sameOrder = (response, steps) =>
  Array.isArray(response) && response.length === steps.length && steps.every((s, i) => String(response[i]) === s.id);

/** Grades the attempt; `answers` is one entry per question (null when skipped) */
export const submitAttempt = async ({ attempt, answers }) => {
  let score = 0;
  attempt.questions.forEach((q, i) => {
    const response = Array.isArray(answers) ? answers[i] ?? null : null;
    let correct = false;
    if (q.type === "mcq") correct = Number.isInteger(response) && response === q.answer;
    else if (q.type === "truefalse") correct = typeof response === "boolean" && response === q.answer;
    else if (q.type === "order") correct = sameOrder(response, q.steps || []);
    q.response = response;
    q.correct = correct;
    if (correct) score += 1;
  });
  attempt.score = score;
  attempt.total = attempt.questions.length;
  attempt.status = "submitted";
  attempt.submittedAt = new Date();
  attempt.markModified("questions");
  await attempt.save();
  return attempt;
};
