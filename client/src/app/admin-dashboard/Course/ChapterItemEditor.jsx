"use client";
// Assignment / case study inside the topic workspace. It shows the same
// builder screens as the chapter's Assignments / Case Studies entry (basic
// information, Generate with AI, Tasks / Content / Simulations / Question Sets)
// in the writing area, next to the full-screen chapter navigator, so admins
// can create or generate them without leaving the editor.
import React, { useCallback, useMemo, useState } from "react";
import { MdFullscreen, MdFullscreenExit, MdMenu, MdMenuOpen } from "react-icons/md";
import { RibbonSlotContext } from "../../components/CourseEditor/ribbonSlot";
import { EDITOR_TABS } from "../../components/CourseEditor/AdvancedCourseEditor";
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

  // Top-of-screen ribbon: the content editor being worked on renders its
  // Home / Insert / Design / Interactive / AI / Review ribbon into slotEl
  const [slotEl, setSlotEl] = useState(null);
  const [owner, setOwner] = useState(null);
  const register = useCallback((id) => setOwner((o) => o || id), []);
  const release = useCallback((id) => setOwner((o) => (o === id ? null : o)), []);
  const claim = useCallback((id) => setOwner(id), []);
  const exitFullscreen = useCallback(() => onEditorFullscreenChange?.(false), [onEditorFullscreenChange]);
  const toggleNav = useCallback(() => setNavOpen((o) => !o), []);
  const slot = useMemo(
    () => ({ el: slotEl, owner, register, release, claim, onExitFullscreen: exitFullscreen, navOpen, onToggleNav: editorNavigator ? toggleNav : null }),
    [slotEl, owner, register, release, claim, exitFullscreen, navOpen, toggleNav, editorNavigator]
  );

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
    <RibbonSlotContext.Provider value={slot}>
      <div className="ce-editor fixed inset-0 z-[1040] flex flex-col bg-white">
        {/* Ribbon of the content editor being worked on */}
        <div ref={setSlotEl} className="shrink-0" />
        {!owner && (
          <div className="shrink-0 border-b border-slate-200 bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-2">
              {editorNavigator && (
                <button
                  type="button"
                  title={navOpen ? "Hide topics panel" : "Show topics panel"}
                  onClick={toggleNav}
                  className={`shrink-0 rounded p-1.5 text-xl hover:bg-slate-200 ${navOpen ? "text-blue-600" : "text-slate-600"}`}
                >
                  {navOpen ? <MdMenuOpen /> : <MdMenu />}
                </button>
              )}
              <div className="flex flex-1 overflow-x-auto" role="tablist">
                {EDITOR_TABS.map(([id, label]) => (
                  <span key={id} className="cursor-not-allowed whitespace-nowrap px-4 py-2.5 text-[14.5px] font-semibold text-slate-400">
                    {label}
                  </span>
                ))}
              </div>
              <button type="button" title="Exit full screen" onClick={exitFullscreen} className="shrink-0 rounded p-1.5 text-lg text-slate-600 hover:bg-slate-200">
                <MdFullscreenExit />
              </button>
            </div>
            <p className="px-4 py-2 text-[12.5px] text-slate-500">
              {[courseName, chapterName].filter(Boolean).join(" › ")} ›{" "}
              <span className="font-semibold text-slate-800">{item?.title || `New ${k.label.toLowerCase()}`}</span>
              <span className="ml-2">· Open the <b>Content</b> tab below and click into a content block to use the formatting and AI tools.</span>
            </p>
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          {editorNavigator && navOpen && (
            <aside className="flex w-[280px] shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white">{editorNavigator}</aside>
          )}
          <main className="min-w-0 flex-1 overflow-y-auto bg-slate-50 p-3 sm:p-6">
            <div className="mx-auto max-w-[1200px]">{builder}</div>
          </main>
        </div>
      </div>
    </RibbonSlotContext.Provider>
  );
}
