"use client";

/** Student dashboard › My Calendar: live classes, webinars, holidays, exams and events. */
import React, { useEffect, useState } from "react";
import CalendarView, { CalItem, googleLink, kindStyle } from "./CalendarView";
import { getApiBase } from "@/lib/apiBase";

const monthRange = (d: Date) => {
  const from = new Date(d.getFullYear(), d.getMonth() - 1, 20); // a little either side for week view
  const to = new Date(d.getFullYear(), d.getMonth() + 1, 12);
  return { from, to };
};

export default function StudentCalendar({ studentId }: { studentId?: string }) {
  const [month, setMonth] = useState(new Date());
  const [items, setItems] = useState<CalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<CalItem | null>(null);

  useEffect(() => {
    if (!studentId) return;
    const { from, to } = monthRange(month);
    let alive = true;
    setLoading(true);
    fetch(`${getApiBase()}/calendar/student/${studentId}?from=${from.toISOString()}&to=${to.toISOString()}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (!alive) return;
        setItems(Array.isArray(d.items) ? d.items : []);
        setError("");
      })
      .catch(() => alive && setError("Could not load the calendar. Please refresh."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [studentId, month.getFullYear(), month.getMonth()]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">My Calendar</h2>
        <p className="text-sm text-slate-600">
          Your live classes, live sessions (webinars), institute holidays, exams and events in one place. Tap a date to see its details.
        </p>
      </div>
      {error ? <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
      <CalendarView
        items={items}
        loading={loading}
        month={month}
        onMonthChange={setMonth}
        onItemClick={setOpen}
        kinds={["class", "webinar", "holiday", "exam", "event", "deadline", "notice"]}
      />
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${kindStyle(open.kind).chip}`}>{kindStyle(open.kind).label}</span>
            <h3 className="mt-2 text-lg font-bold text-slate-900">{open.title}</h3>
            <p className="mt-1 text-sm text-slate-600">
              {open.allDay
                ? new Date(open.start).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full" })
                : `${new Date(open.start).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" })}`}
            </p>
            {open.description ? <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{open.description}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {open.link ? (
                <a href={open.link} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                  {open.kind === "class" ? "Go to Live Class" : open.kind === "webinar" ? "Go to Live Session" : "More details"}
                </a>
              ) : null}
              <a href={googleLink(open)} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                Add to Google Calendar
              </a>
              <button type="button" onClick={() => setOpen(null)} className="ml-auto rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
