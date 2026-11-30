"use client";
// Topic editor › AI › Case Study / Assignment: choose how many to create; AI
// writes them from the lesson and saves them to the chapter in the same format
// as the Case Study / Assignment builders (title, description, content, tasks,
// optional MCQ question set). They can then be opened and edited as usual.
import React, { useEffect, useRef, useState } from "react";
import { MdCheckCircle, MdOpenInNew } from "react-icons/md";
import { Modal, Btn, inputCls } from "./ui";
import { runAi, errorMessage, formatElapsed } from "./aiClient";

const LABELS = {
  assignment: { one: "assignment", many: "assignments", title: "Assignments" },
  "case-study": { one: "case study", many: "case studies", title: "Case Studies" },
};

export default function ChapterItemsDialog({ open, kind, chapterTitle, getBody, onClose, onCreated, onOpenItem }) {
  const L = LABELS[kind] || LABELS.assignment;
  const [count, setCount] = useState(3);
  const [questionCount, setQuestionCount] = useState(5);
  const [instructions, setInstructions] = useState("");
  const [state, setState] = useState({ status: "form" }); // form | running | done | error
  const stopRef = useRef(false);

  useEffect(() => {
    if (!open) return undefined;
    stopRef.current = false;
    setState({ status: "form" });
    return () => {
      stopRef.current = true;
    };
  }, [open, kind]);

  const generate = async () => {
    const n = parseInt(count, 10);
    const q = parseInt(questionCount, 10);
    if (!(n >= 1 && n <= 10)) return setState({ status: "error", error: `Choose between 1 and 10 ${L.many}.` });
    if (!(q >= 0 && q <= 20)) return setState({ status: "error", error: "Questions per item must be between 0 and 20." });
    setState({ status: "running", elapsed: "0:00", progress: { done: 0, total: n, stage: "planning" } });
    try {
      const { result } = await runAi(
        `/ai-course/chapter-items/${kind}`,
        { ...(getBody?.() || {}), count: n, questionCount: q, instructions },
        {
          onTick: (job, ms) => setState((s) => (s.status === "running" ? { ...s, elapsed: formatElapsed(ms), progress: job?.progress || s.progress } : s)),
          shouldStop: () => stopRef.current,
          maxMs: 420000,
        }
      );
      setState({ status: "done", result });
      onCreated?.(result);
    } catch (err) {
      if (stopRef.current) return;
      setState({ status: "error", error: errorMessage(err) });
      // Items are saved one by one, so some may exist even after a failure
      onCreated?.(null);
    }
  };

  const running = state.status === "running";
  const p = state.progress || {};
  const pct = p.total ? Math.round((Math.min(p.done || 0, p.total) / p.total) * 100) : 0;
  const created = state.result?.created || [];
  const failed = state.result?.failed || [];

  return (
    <Modal
      open={open}
      onClose={() => {
        if (running) stopRef.current = true;
        onClose();
      }}
      size="lg"
      title={`Generate ${L.title} with AI`}
      subtitle={`Written from this lesson and added to ${chapterTitle ? `the chapter “${chapterTitle}”` : "this chapter"}`}
      bodyClassName="bg-slate-50 p-4 sm:p-5"
    >
      {(state.status === "form" || state.status === "error") && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              Number of {L.many}
              <input type="number" min={1} max={10} value={count} onChange={(e) => setCount(e.target.value)} className={`${inputCls} mt-1 py-2`} />
              <span className="mt-1 block text-xs font-normal text-slate-500">1-10. Each covers a different part of the lesson.</span>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              MCQ questions in each
              <input type="number" min={0} max={20} value={questionCount} onChange={(e) => setQuestionCount(e.target.value)} className={`${inputCls} mt-1 py-2`} />
              <span className="mt-1 block text-xs font-normal text-slate-500">Saved as a question set; 0 for none.</span>
            </label>
          </div>
          <label className="block text-sm font-semibold text-slate-700">
            Extra instructions (optional)
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={3}
              placeholder="e.g. Use trading companies in Dubai, include calculations, keep them at beginner level…"
              className={`${inputCls} mt-1`}
            />
          </label>
          <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-xs text-slate-600">
            Each {L.one} gets a title, description, full content, 3-5 tasks{Number(questionCount) > 0 ? " and a question set" : ""}, in the same format as the {L.title} section. They are saved to the chapter straight away; open any of them afterwards to review, edit or add simulations.
          </div>
          {state.status === "error" && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={onClose}>
              Cancel
            </Btn>
            <Btn variant="primary" onClick={generate}>
              {state.status === "error" ? "Try again" : `Generate ${Number(count) || ""} ${Number(count) === 1 ? L.one : L.many}`}
            </Btn>
          </div>
        </div>
      )}

      {running && (
        <div className="rounded-xl border border-blue-100 bg-white p-5">
          <p className="text-sm font-semibold text-slate-800">
            {p.stage === "planning" ? `Planning ${p.total} ${p.total === 1 ? L.one : L.many}…` : `Writing ${L.many}… ${p.done || 0} of ${p.total} done`}
            <span className="ml-2 font-normal text-slate-500">{state.elapsed}</span>
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-blue-600 transition-all duration-500" style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
          <p className="mt-3 text-xs text-slate-500">This takes about 1-3 minutes. Each one is saved as soon as it is written.</p>
        </div>
      )}

      {state.status === "done" && (
        <div className="space-y-3">
          <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            <MdCheckCircle className="shrink-0 text-lg" />
            {created.length} {created.length === 1 ? L.one : L.many} added to the chapter.
            {failed.length ? ` ${failed.length} could not be written - try again for those.` : ""}
          </p>
          <ul className="space-y-2">
            {created.map((it) => (
              <li key={it._id} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{it.title}</p>
                  <p className="text-xs text-slate-500">
                    {it.tasks} task{it.tasks === 1 ? "" : "s"}
                    {it.questions ? ` · ${it.questions} questions` : ""}
                  </p>
                </div>
                {onOpenItem && (
                  <Btn
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenItem(kind, it._id);
                    }}
                  >
                    <MdOpenInNew /> Open
                  </Btn>
                )}
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setState({ status: "form" })}>
              Generate more
            </Btn>
            <Btn variant="primary" onClick={onClose}>
              Done
            </Btn>
          </div>
        </div>
      )}
    </Modal>
  );
}
