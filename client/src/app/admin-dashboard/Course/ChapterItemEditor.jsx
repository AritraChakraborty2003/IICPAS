"use client";
// Assignment / case study inside the topic workspace. It shows the same
// builder screens as the chapter's Assignments / Case Studies entry (basic
// information, Generate with AI, Tasks / Content / Simulations / Question Sets)
// in the writing area, next to the full-screen chapter navigator, so admins
// can create or generate them without leaving the editor.
import React, { useState } from "react";
import { MdFullscreen, MdFullscreenExit, MdMenu, MdMenuOpen } from "react-icons/md";
import AssignmentBuilder from "../../components/AssignmentBuilder";
import CaseStudyBuilder from "../../components/CaseStudyBuilder";

export const ITEM_KINDS = {
  assignment: { label: "Assignment", plural: "Assignments", endpoint: "assignments" },
  "case-study": { label: "Case Study", plural: "Case Studies", endpoint: "case-studies" },
};

export default function ChapterItemEditor({
  kind,
  item, // saved document, or null for a new one
  chapterId,
  chapterName,
  courseName,
  onSaved,
  onBack,
  onDirtyChange,
  editorNavigator,
  editorFullscreen,
  onEditorFullscreenChange,
}) {
  const k = ITEM_KINDS[kind];
  const Builder = kind === "case-study" ? CaseStudyBuilder : AssignmentBuilder;
  const [navOpen, setNavOpen] = useState(true);

  // The builders do not report unsaved changes; any typing marks the page dirty
  // so switching away asks first.
  const markDirty = () => onDirtyChange?.(true);

  const builder = (
    <div onInputCapture={markDirty} onChangeCapture={markDirty}>
      <Builder
        chapterId={chapterId}
        chapterName={chapterName}
        editingItem={item}
        onBack={onBack}
        onSaved={(saved) => {
          onDirtyChange?.(false);
          onSaved?.({ kind, id: saved?._id || item?._id });
        }}
      />
    </div>
  );

  const iconBtn = "rounded p-1.5 text-xl text-slate-600 hover:bg-slate-200";

  if (!editorFullscreen) {
    return (
      <div className="space-y-3">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onEditorFullscreenChange?.(true)}
            className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <MdFullscreen className="text-lg" /> Full screen
          </button>
        </div>
        {builder}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[1040] flex flex-col bg-white">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50/70 px-2 py-1.5">
        {editorNavigator && (
          <button
            type="button"
            title={navOpen ? "Hide chapter panel" : "Show chapter panel"}
            onClick={() => setNavOpen((o) => !o)}
            className={`${iconBtn} ${navOpen ? "text-blue-600" : ""}`}
          >
            {navOpen ? <MdMenuOpen /> : <MdMenu />}
          </button>
        )}
        <p className="min-w-0 flex-1 truncate text-sm text-slate-600">
          {[courseName, chapterName].filter(Boolean).join(" › ")} ›{" "}
          <span className="font-semibold text-slate-900">{item?.title || `New ${k.label.toLowerCase()}`}</span>
        </p>
        <button type="button" title="Exit full screen" onClick={() => onEditorFullscreenChange?.(false)} className={iconBtn}>
          <MdFullscreenExit />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        {editorNavigator && navOpen && (
          <aside className="flex w-[280px] shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white">{editorNavigator}</aside>
        )}
        <main className="min-w-0 flex-1 overflow-y-auto bg-slate-50 p-3 sm:p-6">
          <div className="mx-auto max-w-[1200px]">{builder}</div>
        </main>
      </div>
    </div>
  );
}
