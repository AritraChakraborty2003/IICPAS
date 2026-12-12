/**
 * Institute calendar + student notifications (mounted at /api/calendar).
 *
 * Admin (Bearer admin token, "class-management" permission):
 *   GET    /feed?from&to            everything: holidays/events + all live classes + webinars
 *   GET    /events                  admin-made entries only
 *   POST   /events                  create holiday / exam / event / notice / deadline
 *   PUT    /events/:id              edit
 *   DELETE /events/:id              delete
 *
 * Student (student cookie, own id only):
 *   GET    /student/:id?from&to     the student's calendar: their live classes,
 *                                   webinars, holidays and events for their courses
 *   GET    /student/:id/notifications   items for the bell icon
 *
 * Classes and webinars are read live from Class Management and Live Session,
 * so the calendar never has to be filled twice.
 */
import express from "express";
import mongoose from "mongoose";
import CalendarEvent from "../models/Calendar/CalendarEvent.js";
import ClassSession from "../models/ClassManagement/ClassSession.js";
import LiveSession from "../models/LiveSession/LiveSession.js";
import Student from "../models/Students.js";
import isStudent from "../middleware/isStudent.js";
import { requireAuth, requirePermission } from "../middleware/requireAuth.js";

const router = express.Router();
const DAY = 24 * 60 * 60 * 1000;
const TYPES = ["holiday", "exam", "event", "notice", "deadline"];
const PERMISSION = "class-management";

const clean = (v, max = 160) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max);

function range(req, defaultDaysBack = 45, defaultDaysAhead = 120) {
  const now = Date.now();
  let from = req.query.from ? new Date(req.query.from) : new Date(now - defaultDaysBack * DAY);
  let to = req.query.to ? new Date(req.query.to) : new Date(now + defaultDaysAhead * DAY);
  if (Number.isNaN(from.getTime())) from = new Date(now - defaultDaysBack * DAY);
  if (Number.isNaN(to.getTime())) to = new Date(now + defaultDaysAhead * DAY);
  if (to - from > 400 * DAY) to = new Date(from.getTime() + 400 * DAY); // keep queries small
  return { from, to };
}

/** "14:30", "2:30 PM", "02:30pm" -> [h, m] */
function parseTime(t) {
  const m = String(t || "").trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return [10, 0];
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const ap = (m[3] || "").toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  return [Math.min(h, 23), Math.min(min, 59)];
}

/** Webinar start as an absolute time (date is the IST calendar day, time is IST). */
function webinarStart(ws) {
  const d = new Date(ws.date);
  if (Number.isNaN(d.getTime())) return null;
  const ist = new Date(d.getTime() + 330 * 60 * 1000); // read the IST calendar day
  const [h, m] = parseTime(ws.time);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), h, m) - 330 * 60 * 1000);
}

function eventItem(e) {
  return {
    id: `event:${e._id}`,
    kind: e.type,
    title: e.title,
    description: e.description || "",
    start: e.start,
    end: e.end,
    allDay: Boolean(e.allDay),
    color: e.color || "",
    link: e.link || "",
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    notify: e.notifyStudents !== false,
  };
}

function classItem(c) {
  const now = new Date();
  const status = c.status === "cancelled" ? "cancelled" : now < new Date(c.startAt) ? "scheduled" : now >= new Date(c.endAt) ? "completed" : "live";
  return {
    id: `class:${c._id}`,
    kind: "class",
    title: c.title,
    description: [c.instructor ? `Trainer: ${c.instructor}` : "", (c.courses || []).map((x) => x && x.title).filter(Boolean).join(", ")].filter(Boolean).join(" · "),
    start: c.startAt,
    end: c.endAt,
    allDay: false,
    status,
    link: "/student-dashboard?tab=live-class",
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    notify: true,
  };
}

function webinarItem(w) {
  const start = webinarStart(w);
  if (!start) return null;
  return {
    id: `webinar:${w._id}`,
    kind: "webinar",
    title: w.title,
    description: [w.subtitle, w.instructor ? `Speaker: ${w.instructor}` : ""].filter(Boolean).join(" · "),
    start,
    end: new Date(start.getTime() + 60 * 60 * 1000),
    allDay: false,
    link: "/student-dashboard?tab=live",
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
    notify: true,
  };
}

async function eventsBetween(from, to, courseIds = null) {
  const q = { isActive: true, start: { $lte: to }, end: { $gte: from } };
  if (courseIds) q.$or = [{ audience: "all" }, { audience: "courses", courses: { $in: courseIds } }];
  return CalendarEvent.find(q).sort({ start: 1 }).lean();
}

async function webinarsBetween(from, to) {
  // webinar "date" is a calendar day: widen by a day each side, then filter exactly
  const rows = await LiveSession.find({ date: { $gte: new Date(from.getTime() - DAY), $lte: new Date(to.getTime() + DAY) } })
    .select("title subtitle instructor date time createdAt updatedAt")
    .lean();
  return rows.map(webinarItem).filter((w) => w && w.start >= from && w.start <= to);
}

/** Courses a student may see classes for (purchased + admin-unlocked). */
async function studentScope(studentId) {
  const student = await Student.findById(studentId).select("course batchId courseAccessOverrides liveClassAccessEnabled").lean();
  if (!student) return null;
  const ids = new Set((Array.isArray(student.course) ? student.course : []).map(String));
  (student.courseAccessOverrides || []).forEach((o) => {
    if (o && !o.isLocked && o.courseId) ids.add(String(o.courseId));
  });
  return {
    courseIds: [...ids].filter((id) => mongoose.Types.ObjectId.isValid(id)),
    batchId: student.batchId ? String(student.batchId) : null,
    liveClassAccess: student.liveClassAccessEnabled !== false,
  };
}

async function studentClasses(scope, from, to) {
  if (!scope.liveClassAccess || !scope.courseIds.length) return [];
  const rows = await ClassSession.find({
    isActive: true,
    courses: { $in: scope.courseIds },
    startAt: { $lte: to },
    endAt: { $gte: from },
  })
    .populate({ path: "courses", select: "title" })
    .select("title instructor courses batch startAt endAt status createdAt updatedAt")
    .lean();
  // same batch rule as the Live Class tab
  return rows
    .filter((c) => !Array.isArray(c.batch) || !c.batch.length || !scope.batchId || c.batch.some((b) => String(b) === scope.batchId))
    .map(classItem);
}

const sortByStart = (a, b) => new Date(a.start) - new Date(b.start);

/* ------------------------------------------------------------------ */
/* student                                                              */
/* ------------------------------------------------------------------ */

const ownId = (req, res) => {
  const id = req.params.id;
  if (!mongoose.Types.ObjectId.isValid(id) || String(req.user?.id || req.user?._id) !== String(id)) {
    res.status(403).json({ message: "Forbidden" });
    return null;
  }
  return id;
};

router.get("/student/:id", isStudent, async (req, res) => {
  try {
    const id = ownId(req, res);
    if (!id) return undefined;
    const scope = await studentScope(id);
    if (!scope) return res.status(404).json({ message: "Student not found" });
    const { from, to } = range(req);
    const [events, classes, webinars] = await Promise.all([eventsBetween(from, to, scope.courseIds), studentClasses(scope, from, to), webinarsBetween(from, to)]);
    return res.json({ from, to, items: [...events.map(eventItem), ...classes, ...webinars].sort(sortByStart) });
  } catch (err) {
    console.error("[calendar] student feed", err);
    return res.status(500).json({ message: "Could not load the calendar" });
  }
});

router.get("/student/:id/notifications", isStudent, async (req, res) => {
  try {
    const id = ownId(req, res);
    if (!id) return undefined;
    const scope = await studentScope(id);
    if (!scope) return res.status(404).json({ message: "Student not found" });
    const now = new Date();
    const [events, classes, webinars] = await Promise.all([
      eventsBetween(new Date(now.getTime() - DAY), new Date(now.getTime() + 30 * DAY), scope.courseIds),
      studentClasses(scope, new Date(now.getTime() - 2 * 60 * 60 * 1000), new Date(now.getTime() + 3 * DAY)),
      webinarsBetween(now, new Date(now.getTime() + 7 * DAY)),
    ]);
    const fmt = (d) =>
      new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    const fmtDay = (d) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
    const label = { holiday: "Holiday", exam: "Exam", event: "Event", notice: "Notice", deadline: "Deadline", class: "Live class", webinar: "Live session" };
    const items = [
      // institute entries: shown from when they are posted until they end (max 30 days ahead)
      ...events
        .filter((e) => e.notifyStudents !== false && (new Date(e.start) <= new Date(now.getTime() + 30 * DAY)))
        .map(eventItem),
      ...classes.filter((c) => c.status !== "completed" && c.status !== "cancelled"),
      ...webinars,
    ].map((it) => ({
      id: it.id,
      kind: it.kind,
      label: label[it.kind] || "Update",
      title: it.title,
      message:
        it.kind === "class" && it.status === "live"
          ? "Live now - join from the Live Class tab"
          : it.allDay
            ? `${fmtDay(it.start)}${new Date(it.end) - new Date(it.start) > DAY ? ` to ${fmtDay(it.end)}` : ""}`
            : fmt(it.start),
      description: it.description,
      start: it.start,
      link: it.link,
      // newest change first; a student's "last seen" time is kept in the browser
      stamp: new Date(Math.max(new Date(it.updatedAt || it.createdAt || it.start).getTime(), 0)),
    }));
    items.sort((a, b) => new Date(a.start) - new Date(b.start));
    return res.json({ now, items });
  } catch (err) {
    console.error("[calendar] notifications", err);
    return res.status(500).json({ message: "Could not load notifications" });
  }
});

/* ------------------------------------------------------------------ */
/* admin                                                                */
/* ------------------------------------------------------------------ */

function readEventBody(body = {}) {
  const title = clean(body.title);
  const type = TYPES.includes(body.type) ? body.type : "event";
  const allDay = body.allDay !== false && body.allDay !== "false";
  const start = new Date(body.start);
  let end = body.end ? new Date(body.end) : new Date(start);
  if (!title) return { error: "Title is required" };
  if (Number.isNaN(start.getTime())) return { error: "A valid start date is required" };
  if (Number.isNaN(end.getTime()) || end < start) end = new Date(start);
  const courses = (Array.isArray(body.courses) ? body.courses : []).filter((c) => mongoose.Types.ObjectId.isValid(c));
  return {
    doc: {
      title,
      description: String(body.description || "").slice(0, 2000),
      type,
      start,
      end,
      allDay,
      color: /^#[0-9a-f]{3,8}$/i.test(body.color || "") ? body.color : "",
      link: clean(body.link, 400),
      audience: body.audience === "courses" && courses.length ? "courses" : "all",
      courses: body.audience === "courses" ? courses : [],
      notifyStudents: body.notifyStudents !== false && body.notifyStudents !== "false",
      isActive: body.isActive !== false && body.isActive !== "false",
    },
  };
}

router.get("/feed", requireAuth, requirePermission(PERMISSION, "read"), async (req, res) => {
  try {
    const { from, to } = range(req, 60, 180);
    const [events, classes, webinars] = await Promise.all([
      CalendarEvent.find({ start: { $lte: to }, end: { $gte: from } }).populate({ path: "courses", select: "title" }).lean(),
      ClassSession.find({ startAt: { $lte: to }, endAt: { $gte: from }, isActive: true })
        .populate({ path: "courses", select: "title" })
        .select("title instructor courses startAt endAt status createdAt updatedAt")
        .lean(),
      webinarsBetween(from, to),
    ]);
    const items = [
      ...events.map((e) => ({ ...eventItem(e), raw: e })),
      ...classes.map((c) => ({ ...classItem(c), link: "" })),
      ...webinars.map((w) => ({ ...w, link: "" })),
    ].sort(sortByStart);
    return res.json({ from, to, items });
  } catch (err) {
    console.error("[calendar] admin feed", err);
    return res.status(500).json({ message: "Could not load the calendar" });
  }
});

router.get("/events", requireAuth, requirePermission(PERMISSION, "read"), async (req, res) => {
  const rows = await CalendarEvent.find({}).sort({ start: -1 }).limit(500).populate({ path: "courses", select: "title" }).lean();
  res.json(rows);
});

router.post("/events", requireAuth, requirePermission(PERMISSION, "add"), async (req, res) => {
  try {
    const { doc, error } = readEventBody(req.body);
    if (error) return res.status(400).json({ message: error });
    const row = await CalendarEvent.create({ ...doc, createdBy: clean(req.user?.name || req.user?.email || "", 80) });
    return res.status(201).json(row);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.put("/events/:id", requireAuth, requirePermission(PERMISSION, "update"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid id" });
    const { doc, error } = readEventBody(req.body);
    if (error) return res.status(400).json({ message: error });
    const row = await CalendarEvent.findByIdAndUpdate(req.params.id, doc, { new: true });
    if (!row) return res.status(404).json({ message: "Not found" });
    return res.json(row);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

router.delete("/events/:id", requireAuth, requirePermission(PERMISSION, "delete"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid id" });
    await CalendarEvent.findByIdAndDelete(req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
});

export default router;
