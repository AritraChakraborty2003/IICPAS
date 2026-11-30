"use client";
// Chapter / topic switcher shown inside the full-screen editor, so admins can
// move between topics, assignments and case studies without leaving full
// screen or going back to the list.
import React, { useEffect, useState } from "react";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { ITEM_KINDS } from "./ChapterItemEditor";

const API_BASE = getApiBase();

export default function EditorTopicNavigator({
  courseName,
  chapters = [],
  currentChapterId,
  currentTopicId,
  loadingTopicId,
  onOpenTopic,
  onNewTopic,
  // Assignments / case studies of the chapter ({ kind, id } of the open one)
  currentItem,
  onOpenItem,
  onNewItem,
  itemsRefreshKey = 0,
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

  // "topics" | "assignment" | "case-study"
  const [section, setSection] = useState(currentItem?.kind || "topics");
  useEffect(() => {
    if (currentItem?.kind) setSection(currentItem.kind);
  }, [currentItem?.kind]);

  const itemsEnabled = !!onOpenItem;
  const [items, setItems] = useState({ chapterId: "", assignment: [], "case-study": [], loading: false });
  useEffect(() => {
    if (!chapterId || !itemsEnabled) return undefined;
    let alive = true;
    setItems((s) => ({ ...s, loading: true }));
    const get = (kind) =>
      axios
        .get(`${API_BASE}/${ITEM_KINDS[kind].endpoint}/chapter/${chapterId}`)
        .then((r) => r.data?.data || [])
        .catch(() => []);
    Promise.all([get("assignment"), get("case-study")]).then(([a, c]) => {
      if (alive) setItems({ chapterId, assignment: a, "case-study": c, loading: false });
    });
    return () => {
      alive = false;
    };
  }, [chapterId, itemsRefreshKey, itemsEnabled]);

  const sections = [
    ["topics", "Topics", topics.length],
    ...(onOpenItem
      ? Object.entries(ITEM_KINDS).map(([kind, k]) => [kind, k.plural, items.chapterId === chapterId ? items[kind].length : null])
      : []),
  ];
  const list = section === "topics" ? [] : items.chapterId === chapterId ? items[section] : [];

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

      {sections.length > 1 ? (
        <div className="mx-2 mt-3 flex flex-col gap-0.5 rounded-lg bg-slate-100 p-0.5" role="tablist" aria-orientation="vertical">
          {sections.map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              onClick={() => setSection(id)}
              className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[13px] font-semibold transition ${
                section === id ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:bg-white/60 hover:text-blue-700"
              }`}
            >
              <span>{label}</span>
              {count !== null && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${section === id ? "bg-blue-50 text-blue-700" : "bg-slate-200 text-slate-500"}`}>
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex items-center justify-between px-3 pb-1 pt-3">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Topics ({topics.length})
          </span>
        </div>
      )}

      {section !== "topics" ? (
        <ul className="mt-2 flex-1 overflow-y-auto px-2 pb-2">
          {items.loading && <li className="px-2 py-3 text-sm text-slate-500">Loading…</li>}
          {!items.loading && chapter && !list.length && (
            <li className="px-2 py-3 text-sm text-slate-500">No {ITEM_KINDS[section].plural.toLowerCase()} in this chapter yet.</li>
          )}
          {!items.loading &&
            list.map((it, i) => {
              const active = currentItem?.kind === section && currentItem?.id === it._id;
              const loading = it._id === loadingTopicId;
              return (
                <li key={it._id}>
                  <button
                    type="button"
                    onClick={() => onOpenItem(section, chapter, it._id)}
                    disabled={!!loadingTopicId}
                    title={it.title}
                    className={`mb-0.5 flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-[13.5px] leading-snug transition disabled:cursor-wait ${
                      active ? "bg-blue-600 font-semibold text-white" : "text-slate-700 hover:bg-blue-50"
                    }`}
                  >
                    <span className={`mt-px w-5 shrink-0 text-right tabular-nums ${active ? "text-blue-100" : "text-slate-400"}`}>{i + 1}.</span>
                    <span className="min-w-0 flex-1">{it.title}</span>
                    {loading && <span className="shrink-0 text-[11px] text-slate-400">Opening…</span>}
                  </button>
                </li>
              );
            })}
          {currentItem?.kind === section && !currentItem?.id && currentChapterId === chapterId && (
            <li className="mb-0.5 rounded-md bg-blue-600 px-2 py-2 text-[13.5px] font-semibold text-white">＋ New {ITEM_KINDS[section].label.toLowerCase()}</li>
          )}
        </ul>
      ) : (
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
        {!currentTopicId && !currentItem && currentChapterId === chapterId && (
          <li className="mb-0.5 rounded-md bg-blue-600 px-2 py-2 text-[13.5px] font-semibold text-white">＋ New topic</li>
        )}
      </ul>
      )}

      {canAdd && chapter && (
        <div className="border-t border-slate-200 p-2">
          <button
            type="button"
            onClick={() => (section === "topics" ? onNewTopic(chapter) : onNewItem?.(section, chapter))}
            className="w-full rounded-md border border-dashed border-blue-300 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
          >
            {section === "topics" ? "+ Add topic to this chapter" : `+ Add ${ITEM_KINDS[section].label.toLowerCase()} to this chapter`}
          </button>
        </div>
      )}
    </div>
  );
}
