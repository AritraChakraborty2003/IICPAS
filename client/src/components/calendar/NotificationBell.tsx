"use client";

/**
 * Bell icon for the student dashboard header. Shows upcoming live classes,
 * webinars, holidays, exams and notices from /api/calendar/student/:id/notifications.
 * "Read" state is kept in this browser (last time the bell was opened).
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { getApiBase } from "@/lib/apiBase";
import { kindStyle } from "./CalendarView";

type Note = { id: string; kind: string; label: string; title: string; message: string; description?: string; start: string; link?: string; stamp: string };

export default function NotificationBell({ studentId, onOpenCalendar }: { studentId?: string; onOpenCalendar?: () => void }) {
  const [items, setItems] = useState<Note[]>([]);
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const key = `iicpa:bell-seen:${studentId || ""}`;

  const load = useCallback(() => {
    if (!studentId) return;
    fetch(`${getApiBase()}/calendar/student/${studentId}/notifications`, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setItems(Array.isArray(d.items) ? d.items : []))
      .catch(() => {});
  }, [studentId]);

  useEffect(() => {
    try {
      setSeenAt(Number(localStorage.getItem(key) || 0));
    } catch {
      /* storage blocked */
    }
    load();
    const t = setInterval(load, 5 * 60 * 1000); // refresh every 5 minutes
    return () => clearInterval(t);
  }, [key, load]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const unread = items.filter((n) => new Date(n.stamp).getTime() > seenAt).length;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      const now = Date.now();
      try {
        localStorage.setItem(key, String(now));
      } catch {
        /* ignore */
      }
      // keep the dots on this opening, clear the counter
      setTimeout(() => setSeenAt(now), 4000);
    }
  };

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={toggle}
        className="relative rounded-full border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50"
        title="Notifications"
        aria-label={`Notifications${unread ? ` (${unread} new)` : ""}`}
      >
        <Bell className="h-5 w-5" />
        {unread ? (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[340px] max-w-[90vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-sm font-bold text-slate-900">Notifications</span>
            {onOpenCalendar ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenCalendar();
                }}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Open calendar
              </button>
            ) : null}
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {!items.length ? <p className="px-4 py-8 text-center text-sm text-slate-500">No new notifications.</p> : null}
            {items.map((n) => {
              const st = kindStyle(n.kind);
              const isNew = new Date(n.stamp).getTime() > seenAt;
              return (
                <a
                  key={n.id}
                  href={n.link || "#"}
                  onClick={(e) => {
                    if (!n.link) e.preventDefault();
                  }}
                  className={`flex gap-3 border-b border-slate-50 px-4 py-3 hover:bg-slate-50 ${isNew ? "bg-blue-50/50" : ""}`}
                >
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{n.label}</span>
                    <span className="block text-sm font-semibold text-slate-900">{n.title}</span>
                    <span className="block text-xs text-slate-600">{n.message}</span>
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
