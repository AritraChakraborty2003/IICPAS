"use client";

/**
 * Tabs of an opened course (student dashboard, option 6 – approved design):
 *   Chapters | Assignments & Case Studies | Simulations | Videos
 * Chapters are lean rows (number, title, counts, progress, Preview/Hide, Open).
 * Preview opens a 3-column summary: Topics · Case studies & assignments · Simulations & MCQs.
 * Everything comes from the live course outline + the student's Digital Hub progress,
 * so a change in the admin panel shows here on the next load.
 */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, ClipboardList, FlaskConical, PlayCircle, Lock } from "lucide-react";
import { PracticeTab, SimulationsTab, useCourseOutline } from "../course-outline/CourseOutlineTabs";
import CourseVideosTab from "./CourseVideosTab";
import { T, clampPct } from "./theme";

const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

export default function OpenCourseTabs({ course, studentId, progressChapters = [], courseRef }) {
  const router = useRouter();
  const [tab, setTab] = useState("chapters");
  const [open, setOpen] = useState(0); // first chapter previewed, like the design
  const { data: outline, error } = useCourseOutline("course", courseRef);
  const hubBase = `/digital-hub/${encodeURIComponent(course?.slug || course?._id)}`;

  const progById = useMemo(() => {
    const m = new Map();
    progressChapters.forEach((c) => m.set(String(c.chapterId || c._id), c));
    return m;
  }, [progressChapters]);

  const tabs = [
    { id: "chapters", label: "Chapters", icon: BookOpen },
    { id: "practice", label: "Assignments & Case Studies", icon: ClipboardList },
    { id: "simulations", label: "Simulations", icon: FlaskConical },
    { id: "videos", label: "Videos", icon: PlayCircle },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {tabs.map(({ id, label, icon: Icon }) => {
          const on = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="inline-flex items-center gap-2"
              style={{
                height: 42,
                padding: "0 18px",
                borderRadius: 12,
                fontSize: 14,
                fontWeight: 600,
                border: `1px solid ${on ? T.hero : "#cbd5e1"}`,
                background: on ? T.hero : "#fff",
                color: on ? "#fff" : "#1f2f4d",
              }}
            >
              <Icon size={16} />
              {label}
            </button>
          );
        })}
      </div>

      <section style={{ background: "#fff", border: `1px solid ${T.border}`, borderRadius: 16, padding: tab === "chapters" ? 0 : "16px 18px" }}>
        {tab === "chapters" ? (
          !outline ? (
            <p className="p-5 text-sm text-slate-500">{error || "Loading chapters…"}</p>
          ) : outline.chapters.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">No chapters published yet.</p>
          ) : (
            outline.chapters.map((ch, i) => {
              const pr = progById.get(String(ch._id));
              const pct = clampPct(pr?.completionPercent ?? (pr?.totalTopicCount ? (100 * pr.completedTopicCount) / pr.totalTopicCount : 0));
              const locked = Boolean(pr?.isLocked);
              const isOpen = open === i;
              return (
                <div key={ch._id} style={{ borderTop: i ? "1px solid #eef2f7" : 0, padding: "14px 20px" }}>
                  <div className="flex flex-wrap items-center gap-3">
                    <span style={{ width: 36, height: 36, borderRadius: 10, background: T.hero, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, flexShrink: 0 }}>
                      {ch.number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div style={{ fontSize: 16, fontWeight: 600, color: "#0f172a" }}>{ch.title}</div>
                      <div style={{ fontSize: 13, color: "#64748b" }}>
                        {[plural(ch.topics.length, "topic"), ch.mcqs ? `${ch.mcqs} practice MCQs` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div style={{ width: 120, height: 6, borderRadius: 4, background: T.track, overflow: "hidden" }}>
                        <div style={{ width: `${pct}%`, height: 6, background: T.bar }} />
                      </div>
                      <span style={{ width: 40, textAlign: "right", fontSize: 13, fontWeight: 700, color: "#1f2937" }}>{pct}%</span>
                      <button
                        type="button"
                        onClick={() => setOpen(isOpen ? -1 : i)}
                        style={{ height: 36, padding: "0 16px", borderRadius: 10, border: "1px solid #cbd5e1", background: "#fff", fontSize: 13, fontWeight: 600, color: "#1f2f4d" }}
                      >
                        {isOpen ? "Hide" : "Preview"}
                      </button>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => router.push(`${hubBase}/${encodeURIComponent(ch._id)}`)}
                        className="inline-flex items-center gap-1"
                        style={{ height: 36, padding: "0 18px", borderRadius: 10, border: 0, background: locked ? "#94a3b8" : T.hero, color: "#fff", fontSize: 13, fontWeight: 600, cursor: locked ? "not-allowed" : "pointer" }}
                      >
                        {locked ? <Lock size={13} /> : null}
                        {locked ? "Locked" : "Open"}
                      </button>
                    </div>
                  </div>

                  {isOpen ? (
                    <div className="mt-3" style={{ paddingLeft: 48 }}>
                      <h4 style={{ margin: "0 0 6px", fontSize: 12, fontWeight: 700, letterSpacing: ".06em", color: "#64748b" }}>TOPICS</h4>
                      <div className="grid gap-x-8 md:grid-cols-2">
                        {ch.topics.map((t, k) => (
                          <button
                            key={k}
                            type="button"
                            disabled={locked}
                            onClick={() => router.push(`${hubBase}/${encodeURIComponent(ch._id)}${ch.topicIds?.[k] ? `?topic=${ch.topicIds[k]}` : ""}`)}
                            className="flex items-center gap-2 text-left hover:underline"
                            style={{ fontSize: 14, color: "#1f2937", lineHeight: 1.8, background: "none", border: 0, padding: 0 }}
                          >
                            <span style={{ color: T.hero, fontSize: 12, fontWeight: 700, minWidth: 28 }}>{ch.number}.{k + 1}</span>
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })
          )
        ) : tab === "practice" ? (
          <PracticeTab kind="course" idOrSlug={courseRef} />
        ) : tab === "simulations" ? (
          <SimulationsTab kind="course" idOrSlug={courseRef} startCollapsed chapterHref={(chapterId) => `${hubBase}/${encodeURIComponent(chapterId)}`} />
        ) : (
          <CourseVideosTab
            studentId={studentId}
            courseId={course?._id}
            hubBase={hubBase}
            chapters={(outline?.chapters || []).map((c) => ({ _id: c._id, title: c.title }))}
          />
        )}
      </section>
    </div>
  );
}
