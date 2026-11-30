"use client";
// Lets a full-screen page (e.g. an assignment / case study in the topic
// workspace) show the ribbon of the content editor being worked on at the top
// of the screen, the way the topic editor shows it. The page provides:
//   { el, owner, register(id), release(id), claim(id), onExitFullscreen, navOpen, onToggleNav }
// Editors inside it render their ribbon into `el` while they are the `owner`
// (the first one mounted, then whichever one was clicked last).
import { createContext } from "react";

export const RibbonSlotContext = createContext(null);
