"use client";

/**
 * Shared month / week / agenda calendar used by the student dashboard
 * ("My Calendar") and the admin Session Management › Calendar.
 * Pure presentation: the parent passes the items and handles clicks.
 */
import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarDays, List, Columns3, Download } from "lucide-react";

export type CalItem = {
  id: string;
  kind: "class" | "webinar" | "holiday" | "exam" | "event" | "notice" | "deadline" | string;
  title: string;
  description?: string;
  start: string | Date;
  end: string | Date;
  allDay?: boolean;
  status?: string;
  color?: string;
  link?: string;
};

export const KIND_STYLE: Record<string, { label: string; dot: string; chip: string; bar: string }> = {
  class: { label: "Live class", dot: "bg-blue-600", chip: "bg-blue-50 text-blue-800 border-blue-200", bar: "#2563eb" },
  webinar: { label: "Live session / webinar", dot: "bg-violet-600", chip: "bg-violet-50 text-violet-800 border-violet-200", bar: "#7c3aed" },
  holiday: { label: "Holiday", dot: "bg-rose-500", chip: "bg-rose-50 text-rose-800 border-rose-200", bar: "#f43f5e" },
  exam: { label: "Exam", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-900 border-amber-200", bar: "#f59e0b" },
  event: { label: "Event", dot: "bg-emerald-600", chip: "bg-emerald-50 text-emerald-800 border-emerald-200", bar: "#059669" },
  notice: { label: "Notice", dot: "bg-slate-500", chip: "bg-slate-50 text-slate-800 border-slate-200", bar: "#64748b" },
  deadline: { label: "Deadline", dot: "bg-orange-600", chip: "bg-orange-50 text-orange-900 border-orange-200", bar: "#ea580c" },
};
export const kindStyle = (k: string) => KIND_STYLE[k] || KIND_STYLE.event;

const TZ = "Asia/Kolkata";
/** yyyy-mm-dd of a date in India time */
export const dayKey = (d: Date | string) =>
  new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
const timeLabel = (d: Date | string) =>
  new Date(d).toLocaleTimeString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const longDay = (key: string) =>
  new Date(`${key}T12:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** every day key an item covers (multi-day holidays etc.) */
function coveredDays(it: CalItem): string[] {
  const s = new Date(it.start);
  const e = new Date(it.end || it.start);
  const out: string[] = [];
  const cur = new Date(`${dayKey(s)}T12:00:00+05:30`);
  const last = dayKey(e.getTime() > s.getTime() && !it.allDay ? new Date(e.getTime() - 1) : e);
  for (let i = 0; i < 62; i += 1) {
    const k = dayKey(cur);
    out.push(k);
    if (k >= last) break;
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

const icsStamp = (d: Date | string) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Google Calendar "add event" link */
export const googleLink = (it: CalItem) => {
  const dates = it.allDay
    ? `${dayKey(it.start).replace(/-/g, "")}/${dayKey(new Date(new Date(it.end || it.start).getTime() + 86400000)).replace(/-/g, "")}`
    : `${icsStamp(it.start)}/${icsStamp(it.end || it.start)}`;
  const p = new URLSearchParams({ action: "TEMPLATE", text: it.title, dates, details: it.description || "IICPA calendar" });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
};
/** download all visible items as an .ics file (works with Google, Outlook, Apple) */
export function downloadIcs(items: CalItem[], fileName = "IICPA_calendar.ics") {
  const esc = (s = "") => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//IICPA//Calendar//EN", "CALSCALE:GREGORIAN"];
  items.forEach((it) => {
    lines.push("BEGIN:VEVENT", `UID:${it.id}@iicpa.in`, `DTSTAMP:${icsStamp(new Date())}`);
    if (it.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dayKey(it.start).replace(/-/g, "")}`);
      lines.push(`DTEND;VALUE=DATE:${dayKey(new Date(new Date(it.end || it.start).getTime() + 86400000)).replace(/-/g, "")}`);
    } else {
      lines.push(`DTSTART:${icsStamp(it.start)}`, `DTEND:${icsStamp(it.end || it.start)}`);
    }
    lines.push(`SUMMARY:${esc(`${kindStyle(it.kind).label}: ${it.title}`)}`);
    if (it.description) lines.push(`DESCRIPTION:${esc(it.description)}`);
    lines.push("END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}

type View = "month" | "week" | "agenda";

export default function CalendarView({
  items,
  loading,
  month,
  onMonthChange,
  onItemClick,
  onDayClick,
  headerRight,
  kinds,
}: {
  items: CalItem[];
  loading?: boolean;
  month: Date; // any day inside the month shown
  onMonthChange: (d: Date) => void;
  onItemClick?: (it: CalItem) => void;
  onDayClick?: (dayKey: string) => void;
  headerRight?: React.ReactNode;
  kinds?: string[]; // legend / filter order
}) {
  const [view, setView] = useState<View>("month");
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>(dayKey(new Date()));
  const legend = kinds || Object.keys(KIND_STYLE);
  const visible = useMemo(() => items.filter((i) => !hidden.includes(i.kind)), [items, hidden]);

  const byDay = useMemo(() => {
    const m = new Map<string, CalItem[]>();
    visible.forEach((it) => coveredDays(it).forEach((k) => m.set(k, [...(m.get(k) || []), it])));
    m.forEach((list) => list.sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || +new Date(a.start) - +new Date(b.start)));
    return m;
  }, [visible]);

  const today = dayKey(new Date());
  const y = month.getFullYear();
  const mo = month.getMonth();
  const monthLabel = month.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  // month grid (weeks start on Monday)
  const first = new Date(y, mo, 1, 12);
  const lead = (first.getDay() + 6) % 7;
  const cells: Date[] = [];
  for (let i = 0; i < 42; i += 1) cells.push(new Date(y, mo, 1 - lead + i, 12));
  const weeks = cells.slice(35).every((d) => d.getMonth() !== mo) ? cells.slice(0, 35) : cells;

  // week view: the week containing the selected day
  const sel = new Date(`${selected}T12:00:00+05:30`);
  const weekStart = new Date(sel);
  weekStart.setDate(sel.getDate() - ((sel.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  const shift = (n: number) => {
    if (view === "week") {
      const d = new Date(sel);
      d.setDate(sel.getDate() + n * 7);
      setSelected(dayKey(d));
      onMonthChange(d);
    } else onMonthChange(new Date(y, mo + n, 1, 12));
  };

  const pick = (k: string) => {
    setSelected(k);
    onDayClick?.(k);
  };

  const Chip = ({ it, compact }: { it: CalItem; compact?: boolean }) => {
    const st = kindStyle(it.kind);
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onItemClick?.(it);
        }}
        title={`${st.label}: ${it.title}`}
        className={`flex w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-left text-[11px] leading-tight ${st.chip} ${it.status === "cancelled" ? "line-through opacity-60" : ""}`}
        style={it.color ? { borderColor: it.color } : undefined}
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${st.dot}`} />
        {!it.allDay && !compact ? <span className="shrink-0 font-semibold">{timeLabel(it.start)}</span> : null}
        <span className="truncate">{it.title}</span>
      </button>
    );
  };

  const dayList = byDay.get(selected) || [];
  const agenda = useMemo(() => {
    const keys = [...byDay.keys()].filter((k) => k >= dayKey(new Date(y, mo, 1, 12)) && k <= dayKey(new Date(y, mo + 1, 0, 12))).sort();
    return keys.map((k) => [k, byDay.get(k) || []] as const);
  }, [byDay, y, mo]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => shift(-1)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50" aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              onMonthChange(new Date());
              setSelected(today);
            }}
            className="rounded-lg border border-slate-200 px-3 py-1 text-sm font-medium hover:bg-slate-50"
          >
            Today
          </button>
          <button type="button" onClick={() => shift(1)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50" aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </button>
          <h3 className="ml-2 text-lg font-bold text-slate-900">
            {view === "week"
              ? `${weekDays[0].toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${weekDays[6].toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
              : monthLabel}
          </h3>
          {loading ? <span className="ml-2 text-xs text-slate-400">Loading…</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-slate-200 text-sm">
            {(
              [
                ["month", "Month", CalendarDays],
                ["week", "Week", Columns3],
                ["agenda", "List", List],
              ] as const
            ).map(([v, l, Icon]) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`flex items-center gap-1 px-3 py-1.5 ${view === v ? "bg-slate-900 text-white" : "hover:bg-slate-50"}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {l}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => downloadIcs(visible)}
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50"
            title="Download these dates to Google / Outlook / phone calendar"
          >
            <Download className="h-3.5 w-3.5" /> .ics
          </button>
          {headerRight}
        </div>
      </div>

      {/* legend + filters */}
      <div className="flex flex-wrap gap-2 px-4 pt-3">
        {legend.map((k) => {
          const st = kindStyle(k);
          const off = hidden.includes(k);
          return (
            <button
              key={k}
              type="button"
              onClick={() => setHidden((h) => (off ? h.filter((x) => x !== k) : [...h, k]))}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${off ? "border-slate-200 text-slate-400 line-through" : st.chip}`}
            >
              <span className={`h-2 w-2 rounded-full ${off ? "bg-slate-300" : st.dot}`} />
              {st.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_280px]">
        {/* main view */}
        <div className="min-w-0">
          {view === "month" ? (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="grid grid-cols-7 bg-slate-50 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                  <div key={d} className="py-2">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {weeks.map((d) => {
                  const k = dayKey(d);
                  const list = byDay.get(k) || [];
                  const other = d.getMonth() !== mo;
                  const holiday = list.some((i) => i.kind === "holiday");
                  return (
                    <div
                      key={k}
                      role="button"
                      tabIndex={0}
                      onClick={() => pick(k)}
                      onKeyDown={(e) => e.key === "Enter" && pick(k)}
                      className={`min-h-[92px] cursor-pointer border-b border-r border-slate-100 p-1.5 transition-colors ${
                        other ? "bg-slate-50/60 text-slate-400" : holiday ? "bg-rose-50/50" : "bg-white"
                      } ${selected === k ? "ring-2 ring-inset ring-blue-500" : "hover:bg-blue-50/40"}`}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                            k === today ? "bg-blue-600 text-white" : ""
                          }`}
                        >
                          {d.getDate()}
                        </span>
                        {list.length > 2 ? <span className="text-[10px] text-slate-500">{list.length}</span> : null}
                      </div>
                      <div className="space-y-0.5">
                        {list.slice(0, 2).map((it) => (
                          <Chip key={it.id} it={it} compact />
                        ))}
                        {list.length > 2 ? <div className="pl-1 text-[10px] text-blue-700">+{list.length - 2} more</div> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : view === "week" ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
              {weekDays.map((d) => {
                const k = dayKey(d);
                const list = byDay.get(k) || [];
                return (
                  <div
                    key={k}
                    onClick={() => pick(k)}
                    className={`min-h-[180px] cursor-pointer rounded-xl border p-2 ${selected === k ? "border-blue-500" : "border-slate-200"} ${
                      list.some((i) => i.kind === "holiday") ? "bg-rose-50/50" : ""
                    }`}
                  >
                    <div className={`mb-2 text-xs font-semibold ${k === today ? "text-blue-700" : "text-slate-600"}`}>
                      {d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })}
                    </div>
                    <div className="space-y-1">
                      {list.map((it) => (
                        <Chip key={it.id} it={it} />
                      ))}
                      {!list.length ? <div className="text-[11px] text-slate-400">Free</div> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              {!agenda.length ? <p className="py-10 text-center text-sm text-slate-500">Nothing scheduled this month.</p> : null}
              {agenda.map(([k, list]) => (
                <div key={k}>
                  <div className={`mb-1.5 text-sm font-semibold ${k === today ? "text-blue-700" : "text-slate-800"}`}>{longDay(k)}</div>
                  <div className="space-y-1.5">
                    {list.map((it) => (
                      <AgendaRow key={it.id} it={it} onClick={() => onItemClick?.(it)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* selected day */}
        <aside className="rounded-xl bg-slate-50 p-3">
          <div className="mb-2 text-sm font-semibold text-slate-900">{longDay(selected)}</div>
          {!dayList.length ? <p className="text-xs text-slate-500">Nothing scheduled.</p> : null}
          <div className="space-y-2">
            {dayList.map((it) => (
              <AgendaRow key={it.id} it={it} onClick={() => onItemClick?.(it)} />
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

export function AgendaRow({ it, onClick }: { it: CalItem; onClick?: () => void }) {
  const st = kindStyle(it.kind);
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left hover:border-blue-300"
      style={{ borderLeft: `4px solid ${it.color || st.bar}` }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full border px-1.5 py-0 text-[10px] font-semibold ${st.chip}`}>{st.label}</span>
          {it.status === "live" ? <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">LIVE NOW</span> : null}
          {it.status === "cancelled" ? <span className="rounded-full bg-slate-500 px-1.5 text-[10px] font-bold text-white">CANCELLED</span> : null}
        </div>
        <div className="mt-0.5 text-sm font-semibold text-slate-900">{it.title}</div>
        <div className="text-xs text-slate-500">
          {it.allDay ? "All day" : `${timeLabel(it.start)} – ${timeLabel(it.end)}`}
          {it.description ? ` · ${it.description}` : ""}
        </div>
      </div>
    </button>
  );
}
