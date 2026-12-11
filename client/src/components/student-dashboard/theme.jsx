/**
 * Student dashboard colours – option 6 "lighter navy + gold" (approved 11 Dec 2026).
 * One place for every colour so the whole student portal stays consistent.
 */
export const T = {
  sbFrom: "#34548c", // sidebar gradient (lighter navy)
  sbTo: "#41629b",
  menuText: "#f1f5fb",
  btnFrom: "#e6c25a", // Digital Hub button (gold)
  btnTo: "#d4a72c",
  btnText: "#1f2f4d",
  actFrom: "#ffffff", // active menu item
  actTo: "#f1f5f9",
  actText: "#284471",
  pageBg: "#f6f7fb",
  pillBg: "#fbf4e2",
  pillBorder: "#ecd9a0",
  pillText: "#7a5d0f",
  accent: "#d4a72c",
  accentText: "#284471",
  softBg: "#f0f4fa",
  hero: "#34548c",
  heroBtnBg: "#e0b84a",
  heroBtnText: "#1e293b",
  bar: "#d4a72c", // gold progress bars
  track: "#eef0f4",
  border: "#e5e7eb",
};

export const clampPct = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
};

export const statusLine = (p) =>
  p >= 100
    ? "Course completed. Take the Final Assessment."
    : p > 0
    ? "Keep going – continue where you left off."
    : "You are enrolled. Start the first chapter to begin.";

/** Short code for a course, e.g. "Accounting and Tally Certification Course" -> "AT". */
export const courseCode = (title = "") =>
  String(title)
    .replace(/[^A-Za-z ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(and|of|the|for|with|course|certification|in|&)$/i.test(w))
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 3) || "IC";

export const BLUE = "#34548c";
export const GREEN = "#059669";

export function GoldBar({ value, height = 7, color }) {
  const p = clampPct(value);
  return (
    <div style={{ flex: 1, height, borderRadius: height, background: T.track, overflow: "hidden" }}>
      <div style={{ width: `${p}%`, height, borderRadius: height, background: color || T.bar, transition: "width .4s" }} />
    </div>
  );
}
