"use client";
// Student dashboard › Final Assessment. One assessment per course, on the WHOLE
// course. The student only picks a course (and then a level); the number of
// questions and the time are set by the admin for each course.
import FinalAssessmentCourses from "@/components/final-assessment/FinalAssessmentCourses";

export default function FinalAssessmentTab() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-emerald-50 p-4 pt-8 text-gray-800 md:p-6 md:pt-10">
      <div className="mb-7 rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-slate-50 to-emerald-50 p-5 shadow-[0_20px_55px_rgba(15,23,42,0.08)] md:p-7">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-700">Assessment Center</p>
        <h1 className="mb-3 mt-2 text-4xl font-bold text-slate-900">Final Assessment</h1>
        <p className="text-base text-slate-600">
          The assessment covers the whole course: every chapter and topic you have studied. Choose a completed course,
          pick your level and start. Passing earns your IICPA Private Limited certificate with QR verification.
        </p>
      </div>
      <FinalAssessmentCourses />
    </div>
  );
}
