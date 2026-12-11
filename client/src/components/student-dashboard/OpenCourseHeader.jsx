"use client";

/**
 * Opened course (student dashboard, option 6):
 *   "← All my courses", the course card as a banner (Start / Continue learning + View Course),
 *   "What you get in this course" tiles, then the Chapters / Assignments & Case Studies /
 *   Simulations / Videos tabs. Numbers come from the live course outline and the
 *   student's Digital Hub progress, so they follow the admin panel.
 */
import SlimCourseCard, { WhatYouGet, useCourseProgress } from "./SlimCourseCard";
import OpenCourseTabs from "./OpenCourseTabs";
import { useCourseOutline } from "../course-outline/CourseOutlineTabs";
import { T } from "./theme";

export default function OpenCourseHeader({ course, imageSrc, category, studentId, locked, onBack, onView }) {
  const ref = course?.slug || course?._id;
  const { data: outline } = useCourseOutline("course", ref);
  const prog = useCourseProgress(studentId, course?._id, course?.overallProgress);
  const hubBase = `/digital-hub/${encodeURIComponent(ref)}`;

  const onStart = () => {
    const next = prog.chapters.find((c) => !c.isCompleted && !c.isLocked) || prog.chapters[0];
    const id = next?.chapterId || next?._id || outline?.chapters?.[0]?._id;
    window.location.assign(id ? `${hubBase}/${encodeURIComponent(id)}` : hubBase);
  };

  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onBack} className="self-start" style={{ border: 0, background: "transparent", padding: 0, fontSize: 14, fontWeight: 600, color: T.accentText, cursor: "pointer" }}>
        ← All my courses
      </button>
      <SlimCourseCard
        course={course}
        imageSrc={imageSrc}
        category={category}
        studentId={studentId}
        mode="banner"
        locked={locked}
        purchased
        progress={{ overallProgress: prog.percent, chapters: prog.chapters }}
        onStart={onStart}
        onView={onView}
      />
      {outline && outline.totals ? <WhatYouGet totals={outline.totals} exam={outline.exam} /> : null}
      <OpenCourseTabs course={course} studentId={studentId} progressChapters={prog.chapters} courseRef={ref} />
    </div>
  );
}
