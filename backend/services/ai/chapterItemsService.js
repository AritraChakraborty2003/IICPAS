// Assignments / case studies generated from a lesson (topic editor › AI ›
// Assignment / Case Study) and saved to the lesson's chapter in the same
// format as the Assignment / Case Study builders: title, description, rich
// content, tasks and an optional MCQ question set. Each item is saved as soon
// as it is written, so a late failure never loses the finished ones.
import AiJob from "../../models/AiJob.js";
import Assignment from "../../models/Assignment.js";
import CaseStudy from "../../models/CaseStudy.js";
import { claudeEnabled, generateWithClaude, describeClaudeError } from "./claudeAiService.js";
import { buildChapterItemsPlanPrompt, buildChapterItemPrompt } from "./aiPrompts.js";
import { parseJsonLoose, sanitizeHtml, stripCodeFences } from "../../utils/aiText.js";

export const MAX_ITEMS = 10;
export const MAX_ITEM_QUESTIONS = 20;
const CONCURRENCY = 5;
const MAX_LESSON_CHARS = 14000;

export const ITEM_MODELS = { assignment: Assignment, "case-study": CaseStudy };
const LABEL = { assignment: "assignment", "case-study": "case study" };

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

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

const setProgress = (jobId, progress) =>
  AiJob.updateOne({ _id: jobId, status: "pending" }, { $set: { progress } }).catch(() => {});

const finishJob = (jobId, update) =>
  AiJob.updateOne({ _id: jobId, status: "pending" }, { $set: { ...update, completedAt: new Date() } });

const toQuestion = (q) => {
  const options = (Array.isArray(q?.options) ? q.options : []).map((o) => clean(o, 300)).filter(Boolean).slice(0, 4);
  const question = clean(q?.question, 600);
  const idx = Number(q?.answer);
  if (!question || options.length !== 4 || new Set(options.map((o) => o.toLowerCase())).size !== 4) return null;
  if (!Number.isInteger(idx) || idx < 0 || idx > 3) return null;
  // Builders and the student portal store the correct option's text
  return { question, options, correctAnswer: options[idx], explanation: clean(q?.explanation, 600), type: "mcq" };
};

/** Raw AI JSON -> Assignment / CaseStudy fields (null when unusable) */
const toRecord = (raw, fallbackTitle, questionCount) => {
  const data = parseJsonLoose(raw);
  if (!data || typeof data !== "object") return null;
  const html = sanitizeHtml(stripCodeFences(String(data.html || "")));
  if (html.replace(/<[^>]*>/g, "").trim().length < 200) return null;
  const tasks = (Array.isArray(data.tasks) ? data.tasks : [])
    .map((t, i) => ({ taskName: clean(t?.taskName, 120), instructions: clean(t?.instructions, 2000), order: i }))
    .filter((t) => t.taskName && t.instructions)
    .slice(0, 8);
  const questions = questionCount ? (Array.isArray(data.questions) ? data.questions : []).map(toQuestion).filter(Boolean).slice(0, questionCount) : [];
  return {
    title: clean(data.title, 200) || fallbackTitle,
    description: clean(String(data.description || "").replace(/<[^>]*>/g, " "), 800),
    tasks,
    content: [{ type: "rich", richTextContent: html, order: 0 }],
    questionSets: questions.length
      ? [
          {
            name: "Check your understanding",
            description: `${questions.length} multiple-choice questions generated with AI from the lesson.`,
            questions,
            totalQuestions: questions.length,
            order: 0,
          },
        ]
      : [],
  };
};

/**
 * Start generating `count` assignments / case studies for a chapter. Returns
 * the pending job at once; the admin UI polls it (progress = items saved).
 */
export const startChapterItemsJob = async ({ kind, count, questionCount, chapterId, ctx, lessonText, userId }) => {
  if (!claudeEnabled()) {
    throw Object.assign(new Error("Generating assignments and case studies needs Claude. Set ANTHROPIC_API_KEY in backend/.env."), { status: 400 });
  }
  const job = await AiJob.create({
    type: "chapter-items",
    input: { kind, count, questionCount, chapterId },
    progress: { done: 0, total: count, stage: "planning" },
    createdBy: userId || null,
  });
  runItems(job._id, { kind, count, questionCount, chapterId, ctx, lessonText: lessonText.slice(0, MAX_LESSON_CHARS) }).catch(async (err) => {
    console.error(`Chapter items job ${job._id} failed:`, err?.message || err);
    await finishJob(job._id, { status: "failed", error: describeClaudeError(err) }).catch(() => {});
  });
  return job;
};

async function runItems(jobId, { kind, count, questionCount, chapterId, ctx, lessonText }) {
  const Model = ITEM_MODELS[kind];
  const existing = await Model.find({ chapterId, isActive: true }).select("title order").lean();
  const existingTitles = existing.map((e) => e.title).filter(Boolean);
  let nextOrder = existing.reduce((m, e) => Math.max(m, Number(e.order) || 0), 0) + 1;
  const base = { ...ctx, lessonText, count, questionCount };

  // 1. Distinct titles + focus for every item (fast, low effort)
  const planRaw = await generateWithClaude({ prompt: buildChapterItemsPlanPrompt(kind, { ...base, existingTitles }), json: true, effort: "low" });
  const seen = new Set(existingTitles.map(key));
  const plan = [];
  for (const it of parseJsonLoose(planRaw)?.items || []) {
    const title = clean(it?.title, 200);
    if (!title || seen.has(key(title))) continue;
    seen.add(key(title));
    plan.push({ title, focus: clean(it?.focus, 400) });
    if (plan.length >= count) break;
  }
  while (plan.length < count) plan.push({ title: `${ctx.title || "Lesson"} - ${LABEL[kind]} ${plan.length + 1}`, focus: "" });

  // 2. Write and save each item
  const created = [];
  const failed = [];
  let lastError = null;
  await setProgress(jobId, { done: 0, total: count, stage: "writing" });
  await pool(plan, CONCURRENCY, async (p) => {
    try {
      const raw = await generateWithClaude({
        prompt: buildChapterItemPrompt(kind, { ...base, title: p.title, focus: p.focus }),
        json: true,
        effort: "low",
      });
      const record = toRecord(raw, p.title, questionCount);
      if (!record) throw new Error("The AI returned an incomplete result.");
      const doc = await Model.create({ ...record, chapterId, order: nextOrder++ });
      created.push({ _id: String(doc._id), title: doc.title, tasks: record.tasks.length, questions: record.questionSets[0]?.questions.length || 0 });
    } catch (err) {
      lastError = err;
      failed.push(p.title);
      console.warn(`Chapter item failed (job ${jobId}, "${p.title}"):`, err?.message || err);
    }
    await setProgress(jobId, { done: created.length + failed.length, total: count, stage: "writing" });
  });

  if (!created.length) throw lastError || new Error("The AI did not return any usable result. Please try again.");

  await finishJob(jobId, {
    status: "completed",
    error: "",
    progress: { done: count, total: count, stage: "done" },
    result: { kind, requested: count, created, failed },
  });
}
