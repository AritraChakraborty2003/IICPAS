/**
 * Live / recorded class attendance (mounted at /api/attendance).
 *   POST /mark                         student: { itemId, itemKind: "class"|"session", mode: "live"|"recorded" }
 *   GET  /student/:id/summary          student: own live + recorded attendance counts
 *   GET  /admin/item/:itemId           admin (class-management): who joined / watched one class
 *   GET  /admin/students/:studentId    admin (class-management): one student's attendance list
 */
import express from "express";
import mongoose from "mongoose";
import isStudent from "../middleware/isStudent.js";
import { requireAuth, requirePermission } from "../middleware/requireAuth.js";
import ClassAttendance from "../models/Attendance/ClassAttendance.js";
import ClassSession from "../models/ClassManagement/ClassSession.js";
import LiveSession from "../models/LiveSession/LiveSession.js";
import Student from "../models/Students.js";

const router = express.Router();
const PERMISSION = "class-management";
const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));
const studentIdOf = (req) => String(req.user?.id || req.user?._id || "");

router.post("/mark", isStudent, async (req, res) => {
  try {
    const studentId = studentIdOf(req);
    const { itemId, itemKind = "class", mode } = req.body || {};
    if (!isId(studentId) || !isId(itemId) || !["live", "recorded"].includes(mode) || !["class", "session"].includes(itemKind)) {
      return res.status(400).json({ message: "Invalid attendance request" });
    }
    const item =
      itemKind === "class"
        ? await ClassSession.findById(itemId).select("title courses chapters").lean()
        : await LiveSession.findById(itemId).select("title courseIds courseId chapterIds chapterId").lean();
    if (!item) return res.status(404).json({ message: "Class not found" });
    const courseIds = itemKind === "class" ? item.courses || [] : [...(item.courseIds || []), ...(item.courseId ? [item.courseId] : [])];
    const chapterIds = itemKind === "class" ? item.chapters || [] : [...(item.chapterIds || []), ...(item.chapterId ? [item.chapterId] : [])];
    const now = new Date();
    await ClassAttendance.updateOne(
      { studentId, itemId, mode },
      {
        $setOnInsert: { studentId, itemId, mode, firstAt: now },
        $set: { itemKind, title: item.title || "", courseIds, chapterIds, lastAt: now },
        $inc: { views: 1 },
      },
      { upsert: true }
    );
    return res.json({ success: true });
  } catch (err) {
    console.error("[attendance] mark", err);
    return res.status(500).json({ message: "Could not record attendance" });
  }
});

router.get("/student/:id/summary", isStudent, async (req, res) => {
  try {
    const id = req.params.id;
    if (!isId(id) || studentIdOf(req) !== String(id)) return res.status(403).json({ message: "Forbidden" });
    const student = await Student.findById(id).select("course courseAccessOverrides").lean();
    if (!student) return res.status(404).json({ message: "Student not found" });
    const courseIds = new Set((student.course || []).map(String));
    (student.courseAccessOverrides || []).forEach((o) => o && !o.isLocked && o.courseId && courseIds.add(String(o.courseId)));
    const ids = [...courseIds].filter(isId);
    const now = new Date();
    const [held, rows] = await Promise.all([
      ids.length ? ClassSession.countDocuments({ isActive: { $ne: false }, courses: { $in: ids }, startAt: { $lte: now } }) : 0,
      ClassAttendance.find({ studentId: id }).select("itemId mode").lean(),
    ]);
    const live = new Set(rows.filter((r) => r.mode === "live").map((r) => String(r.itemId))).size;
    const recorded = new Set(rows.filter((r) => r.mode === "recorded").map((r) => String(r.itemId))).size;
    return res.json({ success: true, classesHeld: held, liveAttended: live, recordedWatched: recorded });
  } catch (err) {
    console.error("[attendance] summary", err);
    return res.status(500).json({ message: "Could not load attendance" });
  }
});

router.get("/admin/item/:itemId", requireAuth, requirePermission(PERMISSION, "read"), async (req, res) => {
  try {
    if (!isId(req.params.itemId)) return res.status(400).json({ message: "Invalid id" });
    const rows = await ClassAttendance.find({ itemId: req.params.itemId })
      .populate({ path: "studentId", select: "name email phone" })
      .sort({ firstAt: 1 })
      .lean();
    return res.json({
      success: true,
      live: rows.filter((r) => r.mode === "live"),
      recorded: rows.filter((r) => r.mode === "recorded"),
    });
  } catch (err) {
    console.error("[attendance] admin item", err);
    return res.status(500).json({ message: "Could not load attendance" });
  }
});

router.get("/admin/students/:studentId", requireAuth, requirePermission(PERMISSION, "read"), async (req, res) => {
  try {
    if (!isId(req.params.studentId)) return res.status(400).json({ message: "Invalid id" });
    const rows = await ClassAttendance.find({ studentId: req.params.studentId }).sort({ firstAt: -1 }).lean();
    return res.json({ success: true, rows });
  } catch (err) {
    console.error("[attendance] admin student", err);
    return res.status(500).json({ message: "Could not load attendance" });
  }
});

export default router;
