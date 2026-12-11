"use client";

/**
 * Admin › Session Management › Calendar
 *  - "Institute calendar": month / week / list view of every live class
 *    (Class Management), live session / webinar (Live Session) and the
 *    holidays, exams, events, notices and deadlines added here. Students see
 *    the same dates in "My Calendar" and get them in the bell icon.
 *  - "Consultation bookings": the earlier bookings calendar, unchanged.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import CalendarView, { kindStyle, dayKey } from "@/components/calendar/CalendarView";
import { getApiBase } from "@/lib/apiBase";
import CalendarTab from "./CalendarTab";

const API = getApiBase();
const TYPES = ["holiday", "exam", "event", "notice", "deadline"];
const auth = () => ({ headers: { Authorization: `Bearer ${typeof window !== "undefined" ? localStorage.getItem("adminToken") : ""}` } });

const emptyForm = (day) => ({
  _id: "",
  title: "",
  type: "holiday",
  allDay: true,
  startDate: day || dayKey(new Date()),
  startTime: "10:00",
  endDate: day || dayKey(new Date()),
  endTime: "11:00",
  description: "",
  link: "",
  audience: "all",
  courses: [],
  notifyStudents: true,
  color: "",
});

/** India-time date + time -> ISO */
const toIso = (date, time) => new Date(`${date}T${time || "00:00"}:00+05:30`).toISOString();
const istTime = (d) => new Date(d).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

export default function InstituteCalendarAdmin() {
  const [section, setSection] = useState("institute");
  const [month, setMonth] = useState(new Date());
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [info, setInfo] = useState(null);
  const [courses, setCourses] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const from = new Date(month.getFullYear(), month.getMonth() - 1, 20).toISOString();
      const to = new Date(month.getFullYear(), month.getMonth() + 1, 12).toISOString();
      const res = await axios.get(`${API}/calendar/feed?from=${from}&to=${to}`, auth());
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not load the calendar");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    if (section === "institute") load();
  }, [load, section]);

  useEffect(() => {
    axios
      .get(`${API}/courses/all`)
      .then((r) => {
        const list = Array.isArray(r.data) ? r.data : r.data?.courses || r.data?.data || [];
        setCourses(list.map((c) => ({ _id: c._id, title: c.title })).filter((c) => c.title));
      })
      .catch(() => {});
  }, []);

  const stats = useMemo(() => {
    const y = month.getFullYear();
    const m = month.getMonth();
    const inMonth = items.filter((i) => {
      const d = new Date(i.start);
      return d.getFullYear() === y && d.getMonth() === m;
    });
    const count = (k) => inMonth.filter((i) => i.kind === k).length;
    return [
      ["Live classes", count("class"), "class"],
      ["Webinars", count("webinar"), "webinar"],
      ["Holidays", count("holiday"), "holiday"],
      ["Exams / deadlines", count("exam") + count("deadline"), "exam"],
      ["Events / notices", count("event") + count("notice"), "event"],
    ];
  }, [items, month]);

  const openItem = (it) => {
    if (it.id.startsWith("event:") && it.raw) {
      const e = it.raw;
      setForm({
        _id: e._id,
        title: e.title,
        type: e.type,
        allDay: e.allDay,
        startDate: dayKey(e.start),
        startTime: istTime(e.start),
        endDate: dayKey(e.end),
        endTime: istTime(e.end),
        description: e.description || "",
        link: e.link || "",
        audience: e.audience || "all",
        courses: (e.courses || []).map((c) => String(c._id || c)),
        notifyStudents: e.notifyStudents !== false,
        color: e.color || "",
      });
    } else setInfo(it);
  };

  const save = async () => {
    if (!form.title.trim()) return toast.error("Please enter a title");
    const body = {
      title: form.title,
      type: form.type,
      allDay: form.allDay,
      start: toIso(form.startDate, form.allDay ? "00:00" : form.startTime),
      end: toIso(form.endDate || form.startDate, form.allDay ? "23:59" : form.endTime),
      description: form.description,
      link: form.link,
      audience: form.audience,
      courses: form.courses,
      notifyStudents: form.notifyStudents,
      color: form.color,
    };
    setSaving(true);
    try {
      if (form._id) await axios.put(`${API}/calendar/events/${form._id}`, body, auth());
      else await axios.post(`${API}/calendar/events`, body, auth());
      toast.success(form._id ? "Updated" : "Added to the calendar");
      setForm(null);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!form?._id) return;
    // eslint-disable-next-line no-alert
    if (typeof window !== "undefined" && !window.confirm(`Delete "${form.title}" from the calendar?`)) return;
    try {
      await axios.delete(`${API}/calendar/events/${form._id}`, auth());
      toast.success("Deleted");
      setForm(null);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not delete");
    }
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="space-y-4 p-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Calendar</h2>
          <p className="text-sm text-slate-600">
            Classes and webinars come automatically from Class Management and Live Session. Add holidays, exams, events, notices and deadlines here –
            students see them in <b>My Calendar</b> and in their notification bell.
          </p>
        </div>
        <div className="flex overflow-hidden rounded-lg border border-slate-200 text-sm">
          {[
            ["institute", "Institute calendar"],
            ["bookings", "Consultation bookings"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`px-4 py-2 ${section === id ? "bg-slate-900 text-white" : "bg-white hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {section === "bookings" ? (
        <CalendarTab />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {stats.map(([label, n, k]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className={`h-2 w-2 rounded-full ${kindStyle(k).dot}`} />
                  {label}
                </div>
                <div className="text-2xl font-bold text-slate-900">{n}</div>
                <div className="text-[11px] text-slate-400">this month</div>
              </div>
            ))}
          </div>
          <CalendarView
            items={items}
            loading={loading}
            month={month}
            onMonthChange={setMonth}
            onItemClick={openItem}
            onDayClick={() => {}}
            kinds={["class", "webinar", "holiday", "exam", "event", "deadline", "notice"]}
            headerRight={
              <>
                <button type="button" onClick={() => setForm({ ...emptyForm(), type: "holiday" })} className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700">
                  + Holiday
                </button>
                <button type="button" onClick={() => setForm({ ...emptyForm(), type: "event" })} className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700">
                  + Add entry
                </button>
              </>
            }
          />
        </>
      )}

      {form ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" onClick={() => setForm(null)}>
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-bold text-slate-900">{form._id ? "Edit calendar entry" : "Add to calendar"}</h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => set("type", t)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${form.type === t ? kindStyle(t).chip : "border-slate-200 text-slate-500"}`}
                >
                  {kindStyle(t).label}
                </button>
              ))}
            </div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Title</label>
            <input
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder={form.type === "holiday" ? "e.g. Diwali holiday – institute closed" : "e.g. GST batch orientation"}
              className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="mb-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.allDay} onChange={(e) => set("allDay", e.target.checked)} /> All day
            </label>
            <div className="mb-3 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">From</label>
                <input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value, endDate: f.endDate < e.target.value ? e.target.value : f.endDate }))} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                {!form.allDay ? <input type="time" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" /> : null}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">To</label>
                <input type="date" min={form.startDate} value={form.endDate} onChange={(e) => set("endDate", e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                {!form.allDay ? <input type="time" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" /> : null}
              </div>
            </div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Details (optional)</label>
            <textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={3} className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <label className="mb-1 block text-xs font-semibold text-slate-600">Link (optional)</label>
            <input value={form.link} onChange={(e) => set("link", e.target.value)} placeholder="https://..." className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <label className="mb-1 block text-xs font-semibold text-slate-600">Who should see it</label>
            <div className="mb-2 flex gap-4 text-sm">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={form.audience === "all"} onChange={() => set("audience", "all")} /> All students
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={form.audience === "courses"} onChange={() => set("audience", "courses")} /> Students of selected courses
              </label>
            </div>
            {form.audience === "courses" ? (
              <div className="mb-3 max-h-40 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {courses.map((c) => (
                  <label key={c._id} className="flex items-center gap-2 py-0.5 text-sm">
                    <input
                      type="checkbox"
                      checked={form.courses.includes(String(c._id))}
                      onChange={(e) =>
                        set("courses", e.target.checked ? [...form.courses, String(c._id)] : form.courses.filter((x) => x !== String(c._id)))
                      }
                    />
                    {c.title}
                  </label>
                ))}
              </div>
            ) : null}
            <label className="mb-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.notifyStudents} onChange={(e) => set("notifyStudents", e.target.checked)} /> Show in students&apos; notification bell
            </label>
            <div className="mb-4 flex items-center gap-2 text-sm">
              <span className="text-xs font-semibold text-slate-600">Colour (optional)</span>
              <input type="color" value={form.color || "#2563eb"} onChange={(e) => set("color", e.target.value)} />
              {form.color ? (
                <button type="button" className="text-xs text-slate-500 underline" onClick={() => set("color", "")}>
                  use default
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {form._id ? (
                <button type="button" onClick={remove} className="rounded-lg px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50">
                  Delete
                </button>
              ) : null}
              <button type="button" onClick={() => setForm(null)} className="ml-auto rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                Cancel
              </button>
              <button type="button" disabled={saving} onClick={save} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {info ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" onClick={() => setInfo(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${kindStyle(info.kind).chip}`}>{kindStyle(info.kind).label}</span>
            <h3 className="mt-2 text-lg font-bold text-slate-900">{info.title}</h3>
            <p className="text-sm text-slate-600">{new Date(info.start).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" })}</p>
            {info.description ? <p className="mt-2 text-sm text-slate-700">{info.description}</p> : null}
            <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              To change this {info.kind === "class" ? "class, use Session Management › Class Management" : "webinar, use Session Management › Live Session"}. The calendar updates automatically.
            </p>
            <div className="mt-4 text-right">
              <button type="button" onClick={() => setInfo(null)} className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
