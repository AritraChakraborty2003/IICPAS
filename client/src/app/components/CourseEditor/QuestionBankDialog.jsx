"use client";
// MCQ question bank of a topic, inside the topic editor: every saved question
// (search, edit, delete), how many random questions each student attempt
// shows, and AI generation of more questions. Changes are saved immediately.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import { MdEdit, MdDelete, MdSearch, MdAdd, MdCheckCircle } from "react-icons/md";
import { Modal, Btn, Spinner, inputCls } from "./ui";
import { aiHttp, runAi, errorMessage, formatElapsed } from "./aiClient";

const toast = (title, icon = "success") =>
  Swal.fire({ toast: true, position: "top-end", timer: 2600, showConfirmButton: false, icon, title });

const LETTER = (i) => String.fromCharCode(65 + i);

function QuestionEditor({ value, onSave, onCancel, saving }) {
  const [q, setQ] = useState(() => ({
    question: value.question,
    options: [...value.options],
    correct: Math.max(0, value.options.indexOf(value.answer)),
    explanation: value.explanation || "",
  }));
  const setOption = (i, v) => setQ((s) => ({ ...s, options: s.options.map((o, n) => (n === i ? v : o)) }));
  return (
    <div className="space-y-3">
      <textarea className={`${inputCls} min-h-[70px]`} value={q.question} onChange={(e) => setQ({ ...q, question: e.target.value })} />
      {q.options.map((o, i) => (
        <label key={i} className="flex items-center gap-2">
          <input type="radio" name={`correct-${value._id}`} checked={q.correct === i} onChange={() => setQ({ ...q, correct: i })} title="Correct answer" />
          <span className="w-5 text-sm font-semibold text-slate-500">{LETTER(i)}</span>
          <input className={inputCls} value={o} onChange={(e) => setOption(i, e.target.value)} />
        </label>
      ))}
      <input className={inputCls} placeholder="Explanation shown after answering (optional)" value={q.explanation} onChange={(e) => setQ({ ...q, explanation: e.target.value })} />
      <div className="flex justify-end gap-2">
        <Btn size="sm" variant="ghost" onClick={onCancel}>Cancel</Btn>
        <Btn
          size="sm"
          variant="primary"
          loading={saving}
          onClick={() => onSave({ question: q.question, options: q.options, answer: q.options[q.correct], explanation: q.explanation })}
        >
          Save question
        </Btn>
      </div>
    </div>
  );
}

/**
 * Parse pasted questions. One question per block, blocks separated by a blank line:
 *   1. What is ...?
 *   A) option   (also "A." "(A)" "a)")
 *   B) option
 *   Answer: B   (letter or the option text; "Ans:" works too)
 *   Explanation: optional
 */
export function parseBulkQuestions(text) {
  const blocks = String(text || "").replace(/\r/g, "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block, n) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const options = [];
    let question = "";
    let answer = "";
    let explanation = "";
    for (const line of lines) {
      const opt = line.match(/^\(?([A-Fa-f])[).:]\s+(.+)$/);
      const ans = line.match(/^(?:answer|ans|correct(?:\s+answer)?)\s*[:\-]\s*(.+)$/i);
      const exp = line.match(/^(?:explanation|reason)\s*[:\-]\s*(.+)$/i);
      if (ans) answer = ans[1].trim();
      else if (exp) explanation = exp[1].trim();
      else if (opt && question) options.push(opt[2].trim());
      else if (!options.length) question = `${question} ${line.replace(/^(?:q(?:uestion)?\s*)?\d+\s*[).:-]\s*/i, "")}`.trim();
    }
    const letter = answer.match(/^\(?([A-Fa-f])\)?\.?$/);
    const resolved = letter ? options[letter[1].toUpperCase().charCodeAt(0) - 65] : options.find((o) => o.toLowerCase() === answer.toLowerCase());
    let error = "";
    if (!question) error = "No question text";
    else if (options.length < 2) error = "Needs at least two options (A), B) …)";
    else if (!answer) error = "No 'Answer:' line";
    else if (!resolved) error = `Answer "${answer}" does not match an option`;
    return { n: n + 1, question, options, answer: resolved || "", explanation, error };
  });
}

// Topic bank: questions from that one topic. With `courseId` it is the course's
// FINAL ASSESSMENT bank instead: one bank for the whole course, generated once
// from every chapter, and each student's exam takes 30 random questions from it.
export default function QuestionBankDialog({ open, topicId, courseId, courseName, onClose, getGenerateBody, onChanged }) {
  const isFinal = Boolean(courseId);
  const base = isFinal ? `/ai-course/final-bank/${courseId}` : `/ai-course/mcq-bank/${topicId}`;
  const defaultTotal = isFinal ? 300 : 200;
  const [bank, setBank] = useState(null); // { total, shuffleCount, questions }
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [shuffle, setShuffle] = useState(5);
  const [savingShuffle, setSavingShuffle] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [editing, setEditing] = useState(null); // question id
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState(null); // { status: form|running|done|error, total, mode, progress, elapsed, result, error }
  const [adding, setAdding] = useState(null); // null | "one" | "bulk"
  const [bulkText, setBulkText] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const bulkParsed = useMemo(() => (adding === "bulk" ? parseBulkQuestions(bulkText) : []), [adding, bulkText]);
  const stopRef = useRef(false);
  // Final Assessment only: exam settings and the chapters to generate from
  const [minutes, setMinutes] = useState(30);
  const [savingSettings, setSavingSettings] = useState(false);
  const [chosen, setChosen] = useState(null); // null = all chapters, else Set of chapter ids

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const { data } = await aiHttp.get(base, { params: { questions: 1 } });
      setBank(data.bank);
      setShuffle(data.bank.shuffleCount || 5);
      if (data.bank.finalAssessment) setMinutes(data.bank.durationMinutes || 30);
      setSelected(new Set());
      return data.bank;
    } catch (err) {
      setLoadError(errorMessage(err, "Could not load the question bank."));
      return null;
    }
  }, [base]);

  useEffect(() => {
    if (!open) return undefined;
    stopRef.current = false;
    setBank(null);
    setSearch("");
    setEditing(null);
    setGen(null);
    setAdding(null);
    setBulkText("");
    load().then((b) => b && !b.total && setGen({ status: "form", total: defaultTotal, mode: "add" }));
    return () => {
      stopRef.current = true;
    };
  }, [open, load]);

  const questions = bank?.questions || [];
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return questions.map((q, i) => [q, i]);
    return questions
      .map((q, i) => [q, i])
      .filter(([q]) => `${q.question} ${q.options.join(" ")} ${q.explanation}`.toLowerCase().includes(term));
  }, [questions, search]);

  const changed = () => onChanged?.();

  // Save questions typed or pasted by the admin (no AI)
  const addQuestions = async (list) => {
    setAddBusy(true);
    try {
      const { data } = await aiHttp.post(`${base}/questions`, { questions: list });
      const notes = [
        data.duplicates ? `${data.duplicates} duplicate${data.duplicates === 1 ? "" : "s"} skipped` : "",
        data.overLimit ? `${data.overLimit} over the 500 limit` : "",
        data.errors?.length ? `${data.errors.length} with problems` : "",
      ].filter(Boolean).join(", ");
      toast(`${data.added} question${data.added === 1 ? "" : "s"} added; the bank now has ${data.total}.${notes ? ` (${notes})` : ""}`);
      setAdding(null);
      setBulkText("");
      await load();
      changed();
      return true;
    } catch (err) {
      toast(errorMessage(err, "Could not add the questions."), "error");
      return false;
    } finally {
      setAddBusy(false);
    }
  };

  const saveShuffle = async () => {
    const n = parseInt(shuffle, 10);
    if (!(n >= 1 && n <= 100)) return toast("Questions per attempt must be between 1 and 100.", "warning");
    setSavingShuffle(true);
    try {
      const { data } = await aiHttp.put(`${base}/settings`, { shuffleCount: n });
      setBank((b) => ({ ...b, shuffleCount: data.bank.shuffleCount }));
      toast(`Saved. Each student attempt shows ${data.bank.shuffleCount} random questions.`);
    } catch (err) {
      toast(errorMessage(err, "Could not save the setting."), "error");
    } finally {
      setSavingShuffle(false);
    }
  };

  const deleteIds = async (ids) => {
    if (!ids.length) return;
    const ok = (
      await Swal.fire({
        title: ids.length === 1 ? "Delete this question?" : `Delete ${ids.length} questions?`,
        text: "Students will no longer get them. This cannot be undone.",
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "Delete",
        confirmButtonColor: "#dc2626",
      })
    ).isConfirmed;
    if (!ok) return;
    setBusy(true);
    try {
      await aiHttp.post(`${base}/questions/delete`, { ids });
      const gone = new Set(ids);
      setBank((b) => ({ ...b, total: b.total - ids.length, questions: b.questions.filter((q) => !gone.has(q._id)) }));
      setSelected(new Set());
      changed();
      toast(ids.length === 1 ? "Question deleted." : `${ids.length} questions deleted.`);
    } catch (err) {
      toast(errorMessage(err, "Could not delete."), "error");
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (id, body) => {
    setBusy(true);
    try {
      const { data } = await aiHttp.put(`${base}/questions/${id}`, body);
      setBank((b) => ({ ...b, questions: b.questions.map((q) => (q._id === id ? data.question : q)) }));
      setEditing(null);
      changed();
      toast("Question saved.");
    } catch (err) {
      toast(errorMessage(err, "Could not save the question."), "error");
    } finally {
      setBusy(false);
    }
  };

  const saveExamSettings = async () => {
    const q = parseInt(shuffle, 10);
    const m = parseInt(minutes, 10);
    if (!(q >= 5 && q <= 100)) return toast("Questions per exam must be from 5 to 100.", "warning");
    if (!(m >= 5 && m <= 300)) return toast("Exam time must be from 5 to 300 minutes.", "warning");
    setSavingSettings(true);
    try {
      const { data } = await aiHttp.put(`${base}/settings`, { questionsPerExam: q, durationMinutes: m });
      setBank((b) => ({ ...b, shuffleCount: data.bank.shuffleCount, durationMinutes: data.bank.durationMinutes }));
      toast(`Saved. Each exam: ${data.bank.shuffleCount} questions in ${data.bank.durationMinutes} minutes.`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSavingSettings(false);
    }
  };

  const generate = async () => {
    const total = parseInt(gen?.total, 10);
    const n = parseInt(shuffle, 10);
    const minTotal = isFinal ? 30 : 5;
    if (isFinal && chosen && !chosen.size) return toast("Choose at least one chapter, or tick All chapters.", "warning");
    if (!(total >= minTotal && total <= 500)) return toast(`Total questions must be between ${minTotal} and 500.`, "warning");
    if (
      isFinal &&
      !(await Swal.fire({
        title: `Generate ${total} questions with AI?`,
        html: `Questions are written once from <b>${chosen ? `${chosen.size} chosen chapter${chosen.size === 1 ? "" : "s"}` : "all chapters"}</b> of the course and saved here. This uses the AI credit once; students never trigger AI.`,
        icon: "question",
        showCancelButton: true,
        confirmButtonText: "Generate",
      })).isConfirmed
    )
      return;
    if (!(n >= 1 && n <= 100)) return toast("Questions per attempt must be between 1 and 100.", "warning");
    const mode = bank?.total ? gen.mode : "add";
    if (mode === "replace" && !(await Swal.fire({ title: `Replace all ${bank.total} questions?`, text: "The current questions are deleted when the new ones are saved.", icon: "warning", showCancelButton: true, confirmButtonText: "Replace", confirmButtonColor: "#dc2626" })).isConfirmed) return;
    setGen({ status: "running", total, mode, progress: { done: 0, total }, elapsed: "0:00" });
    try {
      const { result } = await runAi(
        base,
        isFinal ? { total, mode, chapterIds: chosen ? [...chosen] : [] } : { ...(getGenerateBody?.() || {}), total, shuffleCount: n, mode },
        {
          onTick: (job, ms) => setGen((s) => (s ? { ...s, elapsed: formatElapsed(ms), progress: job?.progress || s.progress } : s)),
          shouldStop: () => stopRef.current,
          maxMs: 400000,
        }
      );
      setGen({ status: "done", result });
      setSearch("");
      await load();
      changed();
    } catch (err) {
      if (stopRef.current) return;
      setGen({ status: "error", total, mode, error: errorMessage(err) });
    }
  };

  const running = gen?.status === "running";
  const pct = gen?.progress?.total ? Math.round((Math.min(gen.progress.done, gen.progress.total) / gen.progress.total) * 100) : 0;
  const allShownSelected = filtered.length > 0 && filtered.every(([q]) => selected.has(q._id));

  return (
    <Modal
      open={open}
      onClose={() => {
        if (running) toast("Generation continues in the background; reopen MCQ Bank in a minute to see the questions.", "info");
        // The editor uses the saved bank size to offer removing old inline quizzes
        onClose({ bankTotal: bank?.total || 0, running });
      }}
      size="xl"
      title={isFinal ? `Final Assessment MCQ bank${courseName ? ` - ${courseName}` : ""}` : "MCQ question bank"}
      subtitle={
        bank
          ? isFinal
            ? `Whole course · ${bank.total} question${bank.total === 1 ? "" : "s"} in the bank · each student gets ${bank.shuffleCount} random questions`
            : `${bank.total} question${bank.total === 1 ? "" : "s"} saved for this topic · each student attempt shows ${bank.shuffleCount} at random`
          : "Loading…"
      }
      bodyClassName="bg-slate-50 p-4 sm:p-5"
    >
      {loadError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {loadError}{" "}
          <button type="button" className="font-semibold underline" onClick={load}>
            Retry
          </button>
        </div>
      )}
      {!bank && !loadError && (
        <div className="flex justify-center py-16 text-slate-500">
          <Spinner className="h-7 w-7" />
        </div>
      )}

      {bank && (
        <div className="space-y-4">
          {/* Settings + generate */}
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
            {isFinal ? (
              <div className="flex flex-wrap gap-3">
                <div className="rounded-lg bg-emerald-50 px-4 py-2 text-emerald-900">
                  <div className="text-2xl font-bold leading-tight">{bank.total}</div>
                  <div className="text-xs font-semibold">questions in the bank (max 500)</div>
                </div>
                <label className="text-sm font-semibold text-slate-700">
                  Questions per exam
                  <input type="number" min={5} max={100} value={shuffle} onChange={(e) => setShuffle(e.target.value)} className={`${inputCls} mt-1 block w-28 py-2`} />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Exam time (minutes)
                  <input type="number" min={5} max={300} value={minutes} onChange={(e) => setMinutes(e.target.value)} className={`${inputCls} mt-1 block w-28 py-2`} />
                </label>
                {(Number(shuffle) !== bank.shuffleCount || Number(minutes) !== bank.durationMinutes) && (
                  <div className="self-end">
                    <Btn variant="primary" loading={savingSettings} onClick={saveExamSettings}>
                      Save exam settings
                    </Btn>
                  </div>
                )}
                {bank.total > 0 && bank.total < bank.shuffleCount && (
                  <p className="w-full text-xs font-semibold text-red-700">
                    Needs at least {bank.shuffleCount} questions (one full exam) before the exam uses this bank.
                  </p>
                )}
                <p className="w-full text-xs text-slate-500">
                  Every student gets a different set of questions in a shuffled order (options shuffled too), even when they sit the exam at the same time.
                  Keep the bank at least 10 times the questions per exam (e.g. 300+ for a {bank.shuffleCount}-question exam) so papers overlap little.
                </p>
              </div>
            ) : (
            <label className="text-sm font-semibold text-slate-700">
              Questions per student attempt
              <div className="mt-1 flex gap-2">
                <input type="number" min={1} max={100} value={shuffle} onChange={(e) => setShuffle(e.target.value)} className={`${inputCls} w-24 py-2`} />
                {bank.total > 0 && Number(shuffle) !== bank.shuffleCount && (
                  <Btn size="sm" variant="primary" loading={savingShuffle} onClick={saveShuffle}>
                    Save
                  </Btn>
                )}
              </div>
            </label>
            )}
            <div className="ml-auto">
              <div className="flex flex-wrap gap-2">
                <Btn variant="ghost" onClick={() => setAdding(adding === "one" ? null : "one")}>
                  <MdEdit /> Add question
                </Btn>
                <Btn variant="ghost" onClick={() => setAdding(adding === "bulk" ? null : "bulk")}>
                  <MdAdd /> Bulk add (paste)
                </Btn>
                {!gen || gen.status === "done" ? (
                  <Btn variant="primary" onClick={() => setGen({ status: "form", total: defaultTotal, mode: "add" })}>
                    <MdAdd /> Generate questions
                  </Btn>
                ) : null}
              </div>
            </div>

            {(gen?.status === "form" || gen?.status === "error") && (
              <div className="w-full rounded-lg border border-blue-100 bg-blue-50/60 p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm font-semibold text-slate-700">
                    Total questions to generate
                    <input type="number" min={isFinal ? 30 : 5} max={500} value={gen.total} onChange={(e) => setGen({ ...gen, total: e.target.value })} className={`${inputCls} mt-1 w-28 py-2`} />
                  </label>
                  {bank.total > 0 && (
                    <label className="text-sm font-semibold text-slate-700">
                      Existing {bank.total} questions
                      <select value={gen.mode} onChange={(e) => setGen({ ...gen, mode: e.target.value })} className={`${inputCls} mt-1 py-2`}>
                        <option value="add">Keep them and add new ones (no repeats)</option>
                        <option value="replace">Replace them</option>
                      </select>
                    </label>
                  )}
                  {isFinal && (
                    <div className="w-full rounded-md border border-slate-200 bg-white p-3">
                      <p className="text-sm font-semibold text-slate-700">Chapters to generate questions from</p>
                      <label className="mt-2 flex items-center gap-2 text-sm font-semibold text-emerald-800">
                        <input type="checkbox" checked={!chosen} onChange={(e) => setChosen(e.target.checked ? null : new Set())} />
                        All chapters (whole course)
                      </label>
                      <div className="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                        {(bank.chapters || []).map((c) => (
                          <label key={c._id} className={`flex items-center gap-2 text-sm ${c.ready ? "text-slate-700" : "text-slate-400"}`} title={c.ready ? "" : "No lesson content yet - skipped"}>
                            <input
                              type="checkbox"
                              disabled={!c.ready}
                              checked={c.ready && (!chosen || chosen.has(c._id))}
                              onChange={(e) => {
                                const next = new Set(chosen || (bank.chapters || []).filter((x) => x.ready).map((x) => x._id));
                                if (e.target.checked) next.add(c._id);
                                else next.delete(c._id);
                                const allReady = (bank.chapters || []).filter((x) => x.ready).every((x) => next.has(x._id));
                                setChosen(allReady ? null : next);
                              }}
                            />
                            {c.title}
                            {!c.ready && " (no lessons yet)"}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="ml-auto flex gap-2">
                    {bank.total > 0 && (
                      <Btn variant="ghost" onClick={() => setGen(null)}>
                        Cancel
                      </Btn>
                    )}
                    <Btn variant="primary" onClick={generate}>
                      {gen.status === "error" ? "Try again" : "Generate & save"}
                    </Btn>
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {isFinal
                    ? "Generated once from the lessons of the chosen chapters (more questions from bigger chapters) and saved to this course. Each exam then takes its questions at random from this bank, so students get different papers. Students never use AI. 300 questions take about 2-4 minutes."
                    : "Generated once from the lesson text in the editor and saved to this topic. Students never use AI. 200 questions take about 1-2 minutes."}
                </p>
                {gen.status === "error" && <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{gen.error}</p>}
              </div>
            )}

            {running && (
              <div className="w-full rounded-lg border border-blue-100 bg-blue-50/60 p-3">
                <p className="text-sm font-semibold text-slate-800">
                  Generating {gen.total} questions… {gen.progress?.done ? `${Math.min(gen.progress.done, gen.total)} ready` : ""}
                  <span className="ml-2 font-normal text-slate-500">{gen.elapsed}</span>
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-blue-600 transition-all duration-500" style={{ width: `${Math.max(4, pct)}%` }} />
                </div>
              </div>
            )}

            {gen?.status === "done" && gen.result && (
              <p className="flex w-full items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                <MdCheckCircle className="shrink-0 text-lg" />
                {gen.result.added} question{gen.result.added === 1 ? "" : "s"} {gen.result.mode === "replace" ? "saved" : "added"}; the bank now has {gen.result.bankTotal}.
                {gen.result.added < gen.result.requested ? ` ${gen.result.requested - gen.result.added} were dropped as duplicates.` : ""}
              </p>
            )}
            {isFinal && (gen?.result?.perChapter || bank.generatedFrom || []).length > 0 && (
              <details className="w-full text-xs text-slate-600">
                <summary className="cursor-pointer font-semibold">Questions per chapter (last AI generation)</summary>
                <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
                  {(gen?.result?.perChapter || bank.generatedFrom).map((c) => (
                    <li key={c.title}>
                      {c.title}: {c.added ?? c.count}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          {adding === "one" && (
            <div className="rounded-xl border border-blue-200 bg-white p-4">
              <p className="mb-3 text-sm font-semibold text-slate-800">New question (tick the correct option)</p>
              <QuestionEditor
                value={{ _id: "new", question: "", options: ["", "", "", ""], answer: "", explanation: "" }}
                saving={addBusy}
                onCancel={() => setAdding(null)}
                onSave={(q) => addQuestions([q])}
              />
            </div>
          )}

          {adding === "bulk" && (
            <div className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
              <div>
                <p className="text-sm font-semibold text-slate-800">Paste questions (up to 500 in total)</p>
                <p className="mt-1 text-xs text-slate-500">
                  One question per block, with a blank line between questions. Copy from Word or Excel in this format:
                </p>
                <pre className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{`1. Which concept requires expenses to be matched with revenue?
A) Matching concept
B) Money measurement
C) Business entity
D) Dual aspect
Answer: A
Explanation: Expenses are recorded in the period of the related revenue.`}</pre>
              </div>
              <textarea
                className={`${inputCls} min-h-[220px] font-mono text-xs`}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder="Paste your questions here…"
              />
              {bulkParsed.length > 0 && (
                <div className="text-sm">
                  <p className="font-semibold text-slate-700">
                    {bulkParsed.filter((q) => !q.error).length} ready to add
                    {bulkParsed.some((q) => q.error) ? ` · ${bulkParsed.filter((q) => q.error).length} need fixing` : ""}
                  </p>
                  {bulkParsed.filter((q) => q.error).slice(0, 8).map((q) => (
                    <p key={q.n} className="mt-1 text-xs text-red-700">
                      Question {q.n}: {q.error}
                    </p>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Btn size="sm" variant="ghost" onClick={() => setAdding(null)}>Cancel</Btn>
                <Btn
                  size="sm"
                  variant="primary"
                  loading={addBusy}
                  onClick={() => {
                    const ok = bulkParsed.filter((q) => !q.error);
                    if (!ok.length) return toast("No complete questions found. Check the format.", "warning");
                    return addQuestions(ok.map(({ question, options, answer, explanation }) => ({ question, options, answer, explanation })));
                  }}
                >
                  Add {bulkParsed.filter((q) => !q.error).length || ""} questions
                </Btn>
              </div>
            </div>
          )}

          {/* Search + bulk actions */}
          {bank.total > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[240px] flex-1">
                <MdSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search questions, options or explanations…" className={`${inputCls} py-2 pl-9`} />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={allShownSelected}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      filtered.forEach(([q]) => (allShownSelected ? next.delete(q._id) : next.add(q._id)));
                      return next;
                    })
                  }
                />
                Select {search ? "shown" : "all"}
              </label>
              {selected.size > 0 && (
                <Btn size="sm" variant="danger" loading={busy} onClick={() => deleteIds([...selected])}>
                  <MdDelete /> Delete {selected.size}
                </Btn>
              )}
              <span className="text-sm text-slate-500">
                {search ? `${filtered.length} of ${bank.total}` : `${bank.total} questions`}
              </span>
            </div>
          )}

          {/* Questions */}
          {bank.total === 0 && !gen && !adding && <p className="py-10 text-center text-sm text-slate-500">No questions yet. Add, paste or generate questions to build the bank.</p>}
          <ol className="space-y-3">
            {filtered.map(([q, i]) => (
              <li key={q._id} className={`rounded-xl border bg-white p-4 ${selected.has(q._id) ? "border-blue-300 ring-1 ring-blue-100" : "border-slate-200"}`}>
                {editing === q._id ? (
                  <QuestionEditor value={q} saving={busy} onCancel={() => setEditing(null)} onSave={(body) => saveEdit(q._id, body)} />
                ) : (
                  <div className="flex gap-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selected.has(q._id)}
                      onChange={() =>
                        setSelected((s) => {
                          const next = new Set(s);
                          if (next.has(q._id)) next.delete(q._id);
                          else next.add(q._id);
                          return next;
                        })
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800">
                        <span className="mr-1 text-slate-400">{i + 1}.</span> {q.question}
                      </p>
                      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                        {q.options.map((o, n) => (
                          <li key={n} className={`rounded-md px-2 py-1 text-sm ${o === q.answer ? "bg-emerald-50 font-semibold text-emerald-700" : "text-slate-600"}`}>
                            {LETTER(n)}. {o} {o === q.answer && "✓"}
                          </li>
                        ))}
                      </ul>
                      {q.explanation && <p className="mt-2 text-xs text-slate-500">{q.explanation}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col gap-1">
                      <button type="button" title="Edit" className="rounded-md p-1.5 text-blue-600 hover:bg-blue-50" onClick={() => setEditing(q._id)}>
                        <MdEdit className="text-lg" />
                      </button>
                      <button type="button" title="Delete" className="rounded-md p-1.5 text-red-600 hover:bg-red-50" disabled={busy} onClick={() => deleteIds([q._id])}>
                        <MdDelete className="text-lg" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}
