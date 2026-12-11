import mongoose from "mongoose";

/**
 * Institute calendar entries created by admins (Session Management › Calendar):
 * holidays, exams, events, notices, deadlines. Live classes and webinars are
 * NOT stored here – the calendar reads them from Class Management and Live
 * Session, so there is only one place to schedule them.
 */
const calendarEventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: "", maxlength: 2000 },
    type: {
      type: String,
      enum: ["holiday", "exam", "event", "notice", "deadline"],
      default: "event",
    },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    allDay: { type: Boolean, default: true },
    color: { type: String, default: "" }, // optional override, e.g. "#e11d48"
    link: { type: String, default: "" }, // optional "more info" link
    // Who sees it: everyone, or only students of these courses.
    audience: { type: String, enum: ["all", "courses"], default: "all" },
    courses: [{ type: mongoose.Schema.Types.ObjectId, ref: "Course" }],
    notifyStudents: { type: Boolean, default: true }, // show in the bell
    isActive: { type: Boolean, default: true },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true }
);

calendarEventSchema.index({ start: 1, end: 1 });

export default mongoose.models.CalendarEvent ||
  mongoose.model("CalendarEvent", calendarEventSchema);
