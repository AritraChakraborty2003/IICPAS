"use client";

/**
 * Videos tab inside an opened course (student dashboard).
 *   Recorded – every stored recording for THIS course, grouped chapter-wise:
 *              finished classes (Class Management, type "recorded" with a recording link)
 *              + completed live sessions linked to the course.
 *   Live     – the class running now plus upcoming live classes / live sessions
 *              for this course.
 * Real-time: read from the same APIs as the Live Class / Recorded tabs, so
 * anything the admin schedules or records shows up here straight away.
 */
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { T } from "./theme";
import { markAttendance } from "../../lib/markAttendance";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
const idOf = (x) => String((x && (x._id || x)) || "");
const listOf = (d) => (Array.isArray(d) ? d : Array.isArray(d?.classes) ? d.classes : Array.isArray(d?.data) ? d.data : []);

const startOf = (s) => {
  if (s.startAt) return new Date(s.startAt);
  const d = new Date(s.date || 0);
  const [h, m] = String(s.time || "00:00").split(":").map(Number);
  if (Number.isFinite(h)) d.setHours(h, Number.isFinite(m) ? m : 0, 0, 0);
  return d;
};
const endOf = (s) => (s.endAt ? new Date(s.endAt) : new Date(startOf(s).getTime() + (Number(s.durationMinutes) || 60) * 60000));
const fmt = (d) =>
  d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function belongs(item, courseId) {
  const ids = [
    ...(item.courses || []).map(idOf),
    ...(item.courseIds || []).map(idOf),
    idOf(item.courseId),
  ].filter(Boolean);
  return ids.includes(String(courseId));
}
const chapterIdsOf = (item) => [...(item.chapters || []).map(idOf), ...(item.chapterIds || []).map(idOf), idOf(item.chapterId)].filter(Boolean);

const topicIdsOf = (item) => (item.topics || []).map(idOf).filter(Boolean);

export default function CourseVideosTab({ studentId, courseId, chapters = [], hubBase = "" }) {
  // Watch / Join open the topic page in the Digital Hub (its "Watch Live Class"
  // player), the same place the student sees it while studying.
  const topicLink = (it) => {
    if (!hubBase || !it.chapters.length) return "";
    return `${hubBase}/${encodeURIComponent(it.chapters[0])}${it.topics.length ? `?topic=${it.topics[0]}` : ""}`;
  };
  const [mode, setMode] = useState("recorded");
  const [data, setData] = useState({ loading: true, classes: [], recordedClasses: [], sessions: [] });

  useEffect(() => {
    if (!studentId || !courseId) return;
    let off = false;
    (async () => {
      const opt = { withCredentials: true };
      const [live, rec, ses] = await Promise.all([
        axios.get(`${API}/api/classes/for-student/${studentId}?type=live`, opt).catch(() => ({ data: [] })),
        axios.get(`${API}/api/classes/for-student/${studentId}?type=recorded`, opt).catch(() => ({ data: [] })),
        axios.get(`${API}/api/live-sessions/for-student/${studentId}`, opt).catch(() => ({ data: [] })),
      ]);
      if (off) return;
      setData({
        loading: false,
        classes: listOf(live.data).filter((c) => belongs(c, courseId)),
        recordedClasses: listOf(rec.data).filter((c) => belongs(c, courseId)),
        sessions: listOf(ses.data).filter((s) => belongs(s, courseId)),
      });
    })();
    return () => {
      off = true;
    };
  }, [studentId, courseId]);

  const now = Date.now();

  const recorded = useMemo(() => {
    const items = [
      ...data.recordedClasses
        .filter((c) => c.recordingUrl)
        .map((c) => ({ id: c._id, title: c.title, when: startOf(c), url: c.recordingUrl, by: c.instructor, chapters: chapterIdsOf(c), topics: topicIdsOf(c), kind: "Class recording", itemKind: "class" })),
      ...data.sessions
        .filter((s) => String(s.status || "").toLowerCase() === "completed" || endOf(s).getTime() < now)
        .filter((s) => s.isEnrolled === true || s.isDirectlyEnrolled === true || s.isEnrolled === undefined)
        .map((s) => ({ id: s._id, title: s.title, when: startOf(s), url: s.recordingUrl || s.link, by: s.instructor, chapters: chapterIdsOf(s), topics: [], kind: "Live session", itemKind: "session" })),
    ].sort((a, b) => b.when - a.when);
    const groups = chapters.map((ch, i) => ({
      key: idOf(ch),
      title: `Chapter ${i + 1}: ${ch.title || ch.name || ""}`,
      items: items.filter((it) => it.chapters.includes(idOf(ch))),
    }));
    const rest = items.filter((it) => !it.chapters.some((c) => chapters.some((ch) => idOf(ch) === c)));
    if (rest.length) groups.push({ key: "general", title: "Whole course", items: rest });
    return { total: items.length, groups: groups.filter((g) => g.items.length) };
  }, [data, chapters, now]);

  const live = useMemo(() => {
    const items = [
      ...data.classes.map((c) => ({ id: c._id, title: c.title, start: startOf(c), end: endOf(c), url: c.meetingLink, by: c.instructor, about: c.description || "", chapters: chapterIdsOf(c), topics: topicIdsOf(c), kind: "Live class", itemKind: "class" })),
      ...data.sessions.map((s) => ({ id: s._id, title: s.title, start: startOf(s), end: endOf(s), url: s.link, by: s.instructor, about: s.subtitle || s.description || "", chapters: chapterIdsOf(s), topics: [], kind: "Live session", itemKind: "session" })),
    ].filter((x) => x.end.getTime() >= now);
    items.sort((a, b) => a.start - b.start);
    return items.map((x) => ({ ...x, isLive: x.start.getTime() <= now && now <= x.end.getTime() }));
  }, [data, now]);

  const btn = (key, label, count) => (
    <button
      type="button"
      onClick={() => setMode(key)}
      style={{
        height: 34,
        padding: "0 16px",
        borderRadius: 999,
        fontSize: 13,
        fontWeight: 600,
        border: `1px solid ${mode === key ? T.hero : T.border}`,
        background: mode === key ? T.hero : "#fff",
        color: mode === key ? "#fff" : "#334155",
      }}
    >
      {label} <span style={{ opacity: 0.75 }}>· {count}</span>
    </button>
  );

  if (data.loading) return <p className="text-sm text-slate-500">Loading videos…</p>;

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {btn("recorded", "Recorded", recorded.total)}
        {btn("live", "Live", live.length)}
      </div>

      <p className="text-xs text-slate-500">A live class moves to Recorded automatically when it ends, with the same video.</p>
      {mode === "recorded" ? (
        recorded.total === 0 ? (
          <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">No recordings for this course yet.</p>
        ) : (
          recorded.groups.map((g) => (
            <div key={g.key} className="rounded-xl border bg-white" style={{ borderColor: T.border }}>
              <div className="px-4 py-2 text-sm font-semibold" style={{ background: T.softBg, color: T.accentText, borderRadius: "12px 12px 0 0" }}>
                {g.title} <span className="font-normal text-slate-500">· {g.items.length}</span>
              </div>
              {g.items.map((it) => {
                const href = topicLink(it) || it.url;
                return (
                  <a
                    key={it.id}
                    href={href || undefined}
                    target={topicLink(it) ? undefined : "_blank"}
                    rel="noopener noreferrer"
                    onClick={() => href && markAttendance(it.id, "recorded", it.itemKind)}
                    className="flex items-center justify-between gap-3 border-t px-4 py-3 hover:bg-slate-50"
                    style={{ borderColor: "#f1f5f9", cursor: href ? "pointer" : "default" }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span style={{ color: T.hero }}>▶</span>
                      <span className="truncate text-sm font-semibold text-slate-900">{it.title}</span>
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">{href ? fmt(it.when) : "Recording soon"}</span>
                  </a>
                );
              })}
            </div>
          ))
        )
      ) : live.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-500">No live or upcoming classes for this course right now.</p>
      ) : (
        <div className="space-y-2">
          {live.map((it) => {
            const href = topicLink(it) || it.url;
            return (
              <div key={it.id} className="rounded-xl border bg-white px-4 py-3" style={{ borderColor: it.isLive ? "#fca5a5" : T.border }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {it.isLive ? <span className="mr-2 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">LIVE NOW</span> : null}
                      {it.title}
                    </p>
                    {it.about ? <p className="mt-0.5 text-xs text-slate-600">{it.about}</p> : null}
                    <p className="mt-0.5 text-xs text-slate-500">
                      {fmt(it.start)} – {it.end.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                      {it.by ? ` · Trainer: ${it.by}` : ""}
                    </p>
                  </div>
                  {it.isLive && href ? (
                    <a
                      href={href}
                      target={topicLink(it) ? undefined : "_blank"}
                      rel="noopener noreferrer"
                      onClick={() => markAttendance(it.id, "live", it.itemKind)}
                      className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Join now
                    </a>
                  ) : (
                    <span className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ background: T.softBg, color: T.accentText }}>
                      Upcoming
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
