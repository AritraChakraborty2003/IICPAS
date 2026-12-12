import mongoose from "mongoose";

/**
 * Who joined a live class / watched a recording, recorded when a logged-in
 * student clicks Join (live) or Watch (recorded) in the student portal.
 * One row per student + class + mode; repeat clicks update lastAt and views.
 */
const classAttendanceSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true }, // ClassSession or LiveSession _id
    itemKind: { type: String, enum: ["class", "session"], default: "class" },
    mode: { type: String, enum: ["live", "recorded"], required: true },
    title: { type: String, default: "" },
    courseIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Course" }],
    chapterIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Chapter" }],
    firstAt: { type: Date, default: Date.now },
    lastAt: { type: Date, default: Date.now },
    views: { type: Number, default: 1 },
  },
  { timestamps: true }
);

classAttendanceSchema.index({ studentId: 1, itemId: 1, mode: 1 }, { unique: true, name: "student_item_mode_unique" });

export default mongoose.models.ClassAttendance || mongoose.model("ClassAttendance", classAttendanceSchema);
