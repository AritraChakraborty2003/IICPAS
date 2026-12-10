'use client';
/**
 * Student dashboard › Assessment › "Final Assessment" section.
 * Lists ONLY the courses this student has taken. A course is open for the
 * Final Assessment when it is 100% complete; otherwise it is shown frozen
 * (greyed out, locked) with the student's progress. Clicking an open course
 * goes to /assessment/<courseId>, where the student picks a level and starts.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import { API_BASE, getEligibility } from '@/lib/finalAssessment/api';

const courseList = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.courses)) return payload.courses;
  if (Array.isArray(payload?.data?.courses)) return payload.data.courses;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
};

export default function FinalAssessmentCourses() {
  const [rows, setRows] = useState(null); // null = loading
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const me = await axios.get(`${API_BASE}/v1/students/isstudent`, { withCredentials: true });
        const student = me?.data?.student;
        if (!student?._id) {
          if (alive) setRows([]);
          return;
        }
        const res = await axios.get(`${API_BASE}/courses/student-courses/${student._id}`, { withCredentials: true });
        const seen = new Set();
        const courses = courseList(res.data).filter((c) => c && c._id && !seen.has(String(c._id)) && seen.add(String(c._id)));
        const list = await Promise.all(
          courses.map(async (c) => {
            try {
              const e = await getEligibility(c._id);
              return {
                id: String(c._id),
                title: c.title || e.courseTitle || 'Course',
                percent: Math.round(Number(e.completionPercent) || 0),
                open: !!e.eligible,
                certificate: e.certificate || null,
              };
            } catch {
              return { id: String(c._id), title: c.title || 'Course', percent: 0, open: false, certificate: null };
            }
          })
        );
        // Open courses first, then by progress
        list.sort((a, b) => Number(b.open) - Number(a.open) || b.percent - a.percent);
        if (alive) setRows(list);
      } catch {
        if (alive) {
          setError('Could not load your courses for the Final Assessment.');
          setRows([]);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="mb-8 rounded-3xl border border-emerald-200 bg-gradient-to-br from-white to-emerald-50 p-5 md:p-6 shadow-[0_14px_34px_rgba(15,23,42,0.06)]">
      <h2 className="text-2xl font-bold text-slate-900">Your courses</h2>
      <p className="mt-1 text-sm text-slate-600">
        A course opens for the Final Assessment once you complete it 100%. Courses still in progress stay locked.
      </p>

      {rows === null ? (
        <div className="flex h-20 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-emerald-600" />
        </div>
      ) : error ? (
        <p className="mt-4 text-sm font-medium text-red-600">{error}</p>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">You have not taken any course yet.</p>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {rows.map((r) =>
            r.open ? (
              <Link
                key={r.id}
                href={`/assessment/${r.id}`}
                className="group flex flex-col justify-between rounded-2xl border border-emerald-300 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div>
                  <h3 className="text-lg font-bold text-slate-800">{r.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-emerald-700">
                    Course 100% complete
                    {r.certificate ? ` · Certificate ${r.certificate.certNo} (${r.certificate.levelName})` : ''}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-2 self-start rounded-full bg-gradient-to-r from-emerald-600 to-green-500 px-5 py-2 text-sm font-bold text-white shadow group-hover:from-emerald-700 group-hover:to-green-600">
                  {r.certificate ? 'Try a higher level' : 'Take Final Assessment'}
                </span>
              </Link>
            ) : (
              <div
                key={r.id}
                aria-disabled="true"
                title="Complete the course 100% to unlock the Final Assessment"
                className="flex cursor-not-allowed flex-col justify-between rounded-2xl border border-slate-200 bg-slate-100 p-5 opacity-70 grayscale"
              >
                <div>
                  <h3 className="text-lg font-bold text-slate-600">{r.title}</h3>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-300">
                    <div className="h-full rounded-full bg-slate-500" style={{ width: `${Math.min(100, r.percent)}%` }} />
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-500">{r.percent}% complete</p>
                </div>
                <span className="mt-4 inline-flex items-center gap-2 self-start rounded-full bg-slate-300 px-5 py-2 text-sm font-bold text-slate-600">
                  Locked until 100% complete
                </span>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
