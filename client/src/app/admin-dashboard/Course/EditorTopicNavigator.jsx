"use client";
// Chapter / topic switcher shown inside the full-screen editor, so admins can
// move between topics without leaving full screen or going back to the list.
import React, { useEffect, useState } from "react";

export default function EditorTopicNavigator({
  courseName,
  chapters = [],
  currentChapterId,
  currentTopicId,
  loadingTopicId,
  onOpenTopic,
  onNewTopic,
  canAdd = true,
}) {
  // The dropdown only changes which chapter's topics are listed; a topic opens on click
  const [chapterId, setChapterId] = useState(currentChapterId || chapters[0]?._id || "");

  // Follow the open topic's chapter (e.g. after switching or saving)
  useEffect(() => {
    if (currentChapterId) setChapterId(currentChapterId);
  }, [currentChapterId]);

  // Fall back to the first chapter once the tree loads
  useEffect(() => {
    if (!chapterId && chapters[0]?._id) setChapterId(chapters[0]._id);
  }, [chapters, chapterId]);

  const chapter = chapters.find((c) => c._id === chapterId);
  const topics = chapter?.topics || [];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Course content</p>
        <p className="mb-2 truncate text-sm font-bold text-slate-900" title={courseName}>
          {courseName}
        </p>
        <label className="mb-1 block text-[11px] font-semibold text-slate-500" htmlFor="ce-nav-chapter">
          Chapter
        </label>
        <select
          id="ce-nav-chapter"
          value={chapterId}
          onChange={(e) => setChapterId(e.target.value)}
          className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-800 outline-none hover:border-blue-400 focus:border-blue-500"
        >
          {chapters.map((c, i) => (
            <option key={c._id} value={c._id}>
              {i + 1}. {c.title}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Topics ({topics.length})
        </span>
      </div>

      <ul className="flex-1 overflow-y-auto px-2 pb-2">
        {!chapters.length && <li className="px-2 py-3 text-sm text-slate-500">Loading…</li>}
        {chapter && !topics.length && <li className="px-2 py-3 text-sm text-slate-500">No topics in this chapter yet.</li>}
        {topics.map((t, i) => {
          const active = t._id === currentTopicId;
          const loading = t._id === loadingTopicId;
          return (
            <li key={t._id}>
              <button
                type="button"
                onClick={() => onOpenTopic(chapter, t._id)}
                disabled={!!loadingTopicId}
                title={t.title}
                className={`mb-0.5 flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-[13.5px] leading-snug transition disabled:cursor-wait ${
                  active ? "bg-blue-600 font-semibold text-white" : "text-slate-700 hover:bg-blue-50"
                }`}
              >
                <span className={`mt-px w-5 shrink-0 text-right tabular-nums ${active ? "text-blue-100" : "text-slate-400"}`}>{i + 1}.</span>
                <span className="min-w-0 flex-1">{t.title}</span>
                {loading ? (
                  <span className="shrink-0 text-[11px] text-slate-400">Opening…</span>
                ) : (
                  t.publishStatus === "draft" && (
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${active ? "bg-white/20 text-white" : "bg-amber-100 text-amber-700"}`}>
                      Draft
                    </span>
                  )
                )}
              </button>
            </li>
          );
        })}
        {!currentTopicId && currentChapterId === chapterId && (
          <li className="mb-0.5 rounded-md bg-blue-600 px-2 py-2 text-[13.5px] font-semibold text-white">＋ New topic</li>
        )}
      </ul>

      {canAdd && chapter && (
        <div className="border-t border-slate-200 p-2">
          <button
            type="button"
            onClick={() => onNewTopic(chapter)}
            className="w-full rounded-md border border-dashed border-blue-300 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
          >
            + Add topic to this chapter
          </button>
        </div>
      )}
    </div>
  );
}
