// MCQ question bank for a topic. Generated once in batches (Claude), saved to
// the topic's Quiz, and served to students a few random questions at a time
// (Quiz.shuffleCount), so new questions never have to be generated per student.
import AiJob from "../../models/AiJob.js";
import Quiz from "../../models/Content/Quiz.js";
import Topic from "../../models/Content/Topic.js";
import { claudeEnabled, generateWithClaude, describeClaudeError } from "./claudeAiService.js";
import { buildMcqBankPrompt } from "./aiPrompts.js";
import { parseJsonLoose, normalizeAssistJson } from "../../utils/aiText.js";

export const MAX_BANK_TOTAL = 500;
export const MAX_SHUFFLE_COUNT = 100;
const BATCH_SIZE = 25;
const CONCURRENCY = 6; // a 25-question batch takes ~35s on Haiku
// Jobs expire after 5 minutes (JOB_TIMEOUT_MS); no top-up rounds after this
const TOP_UP_DEADLINE_MS = 3 * 60 * 1000;
const MAX_LESSON_CHARS = 16000;
const MAX_TOP_UP_ROUNDS = 2;

const DIFFICULTIES = [
  "mostly easy recall of definitions, terms and key facts",
  "mostly understanding: why rules apply, differences between similar concepts",
  "mostly application: short practical scenarios and calculations using the lesson's figures",
  "a balanced mix of recall, understanding and application",
];

/** Lesson HTML (or text) to plain text that keeps one line per paragraph */
export const lessonText = (value = "") =>
  String(value || "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|h[1-6]|li|tr|div|blockquote|pre|figure|table)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();

// Same question asked twice (case, punctuation and spacing ignored)
const questionKey = (q) => String(q || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Split the lesson into roughly equal parts on paragraph boundaries, so each
// batch concentrates on a different part and parallel batches do not overlap.
const splitLesson = (text, parts) => {
  if (parts <= 1) return [""];
  const paras = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const target = Math.ceil(text.length / parts);
  const chunks = [];
  let cur = "";
  for (const p of paras) {
    if (cur && cur.length + p.length > target && chunks.length < parts - 1) {
      chunks.push(cur);
      cur = "";
    }
    cur += (cur ? "\n" : "") + p;
  }
  if (cur) chunks.push(cur);
  // Short lessons: fewer chunks than batches, so reuse them with different difficulty
  return Array.from({ length: parts }, (_, i) => chunks[i % chunks.length] || "");
};

const toBankQuestion = (q) => ({
  question: q.question,
  options: q.options,
  answer: q.options[q.answer], // the quiz stores the correct option's text
  explanation: q.explanation || "",
});

// Runs fn over items with at most `limit` in flight
const pool = async (items, limit, fn) => {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
};

/** Load the topic's bank settings for the editor modal */
export const getBankSummary = async (topicId) => {
  const quiz = await Quiz.findOne({ topic: topicId }).select("questions shuffleCount updatedAt").lean();
  return {
    total: quiz?.questions?.length || 0,
    shuffleCount: quiz?.shuffleCount || 5,
    updatedAt: quiz?.updatedAt || null,
  };
};

/** Every question of the bank, for the editor's question list */
export const getBankQuestions = async (topicId) => {
  const quiz = await Quiz.findOne({ topic: topicId }).select("questions").lean();
  return (quiz?.questions || []).map((q) => ({
    _id: String(q._id),
    question: q.question,
    options: q.options || [],
    answer: q.answer,
    explanation: q.explanation || "",
  }));
};

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Validates an edited question; returns { question } or { error } */
export const normalizeEditedQuestion = (body = {}) => {
  const question = clean(body.question, 600);
  const options = (Array.isArray(body.options) ? body.options : []).map((o) => clean(o, 300)).filter(Boolean).slice(0, 6);
  const answer = clean(body.answer, 300);
  if (!question) return { error: "The question text is empty." };
  if (options.length < 2) return { error: "A question needs at least two options." };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: "Two options are the same." };
  if (!options.includes(answer)) return { error: "Choose which option is correct." };
  return { question: { question, options, answer, explanation: clean(body.explanation, 600) } };
};

export const updateBankQuestion = async (topicId, questionId, q) =>
  Quiz.findOneAndUpdate(
    { topic: topicId, "questions._id": questionId },
    {
      $set: {
        "questions.$.question": q.question,
        "questions.$.options": q.options,
        "questions.$.answer": q.answer,
        "questions.$.explanation": q.explanation,
        updatedAt: new Date(),
      },
    },
    { new: true }
  );

export const deleteBankQuestions = async (topicId, questionIds) =>
  Quiz.findOneAndUpdate(
    { topic: topicId },
    { $pull: { questions: { _id: { $in: questionIds } } }, $set: { updatedAt: new Date() } },
    { new: true }
  );

/** Change only how many questions each student attempt shows */
export const saveShuffleCount = async (topicId, shuffleCount) => {
  const quiz = await Quiz.findOneAndUpdate(
    { topic: topicId },
    { $set: { shuffleCount, updatedAt: new Date() } },
    { new: true }
  );
  return quiz;
};

const saveBank = async ({ topicId, questions, shuffleCount, mode }) => {
  let quiz = await Quiz.findOne({ topic: topicId });
  if (!quiz) {
    quiz = new Quiz({ topic: topicId, questions: [], shuffleCount });
  }
  if (mode === "replace") quiz.questions = questions;
  else quiz.questions.push(...questions);
  quiz.shuffleCount = shuffleCount;
  quiz.updatedAt = new Date();
  await quiz.save();
  await Topic.updateOne({ _id: topicId }, { $set: { quiz: quiz._id } });
  return quiz;
};

const setProgress = (jobId, done, total) =>
  AiJob.updateOne({ _id: jobId, status: "pending" }, { $set: { progress: { done, total } } }).catch(() => {});

const finishJob = (jobId, update) =>
  AiJob.updateOne({ _id: jobId, status: "pending" }, { $set: { ...update, completedAt: new Date() } });

/**
 * Start generating `total` questions for a topic. Returns the pending job at
 * once; batches run in the background and the bank is saved at the end.
 */
export const startMcqBankJob = async ({ topicId, total, shuffleCount, mode, ctx, lessonText, userId }) => {
  if (!claudeEnabled()) {
    throw Object.assign(new Error("The question bank needs Claude. Set ANTHROPIC_API_KEY in backend/.env."), { status: 400 });
  }
  const job = await AiJob.create({
    type: "mcq-bank",
    input: { topicId, total, shuffleCount, mode },
    progress: { done: 0, total },
    createdBy: userId || null,
  });
  runBank(job._id, { topicId, total, shuffleCount, mode, ctx, lessonText: lessonText.slice(0, MAX_LESSON_CHARS) }).catch(async (err) => {
    console.error(`MCQ bank job ${job._id} failed:`, err?.message || err);
    await finishJob(job._id, { status: "failed", error: describeClaudeError(err) }).catch(() => {});
  });
  return job;
};

async function runBank(jobId, { topicId, total, shuffleCount, mode, ctx, lessonText }) {
  // In "add" mode the existing questions must not be repeated
  const startedAt = Date.now();
  const existing = mode === "replace" ? [] : ((await Quiz.findOne({ topic: topicId }).select("questions.question").lean())?.questions || []);
  const seen = new Set(existing.map((q) => questionKey(q.question)));
  const collected = [];
  let failures = 0;
  let lastError = null;

  const runBatch = async ({ count, focus, difficulty, avoid }) => {
    try {
      const raw = await generateWithClaude({
        prompt: buildMcqBankPrompt({ ...ctx, count, focus, difficulty, avoid, lessonText }),
        json: true,
        effort: "low",
      });
      const parsed = normalizeAssistJson(parseJsonLoose(raw));
      for (const q of parsed?.questions || []) {
        if (collected.length >= total) break;
        const key = questionKey(q.question);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        collected.push(toBankQuestion(q));
      }
    } catch (err) {
      failures += 1;
      lastError = err;
      console.warn(`MCQ bank batch failed (job ${jobId}):`, err?.message || err);
    }
    await setProgress(jobId, Math.min(collected.length, total), total);
  };

  // Round 1: parallel batches, each on a different part of the lesson
  const batches = Math.ceil(total / BATCH_SIZE);
  const focuses = splitLesson(lessonText, batches);
  const avoidExisting = existing.slice(-60).map((q) => String(q.question).slice(0, 140));
  await pool(
    Array.from({ length: batches }, (_, i) => ({
      count: Math.min(BATCH_SIZE, total - i * BATCH_SIZE),
      focus: focuses[i],
      difficulty: DIFFICULTIES[i % DIFFICULTIES.length],
      avoid: avoidExisting,
    })),
    CONCURRENCY,
    runBatch
  );

  // Top-up rounds for questions lost to duplicates or invalid answers
  for (
    let round = 0;
    round < MAX_TOP_UP_ROUNDS && collected.length < total && failures < batches + 2 && Date.now() - startedAt < TOP_UP_DEADLINE_MS;
    round += 1
  ) {
    const missing = total - collected.length;
    const avoid = [...existing.map((q) => q.question), ...collected.map((q) => q.question)].slice(-120).map((q) => String(q).slice(0, 120));
    const extra = Math.ceil(missing / BATCH_SIZE);
    await pool(
      Array.from({ length: extra }, (_, i) => ({
        count: Math.min(BATCH_SIZE, missing - i * BATCH_SIZE) + 3,
        focus: "",
        difficulty: DIFFICULTIES[(round + i + 1) % DIFFICULTIES.length],
        avoid,
      })),
      CONCURRENCY,
      runBatch
    );
  }

  if (!collected.length) {
    throw lastError || new Error("The AI did not return any usable questions. Please try again.");
  }

  const quiz = await saveBank({ topicId, questions: collected, shuffleCount, mode });
  await finishJob(jobId, {
    status: "completed",
    error: "",
    progress: { done: collected.length, total },
    result: {
      added: collected.length,
      requested: total,
      bankTotal: quiz.questions.length,
      shuffleCount: quiz.shuffleCount,
      mode,
      sample: collected.slice(0, 3),
    },
  });
}
