"use client";
import React from "react";
import { MdPlaylistAddCheck, MdAutoStories } from "react-icons/md";
import { RibbonGroup, BigBtn, RibbonHint } from "../RibbonUI";
import { IA_BLOCKS } from "../blocks";
import { blockIcon } from "./ribbonIcons";

const GROUPS = [
  ["Questions", ["mcq", "@gen-mcqs", "quiz", "truefalse", "multiselect"]],
  ["Practice", ["fill", "match", "order", "exercise", "activity"]],
  ["Explore", ["flip", "flashcards", "accordion", "tabs", "reveal", "steps", "worked", "mistakes"]],
  ["Tools", ["calculator", "chart", "resources", "@gen-flashcards"]],
];

export default function InteractiveToolbar({ api }) {
  return (
    <>
      {GROUPS.map(([label, keys]) => (
        <RibbonGroup key={label} label={label}>
          {keys.map((k) => {
            if (k === "@gen-mcqs") {
              return <BigBtn key={k} icon={<MdPlaylistAddCheck />} label="MCQ Bank" title="Generate a saved question bank for this topic; each student gets a random set" onClick={api.ai.mcqBank} />;
            }
            if (k === "@gen-flashcards") {
              return <BigBtn key={k} icon={<MdAutoStories />} label="Generate Flashcards" title="Write flashcards from the selected text or this document" onClick={() => api.ai.run("flashcards")} />;
            }
            const b = IA_BLOCKS[k];
            return <BigBtn key={k} icon={blockIcon(k)} label={b.label} onClick={() => api.openBlock(k)} />;
          })}
        </RibbonGroup>
      ))}
      <RibbonHint text="Double-click any interactive block in the document to edit it. Students answer them in the Student Portal." />
    </>
  );
}
