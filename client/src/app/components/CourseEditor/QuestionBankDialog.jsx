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

export default function QuestionBankDialog({ open, topicId, onClose, getGenerateBody, onChanged }) {
  const [bank, setBank] = useState(null); // { total, shuffleCount, questions }
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [shuffle, setShuffle] = useState(5);
  const [savingShuffle, setSavingShuffle] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [editing, setEditing] = useState(null); // question id
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState(null); // { status: form|running|done|error, total, mode, progress, elapsed, result, error }
  const stopRef = useRef(false);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const { data } = await aiHttp.get(`/ai-course/mcq-bank/${topicId}`, { params: { questions: 1 } });
      setBank(data.bank);
      setShuffle(data.bank.shuffleCount || 5);
      setSelected(new Set());
      return data.bank;
    } catch (err) {
      setLoadError(errorMessage(err, "Could not load the question bank."));
      return null;
    }
  }, [topicId]);

  useEffect(() => {
    if (!open) return undefined;
    stopRef.current = false;
    setBank(null);
    setSearch("");
    setEditing(null);
    setGen(null);
    load().then((b) => b && !b.total && setGen({ status: "form", total: 200, mode: "add" }));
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

  const saveShuffle = async () => {
    const n = parseInt(shuffle, 10);
    if (!(n >= 1 && n <= 100)) return toast("Questions per attempt must be between 1 and 100.", "warning");
    setSavingShuffle(true);
    try {
      const { data } = await aiHttp.put(`/ai-course/mcq-bank/${topicId}/settings`, { shuffleCount: n });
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
      await aiHttp.post(`/ai-course/mcq-bank/${topicId}/questions/delete`, { ids });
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
      const { data } = await aiHttp.put(`/ai-course/mcq-bank/${topicId}/questions/${id}`, body);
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

  const generate = async () => {
    const total = parseInt(gen?.total, 10);
    const n = parseInt(shuffle, 10);
    if (!(total >= 5 && total <= 500)) return toast("Total questions must be between 5 and 500.", "warning");
    if (!(n >= 1 && n <= 100)) return toast("Questions per attempt must be between 1 and 100.", "warning");
    const mode = bank?.total ? gen.mode : "add";
    if (mode === "replace" && !(await Swal.fire({ title: `Replace all ${bank.total} questions?`, text: "The current questions are deleted when the new ones are saved.", icon: "warning", showCancelButton: true, confirmButtonText: "Replace", confirmButtonColor: "#dc2626" })).isConfirmed) return;
    setGen({ status: "running", total, mode, progress: { done: 0, total }, elapsed: "0:00" });
    try {
      const { result } = await runAi(
        `/ai-course/mcq-bank/${topicId}`,
        { ...(getGenerateBody?.() || {}), total, shuffleCount: n, mode },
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
      title="MCQ question bank"
      subtitle={bank ? `${bank.total} question${bank.total === 1 ? "" : "s"} saved for this topic · each student attempt shows ${bank.shuffleCount} at random` : "Loading…"}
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
            <div className="ml-auto">
              {!gen || gen.status === "done" ? (
                <Btn variant="primary" onClick={() => setGen({ status: "form", total: 200, mode: "add" })}>
                  <MdAdd /> Generate questions
                </Btn>
              ) : null}
            </div>

            {(gen?.status === "form" || gen?.status === "error") && (
              <div className="w-full rounded-lg border border-blue-100 bg-blue-50/60 p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm font-semibold text-slate-700">
                    Total questions to generate
                    <input type="number" min={5} max={500} value={gen.total} onChange={(e) => setGen({ ...gen, total: e.target.value })} className={`${inputCls} mt-1 w-28 py-2`} />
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
                  Generated once from the lesson text in the editor and saved to this topic. Students never use AI. 200 questions take about 1-2 minutes.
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
          </div>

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
          {bank.total === 0 && !gen && <p className="py-10 text-center text-sm text-slate-500">No questions yet. Generate questions to build the bank.</p>}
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
