"use client";

/**
 * Slim horizontal course card (option 6). Used in two places:
 *   mode="list"   – My Courses list: buttons "Open Course" + "View Course"
 *   mode="banner" – top of an opened course: buttons "Start/Continue learning" + "View Course"
 * Any uploaded course picture is fitted into the fixed picture slot
 * (object-fit: cover), whatever its size or shape.
 * Progress is the student's live Digital Hub progress.
 */
import { useEffect, useState } from "react";
import axios from "axios";
import { T, GoldBar, clampPct, statusLine, courseCode } from "./theme";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

export function useCourseProgress(studentId, courseId, fallback = 0) {
  const [p, setP] = useState(null);
  useEffect(() => {
    if (!studentId || !courseId) return;
    let off = false;
    axios
      .get(`${API}/api/v1/students/${studentId}/digital-hub-progress/${courseId}`, { withCredentials: true })
      .then((r) => !off && setP(r.data || null))
      .catch(() => !off && setP(null));
    return () => {
      off = true;
    };
  }, [studentId, courseId]);
  return {
    percent: clampPct(p?.overallProgress ?? fallback),
    chapters: p?.chapters || [],
  };
}

export default function SlimCourseCard({
  course,
  imageSrc,
  category,
  studentId,
  mode = "list",
  locked = false,
  purchased = true,
  onOpen,
  onView,
  onStart,
  onBuy,
  extra = null,
  progress = null, // pre-loaded Digital Hub progress (skips the fetch)
}) {
  const fetched = useCourseProgress(progress ? null : studentId, purchased && !progress ? course?._id : null, course?.overallProgress);
  const percent = progress ? clampPct(progress.overallProgress) : fetched.percent;
  const progressChapters = progress ? progress.chapters || [] : fetched.chapters;
  const chapters = Array.isArray(course?.chapters) ? course.chapters : [];
  const chapterCount = chapters.length || Number(course?.totalChapters || 0);
  const topicCount =
    progressChapters.reduce((s, c) => s + Number(c.totalTopicCount || 0), 0) ||
    chapters.reduce((s, c) => s + (Array.isArray(c?.topics) ? c.topics.length : 0), 0);
  const [imgOk, setImgOk] = useState(Boolean(imageSrc));
  const banner = mode === "banner";

  const tag = locked ? { t: "Locked", bg: "#e11d48" } : purchased ? { t: "Enrolled", bg: "#059669" } : { t: "Available", bg: "#0f172a" };

  return (
    <article
      className="flex flex-col gap-4 md:flex-row md:items-stretch"
      style={{
        background: "#fff",
        border: `1px solid ${banner ? "#d6e0f0" : T.border}`,
        borderRadius: 16,
        padding: 12,
        boxShadow: banner ? "0 6px 18px -10px rgba(46,75,124,.35)" : "0 1px 3px rgba(15,23,42,.06)",
      }}
    >
      {/* picture: fixed slot, any upload is fitted with object-fit cover */}
      <div className="relative w-full shrink-0 overflow-hidden md:w-[170px]" style={{ height: banner ? 118 : 104, borderRadius: 12, background: T.hero }}>
        {imgOk ? (
          <img
            src={imageSrc}
            alt={course?.title || "Course"}
            onError={() => setImgOk(false)}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "center", display: "block" }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center" style={{ color: "#e8eefb", fontSize: 34, fontWeight: 700, letterSpacing: 1, paddingTop: 10 }}>
            {courseCode(course?.title)}
          </div>
        )}
        <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
          {category ? (
            <span style={{ background: "#fff", color: "#1f2937", borderRadius: 999, padding: "1px 8px", fontSize: 10, fontWeight: 600 }}>{category}</span>
          ) : null}
          <span style={{ background: tag.bg, color: "#fff", borderRadius: 999, padding: "1px 8px", fontSize: 10, fontWeight: 600 }}>{tag.t}</span>
        </div>
      </div>

      {/* title + meta */}
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
        {course?.level ? (
          <span className="self-start" style={{ fontSize: 11, fontWeight: 600, color: T.accentText, background: T.softBg, borderRadius: 999, padding: "2px 10px" }}>
            {course.level}
          </span>
        ) : null}
        <h2 style={{ margin: 0, fontSize: banner ? 20 : 17, fontWeight: 700, color: "#0f172a", lineHeight: 1.3 }}>{course?.title}</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>
          {[category, `${chapterCount} ${chapterCount === 1 ? "chapter" : "chapters"}`, topicCount ? `${topicCount} topics` : null].filter(Boolean).join(" · ")}
        </p>
        {extra}
      </div>

      {/* progress + buttons */}
      <div className="flex shrink-0 flex-col justify-center gap-2 md:w-[280px] md:border-l md:pl-4" style={{ borderColor: "#eef2f7" }}>
        {purchased ? (
          <>
            <div className="flex items-baseline justify-between">
              <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".08em", color: "#475569" }}>COURSE PROGRESS</span>
              <span style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{percent}%</span>
            </div>
            <div className="flex">
              <GoldBar value={percent} height={6} />
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "#475569" }}>{locked ? "Locked by admin" : statusLine(percent)}</p>
          </>
        ) : (
          <p style={{ margin: 0, fontSize: 12, color: "#64748b" }}>Enroll to start this course.</p>
        )}
        <div className="flex gap-2">
          {purchased ? (
            <button
              type="button"
              disabled={locked}
              onClick={banner ? onStart : onOpen}
              style={{
                flex: 1,
                height: 38,
                borderRadius: 10,
                border: 0,
                fontSize: 13,
                fontWeight: 700,
                background: locked ? "#94a3b8" : T.hero,
                color: "#fff",
                cursor: locked ? "not-allowed" : "pointer",
              }}
            >
              {locked ? "Locked" : banner ? (percent > 0 ? "Continue learning" : "Start learning") : "Open Course"}
            </button>
          ) : (
            <button type="button" onClick={onBuy} style={{ flex: 1, height: 38, borderRadius: 10, border: 0, fontSize: 13, fontWeight: 700, background: T.btnTo, color: T.btnText }}>
              Enroll Now
            </button>
          )}
          <button
            type="button"
            onClick={onView}
            style={{ flex: 1, height: 38, borderRadius: 10, border: `1px solid #cbd5e1`, background: "#fff", fontSize: 13, fontWeight: 600, color: "#334155" }}
          >
            View Course
          </button>
        </div>
      </div>
    </article>
  );
}

/** "What you get in this course" tiles – numbers from the live course outline. */
export function WhatYouGet({ totals, exam }) {
  if (!totals) return null;
  const NAVY = T.hero, GOLD = T.bar, GRN = "#059669";
  const tiles = [
    { v: totals.chapters, l: "Chapters", c: NAVY },
    { v: totals.topics, l: "Topics", c: NAVY },
    ...(totals.mcqs ? [{ v: totals.mcqs, l: "Practice MCQs", c: GOLD }] : []),
    { v: totals.assignments, l: "Assignments", c: GOLD },
    { v: totals.caseStudies, l: "Case studies", c: GOLD },
    { v: totals.simulations, l: "Simulations", c: GOLD },
    { v: exam ? `${exam.questionsPerAttempt} Q` : "—", l: "Final Assessment", c: GRN },
  ];
  return (
    <section style={{ background: "#fff", border: `1px solid ${T.border}`, borderRadius: 16, padding: "16px 18px" }}>
      <h3 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 700, color: "#0f172a" }}>What you get in this course</h3>
      <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(120px, 1fr))` }}>
        {tiles.map((t) => (
          <div key={t.l} style={{ background: T.softBg, borderRadius: 12, padding: "10px 14px" }}>
            <div style={{ width: 22, height: 3, borderRadius: 2, background: t.c, marginBottom: 6 }} />
            <div style={{ fontSize: 22, fontWeight: 700, color: "#0f172a", lineHeight: 1.2 }}>{t.v}</div>
            <div style={{ fontSize: 13, color: "#475569" }}>{t.l}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
