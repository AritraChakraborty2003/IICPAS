/* eslint-disable @next/next/no-img-element */
"use client";

/**
 * Live course-page tabs for individual courses and group packages:
 *   - Assignments & Case Studies (chapter-wise)
 *   - Simulations (chapter-wise)
 *   - Assessment & Certification (blurred sample + Final Assessment rules)
 *
 * Data comes from GET /api/course-outline/(course|group)/:idOrSlug, which reads
 * the course editor's live data, so anything the content team adds or edits
 * in the admin panel shows up here straight away.
 */
import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, FileText, ClipboardList, MonitorPlay, Award, ShieldCheck } from "lucide-react";

type Practice = {
  _id: string;
  kind: "caseStudy" | "assignment";
  title: string;
  description?: string;
  tasks: string[];
  taskCount?: number;
  generic?: boolean;
  questionSets: number;
  questions: number;
  simulations: number;
};
type Sim = { title: string; kind: string; steps?: string[]; sourceKind: string; sourceTitle: string };
type OutlineChapter = {
  _id: string;
  number: number;
  title: string;
  topics: string[];
  caseStudies: Practice[];
  assignments: Practice[];
  simulations: Sim[];
  topicIds?: string[];
  mcqs?: number;
};
type Exam = {
  questionsPerAttempt: number;
  durationMinutes: number;
  passPercent: number;
  levels: number[];
  maxAttemptsPerLevel: number;
  cooldownMinutesAfterFail: number;
  negativeMarking: boolean;
};
export type CourseOutline = {
  _id: string;
  title: string;
  slug: string;
  level?: string;
  category?: string;
  chapters: OutlineChapter[];
  courseSimulations: { title: string; description?: string }[];
  totals: { chapters: number; topics: number; caseStudies: number; assignments: number; simulations: number; mcqs?: number };
  exam: Exam;
};
export type GroupOutline = {
  _id: string;
  isPackage: true;
  title: string;
  slug: string;
  courses: CourseOutline[];
  totals: CourseOutline["totals"] & { courses: number };
};
type AnyOutline = CourseOutline | GroupOutline;

const withApi = (raw?: string) => {
  const b = String(raw || "").trim().replace(/\/+$/, "");
  return /\/api$/i.test(b) ? b : `${b}/api`;
};
export const outlineApiBase = () =>
  withApi(process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "https://api.iicpa.in");

/** Links for the designed, always-current PDFs. */
export const outlinePdfUrl = (kind: "course" | "group", idOrSlug: string, doc: "syllabus" | "brochure") =>
  `${outlineApiBase()}/course-outline/${kind}/${encodeURIComponent(idOrSlug)}/${doc}.pdf`;

export function useCourseOutline(kind: "course" | "group", idOrSlug?: string) {
  const [data, setData] = useState<AnyOutline | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!idOrSlug) return;
    let alive = true;
    setError(null);
    fetch(`${outlineApiBase()}/course-outline/${kind}/${encodeURIComponent(idOrSlug)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => alive && setData(d))
      .catch(() => alive && setError("Could not load the details right now. Please refresh the page."));
    return () => {
      alive = false;
    };
  }, [kind, idOrSlug]);
  return { data, error, loading: !data && !error };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function Loading({ error }: { error?: string | null }) {
  if (error) return <p className="py-6 text-sm text-red-600">{error}</p>;
  return (
    <div className="space-y-3 py-2" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-12 animate-pulse rounded-lg bg-gray-100" />
      ))}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-lg bg-gray-50 px-4 py-8 text-center text-sm text-gray-600">{text}</div>;
}

/** Accordion row used by the chapter lists. */
function ChapterRow({
  title,
  badge,
  open,
  onToggle,
  children,
}: {
  title: React.ReactNode;
  badge?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-100 shadow-sm">
      <button type="button" onClick={onToggle} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-gray-50">
        <span className="text-sm font-semibold text-gray-900">{title}</span>
        <span className="flex shrink-0 items-center gap-2">
          {badge ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">{badge}</span> : null}
          {open ? <ChevronUp className="h-4 w-4 text-gray-500" /> : <ChevronDown className="h-4 w-4 text-gray-500" />}
        </span>
      </button>
      {open ? <div className="px-3 pb-3">{children}</div> : null}
    </div>
  );
}

/** For a group package: pick one of its courses. */
function CoursePicker({ group, value, onChange }: { group: GroupOutline; value: number; onChange: (i: number) => void }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {group.courses.map((c, i) => (
        <button
          key={c._id}
          type="button"
          onClick={() => onChange(i)}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            i === value ? "border-emerald-600 bg-emerald-600 text-white" : "border-gray-200 bg-white text-gray-700 hover:border-emerald-400"
          }`}
        >
          {i + 1}. {c.title}
        </button>
      ))}
    </div>
  );
}

function useCourseOfOutline(outline: AnyOutline | null) {
  const [idx, setIdx] = useState(0);
  const isGroup = Boolean(outline && (outline as GroupOutline).isPackage);
  const course = outline ? (isGroup ? (outline as GroupOutline).courses[idx] : (outline as CourseOutline)) : null;
  return { isGroup, idx, setIdx, course };
}

/* ------------------------------------------------------------------ */
/* Assignments & Case Studies                                          */
/* ------------------------------------------------------------------ */

function PracticeCard({ p }: { p: Practice }) {
  const Icon = p.kind === "caseStudy" ? FileText : ClipboardList;
  const meta = [
    (p.taskCount ?? p.tasks.length) ? plural(p.taskCount ?? p.tasks.length, "task") : "",
    p.questions ? plural(p.questions, "question") : "",
    p.simulations ? plural(p.simulations, "simulation") : "",
  ].filter(Boolean);
  return (
    <li className="rounded-md bg-gray-50 px-3 py-2">
      <div className="flex items-start gap-2">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${p.kind === "caseStudy" ? "text-blue-600" : "text-emerald-600"}`} />
        <div className="min-w-0">
          <div className="text-xs font-semibold text-gray-900">
            {p.title}
            {meta.length ? <span className="ml-2 font-normal text-gray-500">{meta.join(" · ")}</span> : null}
          </div>
          {p.tasks.length ? (
            <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs text-gray-600">
              {p.tasks.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function PracticeChapters({ course }: { course: CourseOutline }) {
  const [open, setOpen] = useState<number[]>([0]);
  const chapters = course.chapters.filter((c) => c.caseStudies.length || c.assignments.length);
  if (!chapters.length) return <Empty text="Case studies and assignments for this course will appear here as soon as they are published." />;
  return (
    <div className="space-y-3">
      {chapters.map((ch, i) => (
        <ChapterRow
          key={ch._id}
          title={`Chapter ${ch.number}: ${ch.title}`}
          badge={[ch.caseStudies.length ? plural(ch.caseStudies.length, "case study").replace("case studys", "case studies") : "", ch.assignments.length ? plural(ch.assignments.length, "assignment") : ""].filter(Boolean).join(" · ")}
          open={open.includes(i)}
          onToggle={() => setOpen((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]))}
        >
          {ch.caseStudies.length ? (
            <>
              <p className="mb-1 mt-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">Case studies</p>
              <ul className="space-y-2">
                {ch.caseStudies.map((p) => (
                  <PracticeCard key={p._id} p={p} />
                ))}
              </ul>
            </>
          ) : null}
          {ch.assignments.length ? (
            <>
              <p className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Assignments</p>
              <ul className="space-y-2">
                {ch.assignments.map((p) => (
                  <PracticeCard key={p._id} p={p} />
                ))}
              </ul>
            </>
          ) : null}
        </ChapterRow>
      ))}
    </div>
  );
}

export function PracticeTab({ kind, idOrSlug }: { kind: "course" | "group"; idOrSlug: string }) {
  const { data, error, loading } = useCourseOutline(kind, idOrSlug);
  const { isGroup, idx, setIdx, course } = useCourseOfOutline(data);
  return (
    <div>
      <h3 className="mb-1 text-lg font-bold text-gray-900">Assignments &amp; Case Studies</h3>
      <p className="mb-4 text-xs text-gray-600">
        Chapter-wise practical work. Every case study and assignment is built on a real business situation.
      </p>
      {loading || !data ? (
        <Loading error={error} />
      ) : (
        <>
          {isGroup ? <CoursePicker group={data as GroupOutline} value={idx} onChange={setIdx} /> : null}
          {course ? <PracticeChapters course={course} /> : <Empty text="No courses in this package yet." />}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Simulations                                                          */
/* ------------------------------------------------------------------ */

function SimChapters({
  course,
  startCollapsed,
  chapterHref,
}: {
  course: CourseOutline;
  startCollapsed?: boolean;
  chapterHref?: (chapterId: string) => string;
}) {
  const [open, setOpen] = useState<number[]>(startCollapsed ? [] : [0]);
  const chapters = course.chapters.filter((c) => c.simulations.length);
  if (!chapters.length && !course.courseSimulations.length)
    return <Empty text="Simulations for this course will appear here as soon as they are published." />;
  return (
    <div className="space-y-3">
      {chapters.map((ch, i) => (
        <ChapterRow
          key={ch._id}
          title={`Chapter ${ch.number}: ${ch.title}`}
          badge={plural(ch.simulations.length, "simulation")}
          open={open.includes(i)}
          onToggle={() => setOpen((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]))}
        >
          <ul className="space-y-2">
            {ch.simulations.map((s, k) => (
              <li
                key={k}
                className={`flex items-start gap-2 rounded-md bg-gray-50 px-3 py-2 ${chapterHref ? "cursor-pointer hover:bg-blue-50" : ""}`}
                onClick={chapterHref ? () => window.location.assign(chapterHref(ch._id)) : undefined}
                title={chapterHref ? "Open this chapter in the Digital Hub" : undefined}
              >
                <MonitorPlay className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <div className="min-w-0 text-xs">
                  <div className="font-semibold text-gray-900">{s.title}</div>
                  <div className="text-gray-500">
                    {s.kind === "portal" ? "Portal practice" : s.kind === "set" ? "Step-by-step simulation set" : "Practice simulation"} · in{" "}
                    {s.sourceKind === "caseStudy" ? "case study" : "assignment"} &quot;{s.sourceTitle}&quot;
                  </div>
                  {s.steps && s.steps.length ? <div className="mt-0.5 text-gray-600">Steps: {s.steps.join(" → ")}</div> : null}
                </div>
              </li>
            ))}
          </ul>
        </ChapterRow>
      ))}
      {course.courseSimulations.length ? (
        <ChapterRow title="Course simulator" badge={plural(course.courseSimulations.length, "simulation")} open onToggle={() => {}}>
          <ul className="space-y-2">
            {course.courseSimulations.map((s, k) => (
              <li key={k} className="rounded-md bg-gray-50 px-3 py-2 text-xs">
                <div className="font-semibold text-gray-900">{s.title}</div>
                {s.description ? <div className="text-gray-600">{s.description}</div> : null}
              </li>
            ))}
          </ul>
        </ChapterRow>
      ) : null}
    </div>
  );
}

export function SimulationsTab({
  kind,
  idOrSlug,
  startCollapsed,
  chapterHref,
}: {
  kind: "course" | "group";
  idOrSlug: string;
  startCollapsed?: boolean;
  chapterHref?: (chapterId: string) => string;
}) {
  const { data, error, loading } = useCourseOutline(kind, idOrSlug);
  const { isGroup, idx, setIdx, course } = useCourseOfOutline(data);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="mb-1 text-lg font-bold text-gray-900">Simulations</h3>
          <p className="text-xs text-gray-600">Hands-on practice on training screens of the real portals and software, chapter-wise.</p>
        </div>
        {chapterHref ? null : (
          <a href="/demo-digital-hub" className="rounded-lg bg-green-600 px-4 py-2 text-xs font-semibold text-white hover:bg-green-700">
            Try the demo simulator
          </a>
        )}
      </div>
      {loading || !data ? (
        <Loading error={error} />
      ) : (
        <>
          {isGroup ? <CoursePicker group={data as GroupOutline} value={idx} onChange={setIdx} /> : null}
          {course ? <SimChapters course={course} startCollapsed={startCollapsed} chapterHref={chapterHref} /> : <Empty text="No courses in this package yet." />}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Assessment & Certification                                           */
/* ------------------------------------------------------------------ */

const sampleFor = (title = "") => {
  const t = title.toLowerCase();
  if (!/\bcca\b|certified corporate accountant/.test(t)) return "/images/certificates/course-completion-certificate-sample.jpg";
  const l1 = /level[\s-]*(1|i)\b/.test(t);
  const l2 = /level[\s-]*(2|ii)\b/.test(t);
  if (l1 && l2) return "/images/certificates/cca-level-1-and-2-certificate-sample.jpg";
  if (l2) return "/images/certificates/cca-level-2-certificate-sample.jpg";
  return "/images/certificates/cca-level-1-certificate-sample.jpg";
};

export function AssessmentTab({ kind, idOrSlug, title }: { kind: "course" | "group"; idOrSlug: string; title: string }) {
  const { data, error, loading } = useCourseOutline(kind, idOrSlug);
  const isGroup = Boolean(data && (data as GroupOutline).isPackage);
  const exam: Exam | null = useMemo(() => {
    if (!data) return null;
    if (isGroup) return ((data as GroupOutline).courses[0] || ({} as CourseOutline)).exam || null;
    return (data as CourseOutline).exam;
  }, [data, isGroup]);

  return (
    <div>
      <h3 className="mb-1 text-lg font-bold text-gray-900">Assessment &amp; Certification</h3>
      <p className="mb-4 text-xs text-gray-600">
        {isGroup
          ? "Each course in this programme ends with its own Final Assessment. Pass them to earn your course certificates and the programme certificate."
          : "Finish the course, pass the online Final Assessment and get your verified certificate."}
      </p>

      <div className="mb-5 grid gap-4 sm:grid-cols-[1.1fr_1fr]">
        <div
          className="relative select-none overflow-hidden rounded-xl border border-amber-200 bg-amber-50 p-2"
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* The image itself is a blurred SAMPLE, so nothing usable can be copied. */}
          <img src={sampleFor(title)} alt="Sample certificate (blurred)" draggable={false} className="pointer-events-none w-full rounded-lg" />
          <span className="absolute bottom-3 right-3 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-gray-700">
            Sample · blurred
          </span>
        </div>
        <div className="space-y-2 text-xs text-gray-700">
          <div className="flex items-start gap-2">
            <Award className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Issued by <b>IICPA Private Limited</b> with your name, the {isGroup ? "programme" : "course"} name and the level you cleared.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              A QR code on the certificate opens the IICPA verification page, which shows the details straight from IICPA records
              {isGroup ? ", course by course" : ""}.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>Generated the moment you pass and sent to your registered email. You can also download it from the Certificates tab of your dashboard.</span>
          </div>
        </div>
      </div>

      {loading || !exam ? (
        <Loading error={error} />
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              [`${exam.questionsPerAttempt}`, "MCQ questions"],
              [`${exam.durationMinutes} min`, "Exam time"],
              [`${exam.passPercent}%`, "Pass mark"],
              [`${exam.levels.length} levels`, `Up to ${exam.maxAttemptsPerLevel} attempts each`],
            ].map(([v, l]) => (
              <div key={l} className="rounded-lg bg-slate-50 px-3 py-2">
                <div className="text-base font-bold text-gray-900">{v}</div>
                <div className="text-[11px] text-gray-500">{l}</div>
              </div>
            ))}
          </div>
          <p className="mb-2 text-xs font-semibold text-gray-900">Final Assessment rules (as shown before the exam starts)</p>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-gray-700">
            <li>Available once you complete 100% of the course (all topics and the required assignments).</li>
            <li>
              {exam.questionsPerAttempt} questions, {exam.durationMinutes} minutes. The clock runs on the server and does not pause if you close the tab.
            </li>
            <li>At 00:00 the paper is submitted automatically with the answers you have saved.</li>
            <li>An answer is saved only when you click Save &amp; Next or Mark for Review &amp; Next.</li>
            <li>You can move to any question from the palette and change answers until you submit.</li>
            <li>Pass mark: {exam.passPercent}%. {exam.negativeMarking ? "Wrong answers carry negative marks." : "No negative marking."}</li>
            <li>
              Levels {exam.levels.join(", ")}: up to {exam.maxAttemptsPerLevel} attempts per level
              {exam.cooldownMinutesAfterFail ? `, with a ${exam.cooldownMinutesAfterFail}-minute wait after a failed attempt` : ""}. Every student gets a different question set.
            </li>
            <li>Stay on the exam tab in full screen. Tab switches, copy and right-click attempts are recorded.</li>
            <li>On passing, your certificate (with a QR code for verification) is generated at once and emailed to you.</li>
          </ol>
          {isGroup ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs">
                <thead>
                  <tr className="bg-slate-50 text-left text-gray-700">
                    <th className="px-2 py-1.5">#</th>
                    <th className="px-2 py-1.5">Course with its own Final Assessment</th>
                    <th className="px-2 py-1.5">Questions</th>
                    <th className="px-2 py-1.5">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {(data as GroupOutline).courses.map((c, i) => (
                    <tr key={c._id} className="border-b border-gray-100">
                      <td className="px-2 py-1.5">{i + 1}</td>
                      <td className="px-2 py-1.5 font-medium text-gray-900">{c.title}</td>
                      <td className="px-2 py-1.5">{c.exam.questionsPerAttempt}</td>
                      <td className="px-2 py-1.5">{c.exam.durationMinutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
