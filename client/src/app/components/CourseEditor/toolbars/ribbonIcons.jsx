"use client";
// One consistent (Material, blue) icon set for the ribbon, replacing the emoji
// icons that the block definitions in ../blocks.js carry for in-document use.
import React from "react";
import {
  MdRadioButtonChecked,
  MdAssignment,
  MdRule,
  MdCheckBox,
  MdEditNote,
  MdCompareArrows,
  MdFormatListNumbered,
  MdBuild,
  MdExtension,
  MdFlip,
  MdStyle,
  MdViewAgenda,
  MdTab,
  MdVisibility,
  MdStairs,
  MdTaskAlt,
  MdReportProblem,
  MdCalculate,
  MdBarChart,
  MdFolderOpen,
  MdDoubleArrow,
  MdTimeline,
  MdAltRoute,
  MdLoop,
  MdThumbsUpDown,
  MdJoinInner,
  MdGridView,
  MdAccountTree,
  MdHub,
  MdChangeHistory,
  MdWidgets,
} from "react-icons/md";

/** Interactive blocks (IA_BLOCKS keys) */
export const BLOCK_ICONS = {
  mcq: <MdRadioButtonChecked />,
  quiz: <MdAssignment />,
  truefalse: <MdRule />,
  multiselect: <MdCheckBox />,
  fill: <MdEditNote />,
  match: <MdCompareArrows />,
  order: <MdFormatListNumbered />,
  exercise: <MdBuild />,
  activity: <MdExtension />,
  flip: <MdFlip />,
  flashcards: <MdStyle />,
  accordion: <MdViewAgenda />,
  tabs: <MdTab />,
  reveal: <MdVisibility />,
  steps: <MdStairs />,
  worked: <MdTaskAlt />,
  mistakes: <MdReportProblem />,
  calculator: <MdCalculate />,
  chart: <MdBarChart />,
  resources: <MdFolderOpen />,
};

/** Infographics (INFOGRAPHICS keys) */
export const INFOGRAPHIC_ICONS = {
  step: <MdFormatListNumbered />,
  process: <MdDoubleArrow />,
  timeline: <MdTimeline />,
  roadmap: <MdAltRoute />,
  cycle: <MdLoop />,
  comparison: <MdCompareArrows />,
  proscons: <MdThumbsUpDown />,
  venn: <MdJoinInner />,
  matrix: <MdGridView />,
  hierarchy: <MdAccountTree />,
  mind: <MdHub />,
  pyramid: <MdChangeHistory />,
};

export const blockIcon = (key) => BLOCK_ICONS[key] || <MdWidgets />;
export const infographicIcon = (key) => INFOGRAPHIC_ICONS[key] || <MdWidgets />;
