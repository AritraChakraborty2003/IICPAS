"use client";

/**
 * Student dashboard home (option 6 "lighter navy + gold").
 *   - Welcome banner with "Resume learning" for the course in progress
 *   - 4 number tiles
 *   - My Courses: cards with a navy band and gold progress bars
 *   - Upcoming: the student's own calendar (live classes, webinars, holidays, events)
 *   - My learning report: progress by course, topics completed, assessments & practice
 * Every number comes from the student's real data (courses, Digital Hub progress,
 * calendar). Nothing here is sample data.
 */
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useRouter } from "next/navigation";
import { T, GoldBar, clampPct, courseCode, BLUE, GREEN } from "./theme";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
const listOf = (p) =>
  Array.isArray(p) ? p : Array.isArray(p?.courses) ? p.courses : Array.isArray(p?.data?.courses) ? p.data.courses : Array.isArray(p?.data) ? p.data : [];

const card = { background: "#fff", border: `1px solid ${T.border}`, borderRadius: 16, padding: "18px 20px" };

export default function StudentHome({ student, onOpenTab }) {
  const router = useRouter();
  const [courses, setCourses] = useState([]);
  const [progress, setProgress] = useState({}); // courseId -> progress payload
  const [upcoming, setUpcoming] = useState([]);
  const [certCount, setCertCount] = useState(null);
  const [week, setWeek] = useState(null); // { days:[{day,count}], total }
  const [classesThisWeek, setClassesThisWeek] = useState(0);
  const [attendance, setAttendance] = useState(null); // { classesHeld, liveAttended, recordedWatched }
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!student?._id) return;
    let off = false;
    (async () => {
      const opt = { withCredentials: true };
      const sid = student._id;
      const ws = new Date();
      ws.setHours(0, 0, 0, 0);
      ws.setDate(ws.getDate() - ((ws.getDay() + 6) % 7)); // Monday
      const we = new Date(ws.getTime() + 7 * 86400000);
      const [cRes, calRes, certRes, wkRes] = await Promise.all([
        axios.get(`${API}/api/courses/student-courses/${sid}`, opt).catch(() => ({ data: [] })),
        axios
          .get(`${API}/api/calendar/student/${sid}?from=${encodeURIComponent(ws.toISOString())}`, opt)
          .catch(() => ({ data: { items: [] } })),
        axios.get(`${API}/api/certificates/mine`, opt).catch(() => null),
        axios.get(`${API}/api/v1/students/${sid}/weekly-activity`, opt).catch(() => null),
      ]);
      axios
        .get(`${API}/api/attendance/student/${sid}/summary`, opt)
        .then((r) => !off && setAttendance(r.data || null))
        .catch(() => {});
      setWeek(wkRes?.data?.days ? wkRes.data : null);
      setClassesThisWeek(
        (calRes.data?.items || []).filter((i) => i.kind === "class" && new Date(i.start) >= ws && new Date(i.start) < we && i.status !== "cancelled").length
      );
      if (off) return;
      const list = listOf(cRes.data);
      setCourses(list);
      const now = Date.now();
      setUpcoming(
        (calRes.data?.items || [])
          .filter((i) => new Date(i.end || i.start).getTime() >= now && i.status !== "cancelled")
          .slice(0, 4)
      );
      const certs = certRes && (Array.isArray(certRes.data) ? certRes.data : Array.isArray(certRes.data?.data) ? certRes.data.data : certRes.data?.certificates);
      setCertCount(Array.isArray(certs) ? certs.length : null);
      setLoading(false);
      const entries = await Promise.all(
        list.map((c) =>
          axios
            .get(`${API}/api/v1/students/${sid}/digital-hub-progress/${c._id}`, opt)
            .then((r) => [String(c._id), r.data])
            .catch(() => [String(c._id), null])
        )
      );
      if (!off) setProgress(Object.fromEntries(entries));
    })();
    return () => {
      off = true;
    };
  }, [student?._id]);

  const rows = useMemo(
    () =>
      courses.map((c) => {
        const pr = progress[String(c._id)];
        const chs = pr?.chapters || [];
        const sum = (k) => chs.reduce((s, ch) => s + Number(ch[k] || 0), 0);
        const chapterCount = Array.isArray(c.chapters) ? c.chapters.length : 0;
        const topicCount = Array.isArray(c.chapters)
          ? c.chapters.reduce((s, ch) => s + (Array.isArray(ch?.topics) ? ch.topics.length : 0), 0)
          : 0;
        return {
          id: String(c._id),
          slug: c.slug || c._id,
          title: c.title || "Course",
          level: c.level || "",
          code: courseCode(c.title),
          p: clampPct(pr?.overallProgress ?? c.overallProgress ?? 0),
          chapters: chapterCount,
          topics: sum("totalTopicCount") || topicCount,
          topicsDone: sum("completedTopicCount"),
          asgDone: sum("completedAssignmentCount"),
          asgTotal: sum("totalAssignmentCount"),
          quizDone: sum("completedQuestionSetCount"),
          quizTotal: sum("totalQuestionSetCount"),
          nextChapter: (chs.find((ch) => !ch.isCompleted && !ch.isLocked) || {}).title || "",
          chapterNo: Math.max(1, chs.findIndex((ch) => !ch.isCompleted) + 1 || chs.length),
        };
      }),
    [courses, progress]
  );

  const resume = rows.filter((r) => r.p < 100).sort((a, b) => b.p - a.p)[0] || rows[0];
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.p, 0) / rows.length) : 0;
  const tot = (k) => rows.reduce((s, r) => s + r[k], 0);
  const eligible = rows.filter((r) => r.p >= 100).length;
  const stats = [
    { v: rows.length, l: "Courses enrolled" },
    { v: `${avg}%`, l: "Average progress" },
    { v: certCount ?? 0, l: certCount === 1 ? "Certificate earned" : "Certificates earned" },
    { v: classesThisWeek, l: "Classes this week" },
  ];
  const practice = [
    { l: "Final Assessment passed", text: `${Math.min(certCount ?? 0, eligible)} of ${eligible} eligible`, p: eligible ? (100 * Math.min(certCount ?? 0, eligible)) / eligible : 0, color: GREEN },
    { l: "Topic quizzes", text: `${tot("quizDone")} of ${tot("quizTotal")}`, p: tot("quizTotal") ? (100 * tot("quizDone")) / tot("quizTotal") : 0, color: BLUE },
    { l: "Case studies & assignments", text: `${tot("asgDone")} of ${tot("asgTotal")}`, p: tot("asgTotal") ? (100 * tot("asgDone")) / tot("asgTotal") : 0, color: BLUE },
    { l: "Topics completed", text: `${tot("topicsDone")} of ${tot("topics")}`, p: tot("topics") ? (100 * tot("topicsDone")) / tot("topics") : 0, color: BLUE },
    ...(attendance
      ? [
          {
            l: "Live class attendance",
            text: `${Math.min(attendance.liveAttended, attendance.classesHeld)} of ${attendance.classesHeld}`,
            p: attendance.classesHeld ? (100 * Math.min(attendance.liveAttended, attendance.classesHeld)) / attendance.classesHeld : 0,
            color: BLUE,
          },
          { l: "Recorded classes watched", text: `${attendance.recordedWatched}`, p: attendance.classesHeld ? (100 * Math.min(attendance.recordedWatched, attendance.classesHeld)) / attendance.classesHeld : 0, color: BLUE },
        ]
      : []),
  ];
  const weekDays = week?.days?.length
    ? week.days
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => ({ day, count: 0 }));
  const weekMax = Math.max(1, ...weekDays.map((d) => d.count));

  const openCourse = (r) => router.push(`/student-dashboard?tab=courses&courseId=${r.id}&view=detailed`);

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading your dashboard…</div>;

  return (
    <div className="flex flex-col gap-4 p-2 md:p-4" style={{ fontSize: 14 }}>
      {/* banner */}
      <section className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between" style={{ background: T.hero, color: "#fff", borderRadius: 16, padding: "18px 26px" }}>
        <div>
          <p style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", opacity: 0.8 }}>
            Welcome back{student?.name ? `, ${String(student.name).split(" ")[0]}` : ""}
          </p>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>
            {resume ? (resume.p > 0 ? `Continue your ${resume.title}` : `Start your ${resume.title}`) : "Your learning dashboard"}
          </h1>
          {resume?.nextChapter ? <p style={{ margin: "6px 0 0", fontSize: 14, opacity: 0.85 }}>Next: {resume.nextChapter}</p> : null}
        </div>
        {resume ? (
          <button
            type="button"
            onClick={() => router.push(`/digital-hub/${encodeURIComponent(resume.slug)}`)}
            style={{ flexShrink: 0, minHeight: 44, padding: "0 20px", borderRadius: 12, background: T.heroBtnBg, color: T.heroBtnText, fontWeight: 700, border: 0 }}
          >
            {resume.p > 0 ? "Resume learning" : "Start learning"}
          </button>
        ) : null}
      </section>

      {/* tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.l} style={{ ...card, padding: "16px 18px", borderRadius: 14 }}>
            <div style={{ width: 28, height: 4, borderRadius: 2, background: T.accent, marginBottom: 10 }} />
            <div style={{ fontSize: 24, fontWeight: 700, color: "#111827" }}>{s.v}</div>
            <div style={{ fontSize: 13, color: "#4b5563" }}>{s.l}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-4 xl:flex-row">
        {/* my courses */}
        <section style={{ ...card, flex: 2, minWidth: 0 }}>
          <div className="mb-3 flex items-center justify-between">
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>My Courses</h2>
            <button type="button" onClick={() => onOpenTab?.("courses")} style={{ fontSize: 13, fontWeight: 600, color: T.accentText, background: "none", border: 0 }}>
              View all
            </button>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-slate-500">You are not enrolled in a course yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {rows.slice(0, 4).map((r) => (
                <button
                  type="button"
                  key={r.id}
                  onClick={() => openCourse(r)}
                  className="text-left"
                  style={{ display: "flex", flexDirection: "column", border: `1px solid ${T.border}`, borderRadius: 14, overflow: "hidden", background: "#fff", boxShadow: "0 1px 3px rgba(15,23,42,.06)" }}
                >
                  <div style={{ height: 34, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 12px", background: T.hero, color: "#fff", fontSize: 12, fontWeight: 700, width: "100%" }}>
                    <span>{r.code}</span>
                    <span style={{ fontWeight: 500, opacity: 0.9 }}>{r.level}</span>
                  </div>
                  <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
                    <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: "#111827" }}>{r.title}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#4b5563" }}>
                      <span>{r.p >= 100 ? "Completed" : `Chapter ${Math.min(r.chapterNo, r.chapters || r.chapterNo)} of ${r.chapters} · ${r.topics} topics`}</span>
                      {r.p >= 100 ? (
                        <span
                          role="link"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTab?.("revision");
                          }}
                          style={{ fontWeight: 600, color: GREEN }}
                        >
                          Take Final Assessment →
                        </span>
                      ) : (
                        <span style={{ fontWeight: 600, color: T.accentText }}>{r.p > 0 ? "Continue →" : "Start →"}</span>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <GoldBar value={r.p} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: "#1f2937" }}>{r.p}%</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* upcoming */}
        <section style={{ ...card, flex: 1, minWidth: 0 }}>
          <div className="mb-3 flex items-center justify-between">
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Upcoming</h2>
            <button type="button" onClick={() => onOpenTab?.("calendar")} style={{ fontSize: 13, fontWeight: 600, color: T.accentText, background: "none", border: 0 }}>
              Calendar
            </button>
          </div>
          {upcoming.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing scheduled yet.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {upcoming.map((u) => {
                const d = new Date(u.start);
                return (
                  <div key={u.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 12px", borderRadius: 12, background: T.softBg }}>
                    <div style={{ width: 44, textAlign: "center", color: T.accentText }}>
                      <div style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.1 }}>{d.getDate()}</div>
                      <div style={{ fontSize: 11, fontWeight: 600 }}>{d.toLocaleString("en-IN", { month: "short" }).toUpperCase()}</div>
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "#111827" }}>{u.title}</div>
                      <div style={{ fontSize: 12, color: "#4b5563" }}>
                        {u.allDay ? "All day" : d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} · {u.kind === "class" ? "Live Class" : u.kind === "webinar" ? "Live Session" : String(u.kind || "Event").replace(/^./, (x) => x.toUpperCase())}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* learning report */}
      {rows.length ? (
        <section style={card}>
          <div className="mb-3.5 flex items-center justify-between">
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>My learning report</h2>
            <span style={{ fontSize: 12, fontWeight: 600, color: T.accentText, background: T.softBg, borderRadius: 999, padding: "4px 12px" }}>Last 7 days</span>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            <div>
              <h3 style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 600, color: "#475569" }}>Progress by course</h3>
              <div className="flex flex-col gap-2.5">
                {rows.map((r) => (
                  <div key={r.id}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#1f2937" }}>
                      <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", paddingRight: 8 }}>{r.title}</span>
                      <b>{r.p}%</b>
                    </div>
                    <div style={{ display: "flex", marginTop: 4 }}>
                      <GoldBar value={r.p} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 600, color: "#475569" }}>
                Topics completed this week <span style={{ color: "#111827" }}>· {week?.total ?? 0}</span>
              </h3>
              <div style={{ height: 132, display: "flex", alignItems: "flex-end", gap: 10, borderBottom: `1px solid ${T.border}`, padding: "0 4px" }}>
                {weekDays.map((d, i) => (
                  <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 4, height: "100%" }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: "#334155" }}>{d.count}</span>
                    <div style={{ width: "100%", maxWidth: 26, height: d.count ? Math.max(6, Math.round((d.count / weekMax) * 100)) : 3, borderRadius: "5px 5px 0 0", background: d.count ? T.bar : "#e2e8f0" }} />
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 10, padding: "4px 4px 0" }}>
                {weekDays.map((d, i) => (
                  <span key={i} style={{ flex: 1, textAlign: "center", fontSize: 11, color: "#64748b" }}>
                    {String(d.day).slice(0, 3)}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h3 style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 600, color: "#475569" }}>Assessments &amp; practice</h3>
              <div className="flex flex-col gap-3">
                {practice.map((x) => (
                  <div key={x.l}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#1f2937" }}>
                      <span>{x.l}</span>
                      <b>{x.text}</b>
                    </div>
                    <div style={{ display: "flex", marginTop: 4 }}>
                      <GoldBar value={x.p} color={x.color} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
