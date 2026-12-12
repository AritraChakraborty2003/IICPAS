// MCQ question bank for a topic. Generated once in batches (Claude), saved to
// the topic's Quiz, and served to students a few random questions at a time
// (Quiz.shuffleCount), so new questions never have to be generated per student.
import AiJob from "../../models/AiJob.js";
import Quiz from "../../models/Content/Quiz.js";
import Topic from "../../models/Content/Topic.js";
import FinalAssessmentBank from "../../models/Content/FinalAssessmentBank.js";
import { claudeEnabled, generateWithClaude, describeClaudeError } from "./claudeAiService.js";
import { buildMcqBankPrompt } from "./aiPrompts.js";
import { parseJsonLoose, normalizeAssistJson } from "../../utils/aiText.js";

export const MAX_BANK_TOTAL = 500;
export const MAX_SHUFFLE_COUNT = 100;
export const FINAL_PER_ATTEMPT = 30; // default questions in each Final Assessment paper
export const FINAL_DURATION_MINUTES = 30; // default time for each Final Assessment

// Where a bank is stored: a topic's Quiz, or the course's Final Assessment bank
const STORES = {
  topic: {
    Model: Quiz,
    filter: (id) => ({ topic: id }),
    make: (id, shuffleCount = 5) => new Quiz({ topic: id, questions: [], shuffleCount }),
    link: (id, doc) => Topic.updateOne({ _id: id }, { $set: { quiz: doc._id } }),
    defaultShuffle: 5,
  },
  course: {
    Model: FinalAssessmentBank,
    filter: (id) => ({ course: id }),
    make: (id) => new FinalAssessmentBank({ course: id, questions: [], shuffleCount: FINAL_PER_ATTEMPT }),
    link: async () => {},
    defaultShuffle: FINAL_PER_ATTEMPT,
  },
};
const storeOf = (name) => STORES[name] || STORES.topic;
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

// ---------------------------------------------------------------------------
// Answer-quality gate for AI questions. A question is kept only when
//  - it has 4 different options, a valid answer index and no "all/none of the above";
//  - its "source" (the lesson sentence the AI quoted as proof) really is in the
//    lesson text, so question and answer come from the verified course content;
//  - the question and its correct answer share real words with the lesson
//    (drops off-topic / general-knowledge questions).
// ---------------------------------------------------------------------------
const STOP = new Set("the a an and or of to in on for is are was were be by with as at from that this which what who whom whose when where why how it its into than then there their they them can will shall may must should would could not no yes all any each per under over upto up out about".split(" "));
const tokens = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9%.\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w.length > 2 && !STOP.has(w));

export const isGroundedQuestion = (q, lessonText) => {
  if (!q || typeof q.question !== "string" || !Array.isArray(q.options) || q.options.length !== 4) return false;
  const opts = q.options.map((o) => String(o || "").trim());
  if (opts.some((o) => !o) || new Set(opts.map((o) => o.toLowerCase())).size !== 4) return false;
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) return false;
  if (opts.some((o) => /\b(all|none|both) of the (above|these)\b/i.test(o))) return false;
  const lesson = new Set(tokens(lessonText));
  if (!lesson.size) return true; // nothing to check against
  const src = tokens(q.source);
  if (src.length < 3) return false;
  const inLesson = src.filter((w) => lesson.has(w)).length / src.length;
  if (inLesson < 0.8) return false;
  const topical = new Set([...tokens(q.question), ...tokens(opts[q.answer])].filter((w) => lesson.has(w)));
  return topical.size >= 2;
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
export const getBankSummary = async (topicId, store = "topic") => {
  const S = storeOf(store);
  const quiz = await S.Model.findOne(S.filter(topicId)).select("questions shuffleCount durationMinutes updatedAt generatedFrom").lean();
  return {
    total: quiz?.questions?.length || 0,
    shuffleCount: quiz?.shuffleCount || S.defaultShuffle,
    updatedAt: quiz?.updatedAt || null,
    ...(store === "course"
      ? { finalAssessment: true, durationMinutes: quiz?.durationMinutes || FINAL_DURATION_MINUTES, generatedFrom: quiz?.generatedFrom || [] }
      : {}),
  };
};

/** Every question of the bank, for the editor's question list */
export const getBankQuestions = async (topicId, store = "topic") => {
  const S = storeOf(store);
  const quiz = await S.Model.findOne(S.filter(topicId)).select("questions").lean();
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

export const updateBankQuestion = async (topicId, questionId, q, store = "topic") =>
  storeOf(store).Model.findOneAndUpdate(
    { ...storeOf(store).filter(topicId), "questions._id": questionId },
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

export const deleteBankQuestions = async (topicId, questionIds, store = "topic") =>
  storeOf(store).Model.findOneAndUpdate(
    storeOf(store).filter(topicId),
    { $pull: { questions: { _id: { $in: questionIds } } }, $set: { updatedAt: new Date() } },
    { new: true }
  );

/**
 * Add questions typed or pasted by an admin (no AI). `questions` are already
 * validated with normalizeEditedQuestion. Exact duplicates of existing
 * questions are skipped; the bank never grows past MAX_BANK_TOTAL.
 */
export const addBankQuestions = async (topicId, questions, store = "topic") => {
  const S = storeOf(store);
  let quiz = await S.Model.findOne(S.filter(topicId));
  if (!quiz) quiz = S.make(topicId);
  const seen = new Set(quiz.questions.map((q) => String(q.question).trim().toLowerCase()));
  const room = Math.max(0, MAX_BANK_TOTAL - quiz.questions.length);
  const fresh = [];
  let duplicates = 0;
  for (const q of questions) {
    const key = q.question.trim().toLowerCase();
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    fresh.push(q);
  }
  const toAdd = fresh.slice(0, room);
  quiz.questions.push(...toAdd);
  quiz.updatedAt = new Date();
  await quiz.save();
  await S.link(topicId, quiz);
  return { added: toAdd.length, duplicates, overLimit: fresh.length - toAdd.length, total: quiz.questions.length };
};

/** Final Assessment exam settings of a course: questions per exam and time */
export const saveFinalSettings = async (courseId, { questionsPerExam, durationMinutes }) => {
  let bank = await FinalAssessmentBank.findOne({ course: courseId });
  if (!bank) bank = STORES.course.make(courseId);
  bank.shuffleCount = questionsPerExam;
  bank.durationMinutes = durationMinutes;
  bank.updatedAt = new Date();
  await bank.save();
  return bank;
};

/** Change only how many questions each student attempt shows */
export const saveShuffleCount = async (topicId, shuffleCount) => {
  const quiz = await Quiz.findOneAndUpdate(
    { topic: topicId },
    { $set: { shuffleCount, updatedAt: new Date() } },
    { new: true }
  );
  return quiz;
};

const saveBank = async ({ topicId, questions, shuffleCount, mode, store = "topic", extra = {} }) => {
  const S = storeOf(store);
  let quiz = await S.Model.findOne(S.filter(topicId));
  if (!quiz) quiz = S.make(topicId, shuffleCount);
  if (mode === "replace") quiz.questions = questions;
  else quiz.questions.push(...questions);
  // A bank never holds more than MAX_BANK_TOTAL questions
  if (quiz.questions.length > MAX_BANK_TOTAL) quiz.questions = quiz.questions.slice(0, MAX_BANK_TOTAL);
  if (shuffleCount != null) quiz.shuffleCount = shuffleCount; // the course bank keeps the admin's setting
  Object.assign(quiz, extra);
  quiz.updatedAt = new Date();
  await quiz.save();
  await S.link(topicId, quiz);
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
        if (!isGroundedQuestion(q, lessonText)) continue; // not provable from the lesson / off-topic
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

// ---------------------------------------------------------------------------
// FINAL ASSESSMENT bank: one bank for the WHOLE course (every chapter), built
// once and stored on the hidden bank topic of the course's "Final Assessment"
// chapter. Each student's exam draws a random paper from it; Claude is never
// called while students take the exam.
// ---------------------------------------------------------------------------
const FINAL_DIFFICULTIES = [
  "a balanced mix of recall, understanding and application",
  "mostly application: short practical scenarios and calculations using the lesson's figures",
  "mostly understanding: why rules apply, differences between similar concepts, exceptions",
  "mostly easy recall of definitions, terms and key facts",
  "harder application: multi-step scenarios, deadlines, conditions and 'which is NOT' questions",
];

/** Split `total` across chapters in proportion to their content (each chapter gets some). */
export const allocateByChapter = (chapters, total) => {
  const usable = chapters.filter((c) => c.text && c.text.length >= 200);
  if (!usable.length) return [];
  const min = Math.max(1, Math.min(5, Math.floor(total / usable.length)));
  const weights = usable.map((c) => Math.sqrt(c.text.length)); // long chapters get more, short ones still count
  const sum = weights.reduce((a, b) => a + b, 0);
  const alloc = usable.map((c, i) => Math.max(min, Math.floor((total * weights[i]) / sum)));
  let diff = total - alloc.reduce((a, b) => a + b, 0);
  for (let i = 0; diff !== 0 && i < 10000; i += 1) {
    const k = i % alloc.length;
    if (diff > 0) { alloc[k] += 1; diff -= 1; } else if (alloc[k] > min) { alloc[k] -= 1; diff += 1; }
  }
  return usable.map((c, i) => ({ ...c, count: alloc[i] }));
};

export const startFinalAssessmentBankJob = async ({ courseId, courseTitle, chapters, total, mode, userId }) => {
  if (!claudeEnabled()) {
    throw Object.assign(new Error("The question bank needs Claude. Set ANTHROPIC_API_KEY in backend/.env."), { status: 400 });
  }
  const plan = allocateByChapter(chapters, total);
  if (!plan.length) {
    throw Object.assign(new Error("The chosen chapters have no lesson content yet - write the lessons first, or choose other chapters."), { status: 400 });
  }
  const job = await AiJob.create({
    type: "mcq-bank",
    input: { courseId, total, mode, finalAssessment: true, chapters: plan.map((c) => ({ title: c.title, count: c.count })) },
    progress: { done: 0, total },
    createdBy: userId || null,
  });
  runFinalBank(job._id, { courseId, courseTitle, plan, total, mode }).catch(async (err) => {
    console.error(`Final Assessment bank job ${job._id} failed:`, err?.message || err);
    await finishJob(job._id, { status: "failed", error: describeClaudeError(err) }).catch(() => {});
  });
  return job;
};

// A random stretch of a long chapter (top-up batches)
const randomPart = (text) => {
  const start = Math.floor(Math.random() * Math.max(1, text.length - MAX_LESSON_CHARS));
  return text.slice(start, start + MAX_LESSON_CHARS);
};

async function runFinalBank(jobId, { courseId, courseTitle, plan, total, mode }) {
  const startedAt = Date.now();
  const existing = mode === "replace" ? [] : ((await FinalAssessmentBank.findOne({ course: courseId }).select("questions.question").lean())?.questions || []);
  const seen = new Set(existing.map((q) => questionKey(q.question)));
  const collected = [];
  const perChapter = new Map(plan.map((c) => [c.title, 0]));
  let failures = 0;
  let lastError = null;

  const runBatch = async ({ chapter, count, focus, difficulty, avoid }) => {
    try {
      const raw = await generateWithClaude({
        prompt: buildMcqBankPrompt({
          courseTitle,
          chapterTitle: chapter.title,
          title: `Final Assessment (whole course) - questions on chapter "${chapter.title}"`,
          count,
          // Long chapter: each batch reads its own part, so nothing is cut off
          focus: chapter.text.length > MAX_LESSON_CHARS ? "" : focus,
          difficulty,
          avoid,
          lessonText:
            chapter.text.length > MAX_LESSON_CHARS
              ? (focus || randomPart(chapter.text)).slice(0, MAX_LESSON_CHARS)
              : chapter.text,
        }),
        json: true,
        effort: "low",
      });
      const parsed = normalizeAssistJson(parseJsonLoose(raw));
      let taken = 0;
      for (const q of parsed?.questions || []) {
        if (collected.length >= total || taken >= count) break;
        if (!isGroundedQuestion(q, chapter.text)) continue; // not provable from the chapter / off-topic
        const key = questionKey(q.question);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        collected.push(toBankQuestion(q));
        taken += 1;
      }
      perChapter.set(chapter.title, (perChapter.get(chapter.title) || 0) + taken);
    } catch (err) {
      failures += 1;
      lastError = err;
      console.warn(`Final Assessment bank batch failed (job ${jobId}):`, err?.message || err);
    }
    await setProgress(jobId, Math.min(collected.length, total), total);
  };

  // Round 1: every chapter's share, in batches spread over different parts of that chapter
  const batches = [];
  for (const chapter of plan) {
    const n = Math.ceil(chapter.count / BATCH_SIZE);
    // Enough parts that each stays within what one AI call reads
    const parts = Math.max(n, Math.ceil(chapter.text.length / MAX_LESSON_CHARS));
    const focuses = splitLesson(chapter.text, parts);
    for (let i = 0; i < n; i += 1) {
      batches.push({
        chapter,
        count: Math.min(BATCH_SIZE, chapter.count - i * BATCH_SIZE),
        // Spread this chapter's batches over all of its parts
        focus: focuses.length > n ? focuses.slice(Math.floor((i * focuses.length) / n), Math.floor(((i + 1) * focuses.length) / n)).join("\n") : focuses[i],
        difficulty: FINAL_DIFFICULTIES[(batches.length + i) % FINAL_DIFFICULTIES.length],
        avoid: existing.slice(-40).map((q) => String(q.question).slice(0, 140)),
      });
    }
  }
  await pool(batches, CONCURRENCY, runBatch);

  // Top-up: chapters still short of their share, most-short first
  for (
    let round = 0;
    round < MAX_TOP_UP_ROUNDS && collected.length < total && failures < batches.length + 2 && Date.now() - startedAt < TOP_UP_DEADLINE_MS;
    round += 1
  ) {
    const short = plan
      .map((c) => ({ chapter: c, missing: c.count - (perChapter.get(c.title) || 0) }))
      .filter((x) => x.missing > 0)
      .sort((a, b) => b.missing - a.missing);
    if (!short.length) break;
    const avoid = collected.slice(-120).map((q) => String(q.question).slice(0, 120));
    await pool(
      short.map((x, i) => ({
        chapter: x.chapter,
        count: Math.min(BATCH_SIZE, x.missing) + 2,
        focus: "",
        difficulty: FINAL_DIFFICULTIES[(round + i + 1) % FINAL_DIFFICULTIES.length],
        avoid,
      })),
      CONCURRENCY,
      runBatch
    );
  }

  if (!collected.length) {
    throw lastError || new Error("The AI did not return any usable questions. Please try again.");
  }
  const quiz = await saveBank({
    topicId: courseId,
    store: "course",
    questions: collected,
    shuffleCount: null,
    mode,
    extra: { generatedFrom: plan.map((c) => ({ chapterId: c.chapterId, title: c.title, count: perChapter.get(c.title) || 0 })) },
  });
  await finishJob(jobId, {
    status: "completed",
    error: "",
    progress: { done: collected.length, total },
    result: {
      added: collected.length,
      requested: total,
      bankTotal: quiz.questions.length,
      mode,
      finalAssessment: true,
      perChapter: plan.map((c) => ({ chapterId: c.chapterId, title: c.title, planned: c.count, added: perChapter.get(c.title) || 0 })),
      sample: collected.slice(0, 3),
    },
  });
}
