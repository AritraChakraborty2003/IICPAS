"use client";
// Assignment / case study editor inside the topic workspace. It uses the same
// ribbon editor (and the same full-screen navigator) as topics, so admins can
// write or AI-generate an assignment or case study without leaving the editor.
// Only title, description and the main rich-text content are edited here;
// tasks, simulations and question sets are kept exactly as they are.
import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import Swal from "sweetalert2";
import { getApiBase } from "@/lib/apiBase";
import AdvancedCourseEditor from "../../components/CourseEditor/AdvancedCourseEditor";
import { runAi, errorMessage } from "../../components/CourseEditor/aiClient";

const API_BASE = getApiBase();

export const ITEM_KINDS = {
  assignment: { label: "Assignment", plural: "Assignments", endpoint: "assignments", badge: "bg-purple-100 text-purple-700", button: "bg-purple-600 hover:bg-purple-700" },
  "case-study": { label: "Case Study", plural: "Case Studies", endpoint: "case-studies", badge: "bg-green-100 text-green-700", button: "bg-green-600 hover:bg-green-700" },
};

const toast = (title, icon = "success") =>
  Swal.fire({ toast: true, position: "top-end", timer: 2600, showConfirmButton: false, icon, title });

const plain = (h = "") => String(h).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

export default function ChapterItemEditor({
  kind,
  item, // saved document, or null for a new one
  initialTitle = "",
  autoGenerate = false,
  chapterId,
  chapterName,
  courseId,
  courseName,
  onSaved,
  onCancel,
  onDirtyChange,
  editorNavigator,
  editorFullscreen,
  onEditorFullscreenChange,
}) {
  const k = ITEM_KINDS[kind];
  const editorRef = useRef(null);
  const contentList = item?.content || [];
  // The editor works on the first rich-text block; other blocks are left alone
  const richIndex = contentList.findIndex((c) => c.type === "rich");
  const [title, setTitle] = useState(item?.title || initialTitle);
  const [description, setDescription] = useState(item?.description || "");
  const [html, setHtml] = useState(richIndex >= 0 ? contentList[richIndex].richTextContent || "" : "");
  const [saving, setSaving] = useState(false);
  const [descBusy, setDescBusy] = useState(false);
  const baseline = useRef({ title, description, text: plain(html) });

  useEffect(() => {
    const b = baseline.current;
    onDirtyChange?.(title !== b.title || description !== b.description || plain(html) !== b.text);
  }, [title, description, html, onDirtyChange]);

  // "Add … with AI" from the navigator opens the generator once the editor is ready
  useEffect(() => {
    if (!autoGenerate) return undefined;
    let stopped = false;
    const started = Date.now();
    const tick = () => {
      if (stopped) return;
      if (editorRef.current?.generateWithAi) editorRef.current.generateWithAi();
      else if (Date.now() - started < 8000) setTimeout(tick, 200);
    };
    const t = setTimeout(tick, 400);
    return () => {
      stopped = true;
      clearTimeout(t);
    };
  }, [autoGenerate]);

  const buildContent = (latestHtml) => {
    const mapped = contentList.map((c, i) => ({
      ...(c._id ? { _id: c._id } : {}),
      type: c.type,
      videoUrl: c.videoUrl,
      videoBase64: c.videoBase64,
      textContent: c.textContent,
      richTextContent: i === richIndex ? latestHtml : c.richTextContent,
      order: i,
    }));
    if (richIndex < 0 && plain(latestHtml)) mapped.unshift({ type: "rich", richTextContent: latestHtml, order: 0 });
    return mapped.map((c, i) => ({ ...c, order: i }));
  };

  const save = async () => {
    const latest = editorRef.current?.getHtml?.() ?? html;
    if (!title.trim()) {
      Swal.fire("Title required", `Enter the ${k.label.toLowerCase()} title first.`, "warning");
      return;
    }
    setSaving(true);
    try {
      const body = { title: title.trim(), description: description.trim(), chapterId, content: buildContent(latest) };
      const res = item?._id
        ? await axios.put(`${API_BASE}/${k.endpoint}/${item._id}`, body)
        : await axios.post(`${API_BASE}/${k.endpoint}`, { ...body, tasks: [], simulations: [], questionSets: [] });
      if (res.data?.success === false) throw new Error(res.data?.error || "Save failed");
      const saved = res.data?.data || res.data;
      editorRef.current?.snapshot?.("Saved");
      baseline.current = { title, description, text: plain(latest) };
      onDirtyChange?.(false);
      toast(`${k.label} saved.`);
      onSaved?.({ kind, id: saved?._id || item?._id });
    } catch (err) {
      Swal.fire("Error", `Could not save the ${k.label.toLowerCase()}: ${err?.response?.data?.error || err.message}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const summarize = async () => {
    const source = plain(editorRef.current?.getHtml?.() ?? html);
    if (!source) return toast(`Write or generate the ${k.label.toLowerCase()} first - the description is summarised from it.`, "info");
    if (description.trim() && !(await Swal.fire({ title: "Replace the description?", icon: "question", showCancelButton: true })).isConfirmed) return;
    setDescBusy(true);
    try {
      const { result } = await runAi("/ai-course/assist", {
        action: "summarize",
        text: source.slice(0, 10000),
        documentTitle: title,
        chapterId,
        chapterTitle: chapterName,
        courseId,
        courseTitle: courseName,
        instructions: "Return only 2-3 plain sentences suitable as a short description. No headings or bullet points.",
      });
      const text = plain(String(result?.html || "").replace(/<li>/g, " "));
      if (text) setDescription(text.slice(0, 600));
    } catch (err) {
      Swal.fire("Error", `AI could not write the description: ${errorMessage(err)}`, "error");
    } finally {
      setDescBusy(false);
    }
  };

  const extras = [
    item?.tasks?.length ? `${item.tasks.length} task(s)` : null,
    contentList.length > (richIndex >= 0 ? 1 : 0) ? `${contentList.length - (richIndex >= 0 ? 1 : 0)} other content block(s)` : null,
    item?.simulations?.length ? `${item.simulations.length} simulation(s)` : null,
    item?.questionSets?.length ? `${item.questionSets.length} question set(s)` : null,
  ].filter(Boolean);

  const saveLabel = saving ? "Saving…" : item?._id ? `Save ${k.label}` : `Create ${k.label}`;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${k.badge}`}>{k.label}</span>
            <span className="text-sm text-slate-500">{chapterName}</span>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onCancel} className="rounded-md bg-slate-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-600">
              Back
            </button>
            <button type="button" onClick={save} disabled={saving} className={`rounded-md px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50 ${k.button}`}>
              {saveLabel}
            </button>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">{k.label} title *</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`Enter ${k.label.toLowerCase()} title`}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
            />
          </label>
          <label className="block">
            <span className="mb-1 flex items-center gap-2 text-sm font-medium text-slate-700">
              Description
              <button
                type="button"
                onClick={summarize}
                disabled={descBusy}
                className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-700 hover:bg-purple-100 disabled:opacity-50"
              >
                {descBusy ? "Writing…" : "✨ AI summary"}
              </button>
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder={`Enter ${k.label.toLowerCase()} description`}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Use the AI tab › <b>Generate {k.label}</b> to write it from the title and the course / chapter context.
          {extras.length > 0 && <> This {k.label.toLowerCase()} also has {extras.join(", ")} - they are kept as they are (manage them from the chapter&apos;s {k.plural} list).</>}
        </p>
      </div>

      <AdvancedCourseEditor
        ref={editorRef}
        value={html}
        onChange={setHtml}
        minHeight={520}
        docKey={`${kind}-${item?._id || `new-${chapterId}`}`}
        aiContext={{ kind, title, chapterId, chapterTitle: chapterName, courseId, courseTitle: courseName }}
        previewTitle={title}
        previewMeta={{ breadcrumb: [courseName, chapterName].filter(Boolean).join(" › "), contentType: k.label }}
        navigator={editorNavigator}
        fullscreen={editorFullscreen}
        onFullscreenChange={onEditorFullscreenChange}
        fullscreenActions={
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={save}
            disabled={saving}
            className={`mr-1 whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50 ${k.button}`}
          >
            {saveLabel}
          </button>
        }
      />
    </div>
  );
}
