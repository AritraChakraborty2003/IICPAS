"use client";

// Student dashboard › Assessment. Pick a course, "Start Test", choose all
// topics or one topic and how many questions; the backend builds the test
// (AI while the course's question bank fills, saved questions after that).
// Answers are graded on the server and shown after submitting.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import {
  FaArrowLeft,
  FaArrowDown,
  FaArrowUp,
  FaCheck,
  FaCheckCircle,
  FaListOl,
  FaPlay,
  FaRedo,
  FaTimes,
  FaTimesCircle,
  FaRegDotCircle,
  FaBalanceScale,
} from "react-icons/fa";

const getApiBase = () => {
  const configuredBase =
    process.env.NEXT_PUBLIC_API_BASE ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:8080/api";
  const trimmed = configuredBase.trim().replace(/\/+$/, "");
  return /\/api$/i.test(trimmed) ? trimmed : `${trimmed}/api`;
};

type QuestionType = "mcq" | "truefalse" | "order";
type Step = { id: string; text: string };
type Answer = number | boolean | string[] | null;

interface Question {
  type: QuestionType;
  question: string;
  options?: string[];
  steps?: Step[];
  // Present after submitting
  answer?: number | boolean;
  correctSteps?: Step[];
  explanation?: string;
  response?: Answer;
  correct?: boolean;
}

interface Attempt {
  _id: string;
  course: string;
  topic: string | null;
  scopeTitle: string;
  status: "generating" | "ready" | "failed" | "submitted";
  source: "ai" | "bank";
  error: string;
  score: number;
  total: number;
  questions: Question[];
}

interface Course {
  _id: string;
  title: string;
  category?: string;
  level?: string;
}

interface Chapter {
  _id: string;
  title: string;
  topics: { _id: string; title: string }[];
}

const TYPE_META: Record<QuestionType, { label: string; hint: string; icon: React.ReactNode; chip: string }> = {
  mcq: {
    label: "Multiple choice",
    hint: "Pick the one correct option.",
    icon: <FaRegDotCircle />,
    chip: "bg-blue-50 text-blue-700 border-blue-200",
  },
  truefalse: {
    label: "True / False",
    hint: "Decide whether the statement is true or false.",
    icon: <FaBalanceScale />,
    chip: "bg-sky-50 text-sky-700 border-sky-200",
  },
  order: {
    label: "Put in order",
    hint: "Use the arrows to put the steps in the right order, then confirm.",
    icon: <FaListOl />,
    chip: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
};

const errorMessage = (err: unknown, fallback: string) =>
  (axios.isAxiosError(err) && (err.response?.data as { message?: string })?.message) || fallback;

const AssessmentTab: React.FC = () => {
  const API = getApiBase();
  const [courses, setCourses] = useState<Course[]>([]);
  const [questionCounts, setQuestionCounts] = useState<number[]>([10, 15, 20]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Start Test modal
  const [modalCourse, setModalCourse] = useState<Course | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [scope, setScope] = useState<"all" | "topic">("all");
  const [topicId, setTopicId] = useState("");
  const [count, setCount] = useState(10);
  const [starting, setStarting] = useState(false);
  const [modalError, setModalError] = useState("");

  // The test
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [orders, setOrders] = useState<Record<number, Step[]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [testError, setTestError] = useState("");
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStartRef = useRef<{ course: Course; topicId: string | null; count: number } | null>(null);

  const stopPolling = () => {
    if (pollRef.current) clearTimeout(pollRef.current);
    pollRef.current = null;
  };
  useEffect(() => stopPolling, []);

  const loadCourses = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await axios.get(`${API}/assessments/courses`, { withCredentials: true });
      setCourses(res.data?.courses || []);
      if (Array.isArray(res.data?.questionCounts) && res.data.questionCounts.length) {
        setQuestionCounts(res.data.questionCounts);
      }
    } catch (err) {
      setLoadError(errorMessage(err, "Failed to load courses."));
    } finally {
      setLoading(false);
    }
  }, [API]);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  const openModal = async (course: Course) => {
    setModalCourse(course);
    setScope("all");
    setTopicId("");
    setCount(questionCounts[0] || 10);
    setModalError("");
    setChapters([]);
    setTopicsLoading(true);
    try {
      const res = await axios.get(`${API}/assessments/courses/${course._id}/topics`, { withCredentials: true });
      setChapters(res.data?.chapters || []);
    } catch (err) {
      setModalError(errorMessage(err, "Failed to load topics."));
    } finally {
      setTopicsLoading(false);
    }
  };

  const beginTest = (next: Attempt) => {
    setAttempt(next);
    setCurrent(0);
    setAnswers(next.questions.map(() => null));
    const initialOrders: Record<number, Step[]> = {};
    next.questions.forEach((q, i) => {
      if (q.type === "order") initialOrders[i] = q.steps || [];
    });
    setOrders(initialOrders);
  };

  const poll = (id: string) => {
    stopPolling();
    pollRef.current = setTimeout(async () => {
      try {
        const res = await axios.get(`${API}/assessments/attempts/${id}`, { withCredentials: true });
        const next: Attempt = res.data.attempt;
        if (next.status === "generating") return poll(id);
        if (next.status === "failed") {
          setAttempt(next);
          setTestError(next.error || "The test could not be created. Please try again.");
          return;
        }
        beginTest(next);
      } catch {
        poll(id); // temporary network error: keep waiting
      }
    }, 2500);
  };

  const startTest = async (course: Course, selectedTopic: string | null, questionCount: number) => {
    setStarting(true);
    setModalError("");
    setTestError("");
    try {
      const res = await axios.post(
        `${API}/assessments/start`,
        { courseId: course._id, topicId: selectedTopic, count: questionCount },
        { withCredentials: true }
      );
      const next: Attempt = res.data.attempt;
      lastStartRef.current = { course, topicId: selectedTopic, count: questionCount };
      setModalCourse(null);
      if (next.status === "ready") beginTest(next);
      else {
        setAttempt(next);
        poll(next._id);
      }
    } catch (err) {
      setModalError(errorMessage(err, "Failed to start the test."));
    } finally {
      setStarting(false);
    }
  };

  const exitTest = () => {
    stopPolling();
    setAttempt(null);
    setAnswers([]);
    setOrders({});
    setTestError("");
  };

  const setAnswer = (index: number, value: Answer) =>
    setAnswers((prev) => prev.map((a, i) => (i === index ? value : a)));

  const moveStep = (qIndex: number, from: number, to: number) => {
    const list = [...(orders[qIndex] || [])];
    if (to < 0 || to >= list.length) return;
    [list[from], list[to]] = [list[to], list[from]];
    setOrders((prev) => ({ ...prev, [qIndex]: list }));
    setAnswer(qIndex, list.map((s) => s.id));
  };

  const answeredCount = answers.filter((a) => a !== null).length;

  const submitTest = async () => {
    if (!attempt) return;
    const unanswered = answers.length - answeredCount;
    if (unanswered > 0 && !window.confirm(`${unanswered} question${unanswered === 1 ? " is" : "s are"} unanswered. Submit anyway?`)) {
      return;
    }
    setSubmitting(true);
    setTestError("");
    try {
      const res = await axios.post(
        `${API}/assessments/attempts/${attempt._id}/submit`,
        { answers },
        { withCredentials: true }
      );
      setAttempt(res.data.attempt);
      setCurrent(0);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setTestError(errorMessage(err, "Failed to submit the test. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const typeCounts = useMemo(() => {
    const counts: Partial<Record<QuestionType, number>> = {};
    attempt?.questions.forEach((q) => {
      counts[q.type] = (counts[q.type] || 0) + 1;
    });
    return counts;
  }, [attempt]);

  // ---------------------------------------------------------------- generating / failed
  if (attempt && (attempt.status === "generating" || attempt.status === "failed")) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-[0_20px_55px_rgba(15,23,42,0.08)]">
          {attempt.status === "generating" ? (
            <>
              <div className="mx-auto mb-5 h-12 w-12 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />
              <h2 className="text-xl font-bold text-slate-900">Preparing your test…</h2>
              <p className="mt-2 text-sm text-slate-600">
                Writing questions on <span className="font-semibold">{attempt.scopeTitle}</span>. This usually takes
                under a minute.
              </p>
              <button onClick={exitTest} className="mt-6 text-sm font-semibold text-slate-500 hover:text-slate-800">
                Cancel
              </button>
            </>
          ) : (
            <>
              <FaTimesCircle className="mx-auto mb-4 text-4xl text-red-500" />
              <h2 className="text-xl font-bold text-slate-900">The test could not be created</h2>
              <p className="mt-2 text-sm text-slate-600">{testError || attempt.error}</p>
              <div className="mt-6 flex justify-center gap-3">
                <button onClick={exitTest} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Back
                </button>
                {lastStartRef.current && (
                  <button
                    onClick={() => {
                      const s = lastStartRef.current!;
                      setAttempt(null);
                      startTest(s.course, s.topicId, s.count);
                    }}
                    className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Try again
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- results
  if (attempt && attempt.status === "submitted") {
    const percent = attempt.total ? Math.round((attempt.score / attempt.total) * 100) : 0;
    const tone = percent >= 75 ? "text-emerald-600" : percent >= 50 ? "text-amber-600" : "text-red-600";
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50 p-4 md:p-6 pt-8 md:pt-10 text-slate-800">
        <div className="mx-auto max-w-4xl">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 md:p-8 text-center shadow-[0_20px_55px_rgba(15,23,42,0.08)]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-700">Test result</p>
            <h2 className="mt-2 text-lg font-semibold text-slate-700">{attempt.scopeTitle}</h2>
            <div className={`mt-4 text-6xl font-extrabold ${tone}`}>
              {attempt.score}/{attempt.total}
            </div>
            <p className="mt-2 text-slate-600">
              {percent}% correct ·{" "}
              {percent >= 75 ? "Excellent work!" : percent >= 50 ? "Good effort, keep practising." : "Review the topic and try again."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                onClick={exitTest}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FaArrowLeft /> Back to courses
              </button>
              {lastStartRef.current && (
                <button
                  onClick={() => {
                    const s = lastStartRef.current!;
                    exitTest();
                    startTest(s.course, s.topicId, s.count);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <FaRedo /> New test
                </button>
              )}
            </div>
          </div>

          <h3 className="mt-8 mb-4 text-lg font-bold text-slate-900">Review your answers</h3>
          <div className="space-y-4">
            {attempt.questions.map((q, i) => (
              <ReviewCard key={i} index={i} question={q} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- taking the test
  if (attempt && attempt.status === "ready") {
    const q = attempt.questions[current];
    const meta = TYPE_META[q.type];
    const isLast = current === attempt.questions.length - 1;
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50 p-4 md:p-6 pt-8 md:pt-10 text-slate-800">
        <div className="mx-auto max-w-6xl">
          <div className="mb-5 flex items-center gap-4">
            <button
              onClick={() => {
                if (window.confirm("Leave this test? Your answers will not be saved.")) exitTest();
              }}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              aria-label="Leave test"
            >
              <FaTimes />
            </button>
            <div>
              <h2 className="text-xl font-bold text-slate-900">{attempt.scopeTitle}</h2>
              <p className="text-sm font-medium text-slate-500">Practice test · {attempt.questions.length} questions</p>
            </div>
          </div>

          <div className="mb-6 flex items-center gap-3">
            <div className="flex flex-1 gap-1.5">
              {attempt.questions.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setCurrent(i)}
                  aria-label={`Question ${i + 1}`}
                  className={`h-2 flex-1 rounded-full transition-colors ${
                    i === current ? "bg-blue-600" : answers[i] !== null ? "bg-blue-300" : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
            <span className="text-sm font-bold text-slate-700">
              {current + 1} / {attempt.questions.length}
            </span>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
            <div className="rounded-3xl border border-slate-200 bg-white p-5 md:p-8 shadow-[0_14px_34px_rgba(15,23,42,0.06)]">
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wider ${meta.chip}`}>
                {meta.icon} {meta.label}
              </span>
              <h3 className="mt-4 text-xl md:text-2xl font-bold leading-snug text-slate-900">{q.question}</h3>
              <p className="mt-2 text-sm text-slate-500">{meta.hint}</p>

              <div className="mt-6">
                {q.type === "mcq" && (
                  <div className="grid gap-3">
                    {(q.options || []).map((option, oi) => {
                      const selected = answers[current] === oi;
                      return (
                        <button
                          key={oi}
                          onClick={() => setAnswer(current, oi)}
                          className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-3.5 text-left transition-all ${
                            selected ? "border-blue-500 bg-blue-50" : "border-slate-200 hover:border-blue-300 hover:bg-blue-50/40"
                          }`}
                        >
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${
                              selected ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {String.fromCharCode(65 + oi)}
                          </span>
                          <span className="font-medium text-slate-800">{option}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {q.type === "truefalse" && (
                  <div className="grid grid-cols-2 gap-3">
                    {[true, false].map((value) => {
                      const selected = answers[current] === value;
                      return (
                        <button
                          key={String(value)}
                          onClick={() => setAnswer(current, value)}
                          className={`rounded-2xl border-2 px-4 py-5 text-lg font-bold transition-all ${
                            selected
                              ? value
                                ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                : "border-red-400 bg-red-50 text-red-700"
                              : "border-slate-200 text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {value ? "True" : "False"}
                        </button>
                      );
                    })}
                  </div>
                )}

                {q.type === "order" && (
                  <div className="space-y-3">
                    {(orders[current] || []).map((step, si, list) => (
                      <div key={step.id} className="flex items-center gap-3 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                          {si + 1}
                        </span>
                        <span className="flex-1 font-medium text-slate-800">{step.text}</span>
                        <div className="flex flex-col gap-1">
                          <button
                            onClick={() => moveStep(current, si, si - 1)}
                            disabled={si === 0}
                            aria-label="Move up"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                          >
                            <FaArrowUp className="text-xs" />
                          </button>
                          <button
                            onClick={() => moveStep(current, si, si + 1)}
                            disabled={si === list.length - 1}
                            aria-label="Move down"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                          >
                            <FaArrowDown className="text-xs" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <button
                      onClick={() => setAnswer(current, (orders[current] || []).map((s) => s.id))}
                      className={`inline-flex items-center gap-2 rounded-xl border-2 border-dashed px-4 py-2.5 text-sm font-semibold ${
                        answers[current] !== null
                          ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                          : "border-blue-300 text-blue-700 hover:bg-blue-50"
                      }`}
                    >
                      <FaCheck /> {answers[current] !== null ? "Order saved" : "This order looks right"}
                    </button>
                  </div>
                )}
              </div>

              {testError && <p className="mt-5 text-sm font-medium text-red-600">{testError}</p>}

              <div className="mt-8 flex items-center justify-between gap-3">
                <button
                  onClick={() => setCurrent((c) => Math.max(0, c - 1))}
                  disabled={current === 0}
                  className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Previous
                </button>
                {isLast ? (
                  <button
                    onClick={submitTest}
                    disabled={submitting}
                    className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {submitting ? "Submitting…" : "Submit test"}
                  </button>
                ) : (
                  <button
                    onClick={() => setCurrent((c) => Math.min(attempt.questions.length - 1, c + 1))}
                    className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Next
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_14px_34px_rgba(15,23,42,0.06)]">
                <p className="mb-3 text-sm font-bold text-slate-800">
                  {answeredCount} answered · {attempt.questions.length - answeredCount} left
                </p>
                <div className="grid grid-cols-5 gap-2">
                  {attempt.questions.map((item, i) => (
                    <button
                      key={i}
                      onClick={() => setCurrent(i)}
                      className={`flex h-12 flex-col items-center justify-center rounded-xl border text-xs font-bold transition-colors ${
                        i === current
                          ? "border-blue-500 ring-2 ring-blue-200 text-blue-700"
                          : answers[i] !== null
                            ? "border-blue-200 bg-blue-50 text-blue-700"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span className="text-[11px] opacity-70">{TYPE_META[item.type].icon}</span>
                      {i + 1}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_14px_34px_rgba(15,23,42,0.06)]">
                <p className="mb-3 text-sm font-bold text-slate-800">Formats in this test</p>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(typeCounts) as QuestionType[]).map((type) => (
                    <span key={type} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${TYPE_META[type].chip}`}>
                      {TYPE_META[type].icon} {TYPE_META[type].label} {typeCounts[type]}
                    </span>
                  ))}
                </div>
              </div>
              <button
                onClick={submitTest}
                disabled={submitting}
                className="w-full rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? "Submitting…" : "Submit test"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- course list
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50 text-gray-800 p-4 md:p-6 pt-8 md:pt-10">
      <div className="mb-7 rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-slate-50 to-sky-50 p-5 md:p-7 shadow-[0_20px_55px_rgba(15,23,42,0.08)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-700">Assessment Center</p>
        <h1 className="mt-2 mb-3 text-4xl font-bold text-slate-900">Prepare</h1>
        <p className="text-base text-slate-600">
          Pick a course and start a test on all topics or one topic. Answer multiple-choice, true / false and
          put-in-order questions, then see your marks and the correct answers.
        </p>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600" />
        </div>
      ) : loadError ? (
        <div className="p-8 text-center">
          <p className="font-medium text-red-600">{loadError}</p>
          <button onClick={loadCourses} className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
            Retry
          </button>
        </div>
      ) : courses.length === 0 ? (
        <p className="p-8 text-center text-slate-500">No courses are available for tests yet.</p>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {courses.map((course) => (
            <div
              key={course._id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_14px_34px_rgba(15,23,42,0.08)]"
            >
              <div>
                <h2 className="text-xl font-bold text-slate-800">{course.title}</h2>
                <div className="mt-3 flex flex-wrap gap-2 text-sm">
                  {course.category && (
                    <span className="rounded-full bg-sky-100 px-2.5 py-1 font-medium text-sky-800">Category: {course.category}</span>
                  )}
                  {course.level && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">Level: {course.level}</span>
                  )}
                </div>
              </div>
              <button
                onClick={() => openModal(course)}
                className="mt-6 inline-flex items-center justify-center gap-2 self-start rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-blue-700"
              >
                <FaPlay className="text-xs" /> Start Test
              </button>
            </div>
          ))}
        </div>
      )}

      {modalCourse && (
        <div
          className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => !starting && setModalCourse(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white p-6 md:p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-700">Start test</p>
                <h3 className="mt-1 text-xl font-bold text-slate-900">{modalCourse.title}</h3>
              </div>
              <button
                onClick={() => setModalCourse(null)}
                disabled={starting}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Close"
              >
                <FaTimes />
              </button>
            </div>

            <p className="mb-2 text-sm font-semibold text-slate-700">What do you want to be tested on?</p>
            <div className="grid grid-cols-2 gap-2">
              {(["all", "topic"] as const).map((value) => (
                <button
                  key={value}
                  onClick={() => setScope(value)}
                  className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold ${
                    scope === value ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {value === "all" ? "All topics" : "One topic"}
                </button>
              ))}
            </div>

            {scope === "topic" && (
              <div className="mt-3">
                {topicsLoading ? (
                  <p className="text-sm text-slate-500">Loading topics…</p>
                ) : chapters.length === 0 ? (
                  <p className="text-sm text-slate-500">This course has no topics yet.</p>
                ) : (
                  <select
                    value={topicId}
                    onChange={(e) => setTopicId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">Choose a topic…</option>
                    {chapters.map((ch) => (
                      <optgroup key={ch._id} label={ch.title}>
                        {ch.topics.map((t) => (
                          <option key={t._id} value={t._id}>
                            {t.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                )}
              </div>
            )}

            <p className="mt-5 mb-2 text-sm font-semibold text-slate-700">Number of questions</p>
            <div className="flex gap-2">
              {questionCounts.map((n) => (
                <button
                  key={n}
                  onClick={() => setCount(n)}
                  className={`flex-1 rounded-xl border-2 px-3 py-2 text-sm font-bold ${
                    count === n ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            {modalError && <p className="mt-4 text-sm font-medium text-red-600">{modalError}</p>}

            <button
              onClick={() => startTest(modalCourse, scope === "topic" ? topicId : null, count)}
              disabled={starting || (scope === "topic" && !topicId)}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <FaPlay className="text-xs" /> {starting ? "Starting…" : "Start Test"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

function ReviewCard({ index, question: q }: { index: number; question: Question }) {
  const meta = TYPE_META[q.type];
  const skipped = q.response === null || q.response === undefined;
  const label = (value: unknown) => {
    if (q.type === "mcq" && typeof value === "number") return `${String.fromCharCode(65 + value)}. ${q.options?.[value] ?? ""}`;
    if (q.type === "truefalse" && typeof value === "boolean") return value ? "True" : "False";
    return "";
  };
  const responseSteps =
    q.type === "order" && Array.isArray(q.response)
      ? (q.response as string[]).map((id) => (q.correctSteps || []).find((s) => s.id === id)?.text || "")
      : [];

  return (
    <div
      className={`rounded-2xl border bg-white p-5 shadow-sm ${q.correct ? "border-emerald-200" : "border-red-200"}`}
    >
      <div className="flex items-start gap-3">
        {q.correct ? (
          <FaCheckCircle className="mt-1 shrink-0 text-xl text-emerald-500" />
        ) : (
          <FaTimesCircle className="mt-1 shrink-0 text-xl text-red-500" />
        )}
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Question {index + 1} · {meta.label}
          </p>
          <p className="mt-1 font-semibold text-slate-900">{q.question}</p>

          {q.type === "order" ? (
            <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
              <div>
                <p className="mb-1 font-semibold text-slate-600">Your order</p>
                {skipped ? (
                  <p className="text-slate-500">Not answered</p>
                ) : (
                  <ol className="list-decimal space-y-0.5 pl-5 text-slate-700">
                    {responseSteps.map((text, i) => (
                      <li key={i}>{text}</li>
                    ))}
                  </ol>
                )}
              </div>
              <div>
                <p className="mb-1 font-semibold text-emerald-700">Correct order</p>
                <ol className="list-decimal space-y-0.5 pl-5 text-slate-700">
                  {(q.correctSteps || []).map((s) => (
                    <li key={s.id}>{s.text}</li>
                  ))}
                </ol>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-1 text-sm">
              <p className={q.correct ? "text-emerald-700" : "text-red-600"}>
                <span className="font-semibold">Your answer:</span> {skipped ? "Not answered" : label(q.response)}
              </p>
              {!q.correct && (
                <p className="text-emerald-700">
                  <span className="font-semibold">Correct answer:</span> {label(q.answer)}
                </p>
              )}
            </div>
          )}

          {q.explanation && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">{q.explanation}</p>}
        </div>
      </div>
    </div>
  );
}

export default AssessmentTab;
