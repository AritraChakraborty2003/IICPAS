/**
 * Live course outline for the public course pages, the syllabus PDF and the
 * brochure PDF.
 *
 * Everything is read straight from the course editor's data (courses,
 * chapters, topics, case studies, assignments, Final Assessment bank), so the
 * course page tabs and the downloaded PDFs change as soon as the content team
 * edits or publishes something in the admin panel. Nothing is cached here.
 */
import mongoose from "mongoose";
import { createRequire } from "module";
import Course from "../models/Content/Course.js";
import Chapter from "../models/Content/Chapter.js";
import "../models/Content/Topic.js";
import Quiz from "../models/Content/Quiz.js";
import CaseStudy from "../models/CaseStudy.js";
import Assignment from "../models/Assignment.js";
import GroupPricing from "../models/GroupPricing.js";

const require = createRequire(import.meta.url);

// Chapters that are not part of the teaching syllabus (exam / certificate holders).
const HIDDEN_CHAPTER_RE = /final\s*assessment/i;

const DEFAULT_EXAM = {
  questionsPerAttempt: 30,
  durationMinutes: 30,
  passPercent: 60,
  levels: [1, 2, 3],
  maxAttemptsPerLevel: 3,
  cooldownMinutesAfterFail: 60,
  negativeMarking: false,
};

const isObjectId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));

export const stripHtml = (html) =>
  String(html || "")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();

const clean = (v) => String(v || "").replace(/\s+/g, " ").trim();

function isLiveChapter(ch) {
  if (!ch || !ch.title) return false;
  // Chapter status is stored as "Active"/"active" or "Inactive"/"inactive".
  if (ch.status && String(ch.status).toLowerCase() === "inactive") return false;
  if (ch.publishAt && new Date(ch.publishAt) > new Date()) return false;
  return !HIDDEN_CHAPTER_RE.test(ch.title);
}

/** Simulation titles inside one case study / assignment (same rules as the Digital Hub). */
function simulationsOf(source, sourceKind) {
  const out = [];
  (source.simulations || []).forEach((s, i) =>
    out.push({ title: clean(s.title) || `Practice simulation ${i + 1}`, kind: "experiment", sourceKind, sourceTitle: clean(source.title) }),
  );
  (source.topicSimulations || []).forEach((l, i) => {
    if (l && l.url) out.push({ title: clean(l.title) || `Portal simulation ${i + 1}`, kind: "portal", sourceKind, sourceTitle: clean(source.title) });
  });
  (source.simulationGroups || []).forEach((g, i) => {
    if (g && g.slots && g.slots.length)
      out.push({
        title: clean(g.name) || `Simulation set ${i + 1}`,
        kind: "set",
        steps: g.slots.map((s) => clean(s.title)).filter(Boolean),
        sourceKind,
        sourceTitle: clean(source.title),
      });
  });
  return out;
}

// Task headings such as "Task to Complete:" or "Activity to Perform:" are
// instructions, not names, so they are counted but not listed.
const GENERIC_TASK_RE = /^(task|tasks|activity|activities|assignment|assignments|case study|question|questions)\b[^.]{0,30}$/i;
// "Case Study 1", "Assignments 2", "Assignment" carry no information of their own.
export const isGenericPracticeTitle = (t) => /^(case\s*stud(y|ies)|assignments?)\s*\d*$/i.test(String(t || "").trim());

function practiceItem(doc, kind) {
  const allTasks = (doc.tasks || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map((t) => clean(t.taskName)).filter(Boolean);
  return {
    taskCount: allTasks.length,
    generic: isGenericPracticeTitle(doc.title),
    _id: String(doc._id),
    kind, // "caseStudy" | "assignment"
    title: clean(doc.title),
    description: stripHtml(doc.description).slice(0, 400),
    tasks: allTasks.filter((t) => !GENERIC_TASK_RE.test(t.replace(/[:\-–]+$/, "").trim())),
    questionSets: (doc.questionSets || []).length,
    questions: (doc.questionSets || []).reduce((n, qs) => n + ((qs && qs.questions) || []).length, 0),
    simulations: simulationsOf(doc, kind).length,
  };
}

/** Final Assessment rules for a course (per-course bank settings win). */
export async function examInfo(courseId) {
  const info = { ...DEFAULT_EXAM, available: false, bankQuestions: 0 };
  try {
    const config = require("../finalAssessment/config/finalAssessment.config");
    const e = config.exam || {};
    info.questionsPerAttempt = e.questionsPerAttempt || info.questionsPerAttempt;
    info.durationMinutes = e.durationMinutes || info.durationMinutes;
    info.passPercent = e.passPercent || info.passPercent;
    info.levels = Object.keys(e.levels || { 1: 1, 2: 1, 3: 1 }).map(Number);
    info.maxAttemptsPerLevel = (e.maxAttemptsPerLevel && e.maxAttemptsPerLevel[1]) || info.maxAttemptsPerLevel;
    info.cooldownMinutesAfterFail = e.cooldownMinutesAfterFail ?? info.cooldownMinutesAfterFail;
    info.negativeMarking = Boolean(e.negativeMarkPerWrong);
    const bank = require("../finalAssessment/services/bankService");
    const rules = await bank.examRules(courseId);
    info.questionsPerAttempt = rules.questionsPerAttempt;
    info.durationMinutes = rules.durationMinutes;
  } catch (_) {
    /* Final Assessment module not configured: defaults are fine */
  }
  try {
    if (mongoose.connection && mongoose.connection.db && isObjectId(courseId)) {
      const doc = await mongoose.connection.db
        .collection("fa_question_banks")
        .findOne({ course: new mongoose.Types.ObjectId(String(courseId)) }, { projection: { questions: 1 } });
      info.bankQuestions = ((doc && doc.questions) || []).length;
    }
  } catch (_) {
    /* ignore */
  }
  info.available = info.bankQuestions >= info.questionsPerAttempt;
  return info;
}

async function findCourse(idOrSlug) {
  const key = String(idOrSlug || "").trim();
  if (!key) return null;
  return isObjectId(key) ? Course.findById(key).lean() : Course.findOne({ slug: key }).lean();
}

/**
 * Outline of one course:
 * { _id, title, slug, category, level, duration, price, image, description,
 *   certificateImage, pricing, chapters:[{ _id, title, topics:[..], caseStudies:[..],
 *   assignments:[..], simulations:[..] }], totals:{..}, exam:{..} }
 */
export async function buildCourseOutline(idOrSlug, { course: preloaded } = {}) {
  const course = preloaded || (await findCourse(idOrSlug));
  if (!course) return null;

  const chapterIds = (course.chapters || []).map((c) => (c && c._id ? c._id : c));
  const chapterDocs = await Chapter.find({ _id: { $in: chapterIds } })
    .populate({ path: "topics", select: "title order" })
    .lean();
  const byId = new Map(chapterDocs.map((c) => [String(c._id), c]));
  // Keep the order the content team arranged in the course editor.
  const chapters = chapterIds.map((id) => byId.get(String(id))).filter(isLiveChapter);
  const liveIds = chapters.map((c) => c._id);

  const [caseStudies, assignments] = await Promise.all([
    CaseStudy.find({ chapterId: { $in: liveIds }, isActive: { $ne: false } })
      .select("title description chapterId order tasks.taskName tasks.order questionSets simulations.title topicSimulations simulationGroups")
      .sort({ order: 1, createdAt: 1 })
      .lean(),
    Assignment.find({ chapterId: { $in: liveIds }, isActive: { $ne: false } })
      .select("title description chapterId order tasks.taskName tasks.order questionSets simulations.title topicSimulations simulationGroups")
      .sort({ order: 1, createdAt: 1 })
      .lean(),
  ]);

  const group = (rows) => {
    const m = new Map();
    rows.forEach((r) => {
      const k = String(r.chapterId);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    });
    return m;
  };
  // Practice MCQs = questions students see per topic (shuffleCount), summed per chapter
  const topicIds = chapters.flatMap((ch) => (ch.topics || []).map((t) => t && t._id).filter(Boolean));
  const mcqByTopic = new Map();
  if (topicIds.length) {
    try {
      const rows = await Quiz.aggregate([
        { $match: { topic: { $in: topicIds } } },
        // MCQs a student actually sees on the topic = shuffleCount (default 5),
        // never more than the topic's bank holds. The bank itself is not counted.
        {
          $project: {
            topic: 1,
            bank: { $size: { $ifNull: ["$questions", []] } },
            shown: { $max: [1, { $ifNull: ["$shuffleCount", 5] }] },
          },
        },
        { $project: { topic: 1, n: { $cond: [{ $gt: ["$bank", 0] }, { $min: ["$bank", "$shown"] }, 0] } } },
      ]);
      rows.forEach((r) => mcqByTopic.set(String(r.topic), (mcqByTopic.get(String(r.topic)) || 0) + r.n));
    } catch (_) {
      /* counts are optional */
    }
  }

  const csByCh = group(caseStudies);
  const asByCh = group(assignments);

  const outlineChapters = chapters.map((ch, idx) => {
    const cs = csByCh.get(String(ch._id)) || [];
    const as = asByCh.get(String(ch._id)) || [];
    const topics = (ch.topics || [])
      .filter((t) => t && t.title)
      .map((t) => clean(t.title));
    const liveTopics = (ch.topics || []).filter((t) => t && t.title);
    return {
      _id: String(ch._id),
      number: idx + 1,
      title: clean(ch.title),
      topics,
      topicIds: liveTopics.map((t) => String(t._id)),
      mcqs: liveTopics.reduce((n, t) => n + (mcqByTopic.get(String(t._id)) || 0), 0),
      caseStudies: cs.map((d) => practiceItem(d, "caseStudy")),
      assignments: as.map((d) => practiceItem(d, "assignment")),
      simulations: [...cs.map((d) => simulationsOf(d, "caseStudy")), ...as.map((d) => simulationsOf(d, "assignment"))].flat(),
    };
  });

  // Simulations the admin attached directly to the course (course editor "Simulator" list)
  const courseSimulations = (course.simulations || [])
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((s) => ({ title: clean(s.title), description: stripHtml(s.description).slice(0, 300) }))
    .filter((s) => s.title);

  const totals = outlineChapters.reduce(
    (t, ch) => ({
      chapters: t.chapters + 1,
      topics: t.topics + ch.topics.length,
      caseStudies: t.caseStudies + ch.caseStudies.length,
      assignments: t.assignments + ch.assignments.length,
      simulations: t.simulations + ch.simulations.length,
      mcqs: t.mcqs + (ch.mcqs || 0),
    }),
    { chapters: 0, topics: 0, caseStudies: 0, assignments: 0, simulations: courseSimulations.length, mcqs: 0 },
  );

  return {
    _id: String(course._id),
    title: clean(course.title),
    slug: course.slug || "",
    category: course.category || "",
    level: course.level || "",
    duration: course.duration || "",
    price: course.price || 0,
    image: course.image || "",
    certificateImage: course.certificateImage || "",
    description: stripHtml(course.description),
    examCertText: stripHtml(course.examCert),
    pricing: course.pricing || null,
    chapters: outlineChapters,
    courseSimulations,
    totals,
    exam: await examInfo(course._id),
    generatedAt: new Date().toISOString(),
  };
}

async function findGroup(idOrSlug) {
  const key = String(idOrSlug || "").trim();
  if (!key) return null;
  const q = isObjectId(key) ? GroupPricing.findById(key) : GroupPricing.findOne({ slug: key });
  return q.lean();
}

/** Outline of a group / combo package (e.g. CCA Level-I): one outline per included course. */
export async function buildGroupOutline(idOrSlug) {
  const pkg = await findGroup(idOrSlug);
  if (!pkg) return null;
  const ids = (pkg.courseIds || []).map((c) => (c && c._id ? c._id : c)).filter(Boolean);
  const courseDocs = await Course.find({ _id: { $in: ids } }).lean();
  const byId = new Map(courseDocs.map((c) => [String(c._id), c]));
  const courses = [];
  for (const id of ids) {
    const c = byId.get(String(id));
    if (c) courses.push(await buildCourseOutline(null, { course: c }));
  }
  const totals = courses.reduce(
    (t, c) => {
      Object.keys(t).forEach((k) => {
        t[k] += (c.totals && c.totals[k]) || 0;
      });
      return t;
    },
    { chapters: 0, topics: 0, caseStudies: 0, assignments: 0, simulations: 0, mcqs: 0 },
  );
  return {
    _id: String(pkg._id),
    isPackage: true,
    title: clean(pkg.groupName),
    slug: pkg.slug || "",
    level: pkg.level || "",
    description: stripHtml(pkg.description),
    image: pkg.image || "",
    price: pkg.groupPrice || 0,
    pricing: pkg.pricing || null,
    certificateImage: (pkg.certificate && pkg.certificate.image) || "",
    duration: pkg.duration || "",
    courses,
    totals: { ...totals, courses: courses.length },
    generatedAt: new Date().toISOString(),
  };
}
