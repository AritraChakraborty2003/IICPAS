/**
 * Designed, always-current Syllabus and Brochure PDFs for courses and group
 * packages. Built on request from courseOutlineService (live course-editor
 * data), so any chapter / topic / case study / simulation change in the admin
 * panel shows up in the next download without anyone re-making a PDF.
 */
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { pdfOptions, stampPages, docRef } from "./pdfProtect.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRAND = path.join(__dirname, "..", "assets", "brand");
const FONT = (w) => path.join(BRAND, "fonts", `Poppins-${w}.ttf`);
const LOGO = fs.existsSync(path.join(BRAND, "logo-crisp.png")) ? path.join(BRAND, "logo-crisp.png") : path.join(BRAND, "logo.png");

const SITE = (process.env.SITE_BASE_URL || "https://www.iicpa.in").replace(/\/+$/, "");
const CONTACT = {
  phone: "+91 95933 30999",
  web: "www.iicpa.in",
  email: "iicpaconnect@gmail.com",
  address: "Shop No. 712-A, Seventh Floor, Kasana Tower, Alpha Commercial Belt, Greater Noida, Gautam Buddha Nagar, Uttar Pradesh 201308",
  cin: "CIN U85500UP2025PTC234250",
  legal: "IICPA Private Limited",
};

const C = {
  navy: "#0B2A5B",
  navy2: "#123E7C",
  blue: "#1E5BD8",
  green: "#1E9E55",
  gold: "#D4A72C",
  ink: "#1F2A3D",
  muted: "#5B6B82",
  line: "#DDE5F0",
  soft: "#F3F7FC",
  softGreen: "#EAF7EF",
  softGold: "#FBF4E2",
  white: "#FFFFFF",
};

const A4 = { w: 595.28, h: 841.89 };
const M = 46; // page margin
const CW = A4.w - M * 2; // content width
const FOOTER_H = 40;
const BOTTOM = A4.h - FOOTER_H - 18;

const rupee = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const certType = (title = "") => {
  const t = String(title).toLowerCase();
  if (!/\bcca\b|certified corporate accountant/.test(t)) return "course-completion";
  const l1 = /level[\s-]*(1|i)\b/.test(t);
  const l2 = /level[\s-]*(2|ii)\b/.test(t);
  if (l1 && l2) return "cca-level-1-and-2";
  if (l2) return "cca-level-2";
  return "cca-level-1";
};

/* ------------------------------------------------------------------ */
/* helpers                                                              */
/* ------------------------------------------------------------------ */

function newDoc(title) {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: M, bottom: 10, left: M, right: M },
    bufferPages: true,
    info: { Title: title, Author: CONTACT.legal, Creator: "IICPA portal", Producer: "IICPA portal", Subject: `© ${CONTACT.legal}`, Keywords: "IICPA" },
    ...pdfOptions(),
  });
  doc._iicpaTitle = title;
  doc.registerFont("R", FONT("Regular"));
  doc.registerFont("M", FONT("Medium"));
  doc.registerFont("B", FONT("Bold"));
  doc.registerFont("L", FONT("Light"));
  doc.font("R");
  return doc;
}

const toBuffer = (doc) =>
  new Promise((resolve, reject) => {
    const t = doc._iicpaTitle || "";
    stampPages(doc, { ref: docRef(t, t), kind: /brochure/i.test(t) ? "Brochure" : "Syllabus" });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });

function ensure(doc, needed) {
  if (doc.y + needed > BOTTOM) {
    doc.addPage();
    doc.y = M + 8;
    return true;
  }
  return false;
}

function heading(doc, kicker, title, color = C.blue) {
  ensure(doc, 70);
  const y = doc.y;
  doc.rect(M, y + 4, 4, 30).fill(color);
  doc.fillColor(color).font("M").fontSize(8.5).text(kicker.toUpperCase(), M + 14, y, { characterSpacing: 1.6, lineBreak: false });
  doc.fillColor(C.ink).font("B").fontSize(17).text(title, M + 14, y + 11, { width: CW - 14 });
  doc.y = Math.max(doc.y, y + 38) + 10;
}

function paragraph(doc, text, opts = {}) {
  if (!text) return;
  doc.fillColor(opts.color || C.ink).font(opts.font || "R").fontSize(opts.size || 10);
  const paras = String(text).split(/\n+/).map((p) => p.replace(/\n/g, " ").trim()).filter(Boolean);
  paras.forEach((p) => {
    ensure(doc, 30);
    doc.text(p, M, doc.y, { width: CW, align: "justify", lineGap: 2.5 });
    doc.moveDown(0.6);
  });
}

function roundBox(doc, x, y, w, h, fill, r = 10, stroke) {
  doc.save();
  doc.roundedRect(x, y, w, h, r);
  if (stroke) doc.lineWidth(0.8).fillAndStroke(fill, stroke);
  else doc.fill(fill);
  doc.restore();
}

function tiles(doc, items, opts = {}) {
  const cols = items.length;
  const gap = 10;
  const w = (CW - gap * (cols - 1)) / cols;
  const h = opts.h || 62;
  ensure(doc, h + 10);
  const y = doc.y;
  items.forEach((it, i) => {
    const x = M + i * (w + gap);
    roundBox(doc, x, y, w, h, opts.fill || C.soft, 9);
    doc.rect(x + 12, y + 10, 22, 3).fill(it.color || C.blue);
    doc.fillColor(C.ink).font("B").fontSize(opts.big || 17).text(String(it.value), x + 12, y + 17, { width: w - 20, lineBreak: false, ellipsis: true });
    doc.fillColor(C.muted).font("R").fontSize(8).text(it.label, x + 12, y + h - 20, { width: w - 20, lineBreak: false, ellipsis: true });
  });
  doc.y = y + h + 14;
}

function footer(doc, label) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const y = A4.h - FOOTER_H;
    doc.save();
    doc.rect(0, y, A4.w, FOOTER_H).fill(C.navy);
    doc.rect(0, y, A4.w, 2.5).fill(C.gold);
    doc.fillColor(C.white).font("M").fontSize(7.8)
      .text(`${CONTACT.legal}  ·  ${CONTACT.web}  ·  ${CONTACT.phone}`, M, y + 15, { width: CW * 0.7, lineBreak: false });
    doc.fillColor("#C9D6EA").font("R").fontSize(7.8)
      .text(`${label}  ·  Page ${i + 1} of ${range.count}`, M, y + 15, { width: CW, align: "right", lineBreak: false });
    doc.restore();
  }
}

function drawLogoCard(doc, x, y, w = 128) {
  const h = w * 0.485;
  roundBox(doc, x, y, w + 16, h + 10, C.white, 10);
  try {
    doc.image(LOGO, x + 8, y + 5, { fit: [w, h], align: "center", valign: "center" });
  } catch (_) {
    doc.fillColor(C.navy).font("B").fontSize(20).text("IICPA", x + 12, y + 12);
  }
}

function coverBand(doc, { kicker, title, subtitle, chips = [], height = 250 }) {
  doc.save();
  doc.rect(0, 0, A4.w, height).fill(C.navy);
  doc.rect(0, 0, A4.w, height).clip(); // keep the accents inside the band
  // soft geometric accents
  doc.opacity(0.18).circle(A4.w - 40, 30, 150).fill(C.blue);
  doc.opacity(0.12).circle(A4.w - 150, height + 10, 110).fill(C.green);
  doc.opacity(1);
  doc.rect(0, height - 5, A4.w * 0.62, 5).fill(C.green);
  doc.rect(A4.w * 0.62, height - 5, A4.w * 0.38, 5).fill(C.gold);
  doc.restore();

  drawLogoCard(doc, M, 30);
  doc.fillColor(C.gold).font("M").fontSize(9).text(kicker.toUpperCase(), M, 36, { width: CW, align: "right", characterSpacing: 2 });
  doc.fillColor("#C9D6EA").font("R").fontSize(8)
    .text(`Updated ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}`, M, 50, { width: CW, align: "right" });

  doc.fillColor(C.white).font("B").fontSize(title.length > 55 ? 21 : 25)
    .text(title, M, 112, { width: CW, lineGap: 1 });
  if (subtitle) doc.fillColor("#C9D6EA").font("R").fontSize(10.5).text(subtitle, M, doc.y + 4, { width: CW });

  // chips
  let x = M;
  const cy = Math.min(doc.y + 12, height - 38);
  chips.filter(Boolean).forEach((c) => {
    doc.font("M").fontSize(8.5);
    const w = doc.widthOfString(c) + 22;
    roundBox(doc, x, cy, w, 20, "#1B4A8C", 10);
    doc.fillColor(C.white).text(c, x + 11, cy + 5.5, { lineBreak: false });
    x += w + 8;
  });
  doc.y = height + 22;
}

/** Two-column numbered topic list; returns height used (dry run when draw=false). */
function topicColumns(doc, topics, x, y, w, numberPrefix, draw = true) {
  const colGap = 16;
  const colW = (w - colGap) / 2;
  const half = Math.ceil(topics.length / 2);
  const cols = [topics.slice(0, half), topics.slice(half)];
  let maxH = 0;
  doc.font("R").fontSize(9);
  cols.forEach((list, ci) => {
    let cy = y;
    list.forEach((t, i) => {
      const n = ci === 0 ? i + 1 : half + i + 1;
      const label = `${numberPrefix}.${n}`;
      const h = doc.heightOfString(t, { width: colW - 30, lineGap: 1 }) + 5;
      if (draw) {
        doc.fillColor(C.blue).font("M").fontSize(7.5).text(label, x + ci * (colW + colGap), cy + 1.2, { width: 26, lineBreak: false });
        doc.fillColor(C.ink).font("R").fontSize(9).text(t, x + ci * (colW + colGap) + 28, cy, { width: colW - 30, lineGap: 1 });
      }
      cy += h;
    });
    maxH = Math.max(maxH, cy - y);
  });
  return maxH;
}

// Generic titles ("Case Study 1", "Assignment") are shown as a count; real
// names are listed as they are written in the course editor.
function namesOrCount(items, word) {
  const named = items.filter((c) => !c.generic).map((c) => c.title);
  if (!named.length) return plural(items.length, word).replace("case studys", "case studies");
  const rest = items.length - named.length;
  return `${named.join(", ")}${rest ? ` + ${rest} more` : ""}`;
}
function practiceLine(ch) {
  const parts = [];
  if (ch.caseStudies.length) parts.push(["Case studies", namesOrCount(ch.caseStudies, "case study")]);
  if (ch.assignments.length) parts.push(["Assignments", namesOrCount(ch.assignments, "assignment")]);
  if (ch.simulations.length) parts.push(["Simulations", ch.simulations.map((c) => c.title).join(", ")]);
  return parts;
}

function chapterCard(doc, ch, accent = C.blue) {
  const x = M;
  const w = CW;
  const pad = 14;
  const prac = practiceLine(ch);
  doc.font("B").fontSize(12.5);
  const titleH = doc.heightOfString(ch.title, { width: w - pad * 2 - 60 });
  const topicsH = ch.topics.length ? topicColumns(doc, ch.topics, x + pad, 0, w - pad * 2, ch.number, false) : 14;
  doc.font("R").fontSize(8.3);
  const pracH = prac.reduce((h, [k, v]) => h + doc.heightOfString(`${k}: ${v}`, { width: w - pad * 2 - 10 }) + 3, 0);
  const total = 18 + titleH + 12 + topicsH + (prac.length ? pracH + 16 : 0) + pad;

  // A card taller than a page is allowed to run on; otherwise keep it together.
  if (total < BOTTOM - M) ensure(doc, total + 8);
  const y = doc.y;
  const drawH = Math.min(total, BOTTOM - y);
  roundBox(doc, x, y, w, drawH, C.white, 10, C.line);
  doc.rect(x, y + 12, 4, 26).fill(accent);

  doc.fillColor(accent).font("M").fontSize(7.5).text(`CHAPTER ${String(ch.number).padStart(2, "0")}`, x + pad, y + 12, { characterSpacing: 1.4, lineBreak: false });
  doc.fillColor(C.muted).font("R").fontSize(7.5).text(plural(ch.topics.length, "topic"), x + pad, y + 12, { width: w - pad * 2, align: "right", lineBreak: false });
  doc.fillColor(C.ink).font("B").fontSize(12.5).text(ch.title, x + pad, y + 23, { width: w - pad * 2 - 60 });
  let cy = doc.y + 8;
  doc.moveTo(x + pad, cy - 3).lineTo(x + w - pad, cy - 3).lineWidth(0.6).strokeColor(C.line).stroke();

  if (ch.topics.length) {
    // draw topics, flowing to the next page if the chapter is very long
    const half = Math.ceil(ch.topics.length / 2);
    const colGap = 16;
    const colW = (w - pad * 2 - colGap) / 2;
    const rows = [];
    for (let i = 0; i < half; i += 1) rows.push([i, i + half < ch.topics.length ? i + half : null]);
    rows.forEach(([a, b]) => {
      doc.font("R").fontSize(9);
      const ha = doc.heightOfString(ch.topics[a], { width: colW - 30, lineGap: 1 });
      const hb = b != null ? doc.heightOfString(ch.topics[b], { width: colW - 30, lineGap: 1 }) : 0;
      const rh = Math.max(ha, hb) + 5;
      if (cy + rh > BOTTOM) {
        doc.addPage();
        cy = M + 8;
      }
      [[a, 0], [b, 1]].forEach(([idx, col]) => {
        if (idx == null) return;
        const tx = x + pad + col * (colW + colGap);
        doc.fillColor(accent).font("M").fontSize(7.5).text(`${ch.number}.${idx + 1}`, tx, cy + 1.2, { width: 26, lineBreak: false });
        doc.fillColor(C.ink).font("R").fontSize(9).text(ch.topics[idx], tx + 28, cy, { width: colW - 30, lineGap: 1 });
      });
      cy += rh;
    });
  } else {
    doc.fillColor(C.muted).font("R").fontSize(9).text("Topics will be published soon.", x + pad, cy);
    cy += 14;
  }

  if (prac.length) {
    cy += 6;
    if (cy + pracH + 10 > BOTTOM) {
      doc.addPage();
      cy = M + 8;
    }
    roundBox(doc, x + pad, cy, w - pad * 2, pracH + 8, C.softGreen, 7);
    let py = cy + 5;
    prac.forEach(([k, v]) => {
      doc.fillColor(C.green).font("M").fontSize(8.3).text(`${k}: `, x + pad + 6, py, { continued: true, width: w - pad * 2 - 10 });
      doc.fillColor(C.ink).font("R").text(v);
      py = doc.y + 3;
    });
    cy = py + 6;
  }
  doc.y = Math.max(cy, y + 30) + 12;
}

function examSection(doc, exam, title) {
  heading(doc, "Assessment & certification", "Final Assessment and certificate", C.green);
  const rows = [
    ["Who can take it", "Students who have completed 100% of the course on the IICPA portal."],
    ["Exam format", `${exam.questionsPerAttempt} multiple-choice questions, ${exam.durationMinutes} minutes, online on the IICPA portal`],
    ["Pass mark", `${exam.passPercent}%${exam.negativeMarking ? " (negative marking applies)" : " \u2013 no negative marking"}`],
    ["Levels", `${exam.levels.map((l) => `Level ${l}`).join(", ")} \u2013 each level is a separate exam`],
    ["Attempts", `Up to ${exam.maxAttemptsPerLevel} attempts per level${exam.cooldownMinutesAfterFail ? `, with a ${exam.cooldownMinutesAfterFail}-minute wait after a failed attempt` : ""}`],
    ["Fair exam", "Every student gets a different question set; questions and options are shuffled"],
    ["Certificate", `Issued by ${CONTACT.legal} immediately on passing, with a QR code that anyone can scan to verify it`],
  ];
  const labelW = 120;
  rows.forEach(([k, v], i) => {
    doc.font("R").fontSize(9.2);
    const h = Math.max(doc.heightOfString(v, { width: CW - labelW - 24 }), 11) + 12;
    ensure(doc, h);
    const y = doc.y;
    if (i % 2 === 0) doc.rect(M, y, CW, h).fill(C.soft);
    doc.fillColor(C.muted).font("M").fontSize(8.6).text(k, M + 10, y + 6, { width: labelW });
    doc.fillColor(C.ink).font("R").fontSize(9.2).text(v, M + labelW + 14, y + 6, { width: CW - labelW - 24 });
    doc.y = y + h;
  });
  doc.y += 12;

  const img = path.join(BRAND, `${certType(title)}-certificate-sample.jpg`);
  if (fs.existsSync(img)) {
    const w = 250;
    const h = w * (990 / 1400);
    ensure(doc, h + 20);
    const y = doc.y;
    roundBox(doc, M, y, CW, h + 20, C.softGold, 10);
    doc.image(img, M + 10, y + 10, { width: w, height: h });
    doc.fillColor(C.ink).font("B").fontSize(12).text("Your verified certificate", M + w + 30, y + 22, { width: CW - w - 44 });
    doc.fillColor(C.muted).font("R").fontSize(9)
      .text(
        "Your name, the course name and the level you cleared are printed on it. The QR code opens the IICPA verification page, which shows details straight from IICPA records, so employers can trust it. (Sample shown blurred.)",
        M + w + 30,
        doc.y + 4,
        { width: CW - w - 44, lineGap: 2 },
      );
    doc.y = y + h + 32;
  }
}

async function contactBlock(doc, url, headingText = "Start learning with IICPA") {
  const h = 118;
  ensure(doc, h + 10);
  const y = doc.y;
  roundBox(doc, M, y, CW, h, C.navy, 12);
  doc.rect(M + 18, y + 18, 4, 26).fill(C.gold);
  doc.fillColor(C.white).font("B").fontSize(15).text(headingText, M + 30, y + 18, { width: CW - 160 });
  doc.fillColor("#C9D6EA").font("R").fontSize(8.8)
    .text(`Call / WhatsApp: ${CONTACT.phone}\nWebsite: ${CONTACT.web}\n${CONTACT.address}`, M + 30, y + 44, { width: CW - 170, lineGap: 2 });
  try {
    const png = await QRCode.toBuffer(url, { margin: 1, width: 220, color: { dark: C.navy, light: "#FFFFFF" } });
    roundBox(doc, M + CW - 108, y + 14, 90, 90, C.white, 8);
    doc.image(png, M + CW - 103, y + 19, { width: 80 });
    doc.fillColor("#C9D6EA").font("R").fontSize(6.8).text("Scan to open the course", M + CW - 118, y + 106, { width: 110, align: "center" });
  } catch (_) {
    /* QR optional */
  }
  doc.y = y + h + 12;
}

function glanceTiles(doc, totals, exam) {
  tiles(doc, [
    { value: totals.chapters, label: "Chapters", color: C.blue },
    { value: totals.topics, label: "Topics", color: C.green },
    { value: totals.caseStudies + totals.assignments, label: "Case studies & assignments", color: C.gold },
    { value: totals.simulations, label: "Practice simulations", color: C.navy2 },
  ]);
  if (exam) {
    tiles(
      doc,
      [
        { value: `${exam.questionsPerAttempt} MCQs`, label: "Final Assessment", color: C.green },
        { value: `${exam.durationMinutes} min`, label: "Exam time", color: C.blue },
        { value: `${exam.passPercent}%`, label: "Pass mark", color: C.gold },
        { value: "QR verified", label: "Certificate", color: C.navy2 },
      ],
      { h: 54, big: 13.5 },
    );
  }
}

function learningPath(doc, chapters, accent = C.blue) {
  chapters.forEach((ch) => {
    doc.font("M").fontSize(10);
    const h = Math.max(doc.heightOfString(ch.title, { width: CW - 130 }), 12) + 12;
    ensure(doc, h);
    const y = doc.y;
    doc.circle(M + 11, y + 9, 10).fill(accent);
    doc.fillColor(C.white).font("B").fontSize(8.5).text(String(ch.number), M + 1, y + 4.5, { width: 20, align: "center", lineBreak: false });
    doc.fillColor(C.ink).font("M").fontSize(10).text(ch.title, M + 30, y + 2.5, { width: CW - 130 });
    doc.fillColor(C.muted).font("R").fontSize(8.5).text(plural(ch.topics.length, "topic"), M, y + 3.5, { width: CW, align: "right", lineBreak: false });
    doc.y = y + h;
  });
  doc.y += 8;
}

/* ------------------------------------------------------------------ */
/* Syllabus                                                             */
/* ------------------------------------------------------------------ */

function courseFacts(o) {
  return [o.category, o.level, o.duration ? `${o.duration}` : ""].filter(Boolean);
}

export async function renderCourseSyllabus(o) {
  const doc = newDoc(`${o.title} - Syllabus`);
  coverBand(doc, {
    kicker: "Course syllabus",
    title: o.title,
    subtitle: courseFacts(o).join("  ·  "),
    chips: ["Practical training", o.totals.simulations ? "Hands-on simulations" : "", "QR-verified certificate"],
  });
  glanceTiles(doc, o.totals, o.exam);
  if (o.description) {
    heading(doc, "About the course", "What this course covers");
    paragraph(doc, o.description);
  }
  heading(doc, "Learning path", "Chapters at a glance", C.green);
  learningPath(doc, o.chapters);

  doc.y += 6;
  heading(doc, "Detailed syllabus", "Chapter-wise topics and practical work");
  o.chapters.forEach((ch, i) => chapterCard(doc, ch, i % 2 ? C.green : C.blue));
  if (!o.chapters.length) paragraph(doc, "The detailed syllabus is being prepared and will appear here as soon as it is published.", { color: C.muted });
  if (o.courseSimulations && o.courseSimulations.length) {
    heading(doc, "Simulator", "Course simulations", C.gold);
    o.courseSimulations.forEach((s, i) => paragraph(doc, `${i + 1}. ${s.title}${s.description ? ` - ${s.description}` : ""}`, { size: 9.5 }));
  }
  examSection(doc, o.exam, o.title);
  await contactBlock(doc, `${SITE}/course/${o.slug || o._id}`);
  footer(doc, "Syllabus");
  return toBuffer(doc);
}

export async function renderGroupSyllabus(g) {
  const doc = newDoc(`${g.title} - Syllabus`);
  coverBand(doc, {
    kicker: "Programme syllabus",
    title: g.title,
    subtitle: [g.level, plural(g.courses.length, "course"), g.duration].filter(Boolean).join("  ·  "),
    chips: ["Combined programme", "Course-wise certificates", "QR-verified certificate"],
  });
  tiles(doc, [
    { value: g.courses.length, label: "Courses included", color: C.blue },
    { value: g.totals.chapters, label: "Chapters", color: C.green },
    { value: g.totals.topics, label: "Topics", color: C.gold },
    { value: g.totals.caseStudies + g.totals.assignments + g.totals.simulations, label: "Practical tasks & simulations", color: C.navy2 },
  ]);
  if (g.description) {
    heading(doc, "About the programme", "What you will master");
    paragraph(doc, g.description);
  }
  heading(doc, "Courses included", "Programme structure", C.green);
  g.courses.forEach((c, i) => {
    doc.font("M").fontSize(10);
    const h = Math.max(doc.heightOfString(c.title, { width: CW - 200 }), 12) + 14;
    ensure(doc, h);
    const y = doc.y;
    if (i % 2 === 0) doc.rect(M, y, CW, h).fill(C.soft);
    doc.fillColor(C.blue).font("B").fontSize(10).text(String(i + 1).padStart(2, "0"), M + 10, y + 7, { lineBreak: false });
    doc.fillColor(C.ink).font("M").fontSize(10).text(c.title, M + 38, y + 7, { width: CW - 200 });
    doc.fillColor(C.muted).font("R").fontSize(8.5)
      .text(`${c.level || ""}${c.level ? "  ·  " : ""}${plural(c.totals.chapters, "chapter")}, ${plural(c.totals.topics, "topic")}`, M, y + 8, { width: CW - 10, align: "right", lineBreak: false });
    doc.y = y + h;
  });

  g.courses.forEach((c, ci) => {
    doc.addPage();
    // course section band
    doc.save();
    doc.rect(0, 0, A4.w, 96).fill(ci % 2 ? C.navy2 : C.navy);
    doc.rect(0, 93, A4.w, 3).fill(ci % 2 ? C.gold : C.green);
    doc.restore();
    doc.fillColor(C.gold).font("M").fontSize(8.5).text(`COURSE ${ci + 1} OF ${g.courses.length}`, M, 26, { characterSpacing: 1.6 });
    doc.fillColor(C.white).font("B").fontSize(c.title.length > 50 ? 15 : 18).text(c.title, M, 40, { width: CW });
    doc.y = 112;
    doc.fillColor(C.muted).font("R").fontSize(9)
      .text([c.category, c.level, plural(c.totals.chapters, "chapter"), plural(c.totals.topics, "topic"), c.totals.simulations ? plural(c.totals.simulations, "simulation") : ""].filter(Boolean).join("  ·  "), M, doc.y, { width: CW });
    doc.y += 10;
    if (!c.chapters.length) paragraph(doc, "Syllabus will be published soon.", { color: C.muted });
    c.chapters.forEach((ch, i) => chapterCard(doc, ch, i % 2 ? C.green : C.blue));
  });

  doc.addPage();
  doc.y = M + 4;
  const exam = (g.courses.find((c) => c.exam) || {}).exam;
  if (exam) examSection(doc, exam, g.title);
  await contactBlock(doc, `${SITE}/group-package/${g.slug || g._id}`);
  footer(doc, "Syllabus");
  return toBuffer(doc);
}

/* ------------------------------------------------------------------ */
/* Brochure                                                             */
/* ------------------------------------------------------------------ */

async function fetchImage(url) {
  if (!url) return null;
  let full = String(url);
  if (full.startsWith("/")) full = `${process.env.API_PUBLIC_URL || "https://api.iicpa.in"}${full}`;
  if (!/^https?:\/\//i.test(full)) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(full, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const isPng = buf.slice(0, 4).toString("hex") === "89504e47";
    const isJpg = buf.slice(0, 2).toString("hex") === "ffd8";
    return isPng || isJpg ? buf : null; // pdfkit reads only JPEG / PNG
  } catch (_) {
    return null;
  }
}

const WHY = [
  ["Learn by doing", "Case studies and assignments in every chapter, built on real business situations."],
  ["Practice simulations", "Practise on training simulations of the real portals and software before doing it at work."],
  ["Live + recorded", "Live classes with your trainer, or learn at your own pace on the Digital Hub."],
  ["Expert trainers", "Taught by practising Chartered Accountants and experienced trainers, with hands-on, practical sessions."],
  ["Verified certificate", "Pass the Final Assessment and get a QR-verified certificate from IICPA Private Limited."],
  ["Career support", "Interview preparation and placement assistance after you complete the course."],
];

function whyGrid(doc) {
  const cols = 3;
  const gap = 10;
  const w = (CW - gap * (cols - 1)) / cols;
  const h = 92;
  for (let r = 0; r < WHY.length / cols; r += 1) {
    ensure(doc, h + gap);
    const y = doc.y;
    for (let c = 0; c < cols; c += 1) {
      const it = WHY[r * cols + c];
      if (!it) continue;
      const x = M + c * (w + gap);
      const accent = [C.blue, C.green, C.gold][(r * cols + c) % 3];
      roundBox(doc, x, y, w, h, C.soft, 10);
      doc.circle(x + 22, y + 22, 11).fill(accent);
      doc.fillColor(C.white).font("B").fontSize(9).text(String(r * cols + c + 1), x + 11, y + 17, { width: 22, align: "center", lineBreak: false });
      doc.fillColor(C.ink).font("B").fontSize(10).text(it[0], x + 40, y + 15, { width: w - 48 });
      doc.fillColor(C.muted).font("R").fontSize(8.2).text(it[1], x + 12, y + 40, { width: w - 22, lineGap: 1.5 });
    }
    doc.y = y + h + gap;
  }
  doc.y += 4;
}

function plans(doc, pricing, basePrice) {
  const p = pricing || {};
  const list = [
    ["Digital Hub", "Recorded Session", p.recordedSession],
    ["Digital Hub", "Live Session", p.liveSession],
    ["Digital Hub+", "Recorded Session+ Center", p.recordedSessionCenter],
    ["Digital Hub+", "Live Session+ Center", p.liveSessionCenter],
  ].filter(([, , v]) => v && (Number(v.finalPrice) > 0 || Number(v.price) > 0));
  if (!list.length && basePrice) list.push(["Course fee", "Complete course", { finalPrice: basePrice }]);
  if (!list.length) return;
  ensure(doc, 70 + 110);
  heading(doc, "Plans & fees", "Choose how you want to learn", C.gold);
  const gap = 10;
  const w = (CW - gap * (list.length - 1)) / list.length;
  const h = 96;
  ensure(doc, h + 10);
  const y = doc.y;
  list.forEach(([name, sub, v], i) => {
    const x = M + i * (w + gap);
    const accent = [C.green, C.blue, C.green, C.blue][i];
    roundBox(doc, x, y, w, h, C.white, 10, C.line);
    doc.rect(x, y, w, 5).fill(accent);
    doc.fillColor(accent).font("B").fontSize(8.6).text(name.toUpperCase(), x + 10, y + 14, { width: w - 20, align: "center" });
    doc.fillColor(C.muted).font("R").fontSize(7.8).text(sub, x + 10, doc.y + 1, { width: w - 20, align: "center" });
    const fin = Number(v.finalPrice) || Number(v.price);
    doc.fillColor(C.ink).font("B").fontSize(17).text(rupee(fin), x + 6, y + 52, { width: w - 12, align: "center", lineBreak: false });
    if (Number(v.price) > fin) {
      doc.fillColor(C.muted).font("R").fontSize(8.5);
      const s = rupee(v.price);
      const sw = doc.widthOfString(s);
      const sx = x + (w - sw) / 2;
      doc.text(s, sx, y + 76, { lineBreak: false });
      doc.moveTo(sx, y + 81).lineTo(sx + sw, y + 81).lineWidth(0.7).strokeColor(C.muted).stroke();
    }
  });
  doc.y = y + h + 8;
  doc.fillColor(C.muted).font("R").fontSize(7.6).text("Fees as shown on www.iicpa.in on the date of download; offers may change.", M, doc.y, { width: CW });
  doc.y += 14;
}

async function brochureCover(doc, o, kicker, chips) {
  const H = 430;
  const img = await fetchImage(o.image);
  doc.save();
  doc.rect(0, 0, A4.w, H).fill(C.navy);
  if (img) {
    try {
      doc.save();
      doc.rect(A4.w * 0.42, 0, A4.w * 0.58, H).clip();
      doc.image(img, A4.w * 0.42, 0, { cover: [A4.w * 0.58, H], align: "center", valign: "center" });
      doc.restore();
      // fade the photo into the navy side
      const grad = doc.linearGradient(A4.w * 0.42, 0, A4.w * 0.75, 0);
      grad.stop(0, C.navy, 1).stop(1, C.navy, 0);
      doc.rect(A4.w * 0.42, 0, A4.w * 0.33, H).fill(grad);
    } catch (_) {
      /* bad image: plain cover */
    }
  } else {
    doc.rect(0, 0, A4.w, H).clip();
    doc.opacity(0.2).circle(A4.w - 60, 90, 190).fill(C.blue);
    doc.opacity(0.14).circle(A4.w - 200, H - 10, 120).fill(C.green);
    doc.opacity(1);
  }
  doc.rect(0, H - 6, A4.w * 0.62, 6).fill(C.green);
  doc.rect(A4.w * 0.62, H - 6, A4.w * 0.38, 6).fill(C.gold);
  doc.restore();

  drawLogoCard(doc, M, 34);
  doc.fillColor(C.gold).font("M").fontSize(9.5).text(kicker.toUpperCase(), M, 150, { characterSpacing: 2.2 });
  const tw = img ? CW * 0.62 : CW * 0.8;
  doc.fillColor(C.white).font("B").fontSize(o.title.length > 32 ? 24 : 30).text(o.title, M, 166, { width: tw, lineGap: 1 });
  const lead = (o.description || "").split(/(?<=\.)\s/)[0] || "";
  if (lead) doc.fillColor("#D7E2F2").font("R").fontSize(10.5).text(lead.slice(0, 230), M, doc.y + 8, { width: tw, lineGap: 2 });
  let x = M;
  const cy = Math.min(doc.y + 16, H - 44);
  chips.filter(Boolean).forEach((c) => {
    doc.font("M").fontSize(8.5);
    const w = doc.widthOfString(c) + 22;
    roundBox(doc, x, cy, w, 21, "#1B4A8C", 10);
    doc.fillColor(C.white).text(c, x + 11, cy + 6, { lineBreak: false });
    x += w + 8;
  });
  doc.y = H + 24;
}

export async function renderCourseBrochure(o) {
  const doc = newDoc(`${o.title} - Brochure`);
  await brochureCover(doc, o, "IICPA course brochure", [o.level, o.duration, o.category]);
  heading(doc, "At a glance", "Programme highlights");
  glanceTiles(doc, o.totals, o.exam);
  if (o.description) {
    heading(doc, "About the course", "Why this course");
    paragraph(doc, o.description);
  }

  doc.addPage();
  doc.y = M + 4;
  heading(doc, "Why IICPA", "Built for real jobs", C.green);
  whyGrid(doc);
  heading(doc, "Curriculum", "What you will learn");
  learningPath(doc, o.chapters);
  plans(doc, o.pricing, o.price);
  examSection(doc, o.exam, o.title);
  await contactBlock(doc, `${SITE}/course/${o.slug || o._id}`, "Book your seat today");
  footer(doc, "Brochure");
  return toBuffer(doc);
}

export async function renderGroupBrochure(g) {
  const doc = newDoc(`${g.title} - Brochure`);
  await brochureCover(doc, g, "IICPA programme brochure", [g.level, plural(g.courses.length, "course"), g.duration]);
  heading(doc, "At a glance", "Programme highlights");
  tiles(doc, [
    { value: g.courses.length, label: "Courses included", color: C.blue },
    { value: g.totals.chapters, label: "Chapters", color: C.green },
    { value: g.totals.topics, label: "Topics", color: C.gold },
    { value: g.totals.caseStudies + g.totals.assignments + g.totals.simulations, label: "Practical tasks & simulations", color: C.navy2 },
  ]);
  if (g.description) {
    heading(doc, "About the programme", "One programme, complete skills");
    paragraph(doc, g.description);
  }

  doc.addPage();
  doc.y = M + 4;
  heading(doc, "Why IICPA", "Built for real jobs", C.green);
  whyGrid(doc);
  heading(doc, "Courses included", "Your learning journey");
  g.courses.forEach((c, i) => {
    doc.font("B").fontSize(11);
    const th = doc.heightOfString(c.title, { width: CW - 60 });
    const chText = c.chapters.map((ch) => ch.title).join("  •  ");
    doc.font("R").fontSize(8.4);
    const chH = chText ? doc.heightOfString(chText, { width: CW - 60, lineGap: 1.5 }) : 0;
    const h = th + chH + 34;
    ensure(doc, h + 8);
    const y = doc.y;
    roundBox(doc, M, y, CW, h, C.soft, 10);
    doc.circle(M + 22, y + 22, 12).fill(i % 2 ? C.green : C.blue);
    doc.fillColor(C.white).font("B").fontSize(9).text(String(i + 1), M + 10, y + 17, { width: 24, align: "center", lineBreak: false });
    doc.fillColor(C.ink).font("B").fontSize(11).text(c.title, M + 44, y + 12, { width: CW - 60 });
    doc.fillColor(C.muted).font("M").fontSize(8)
      .text([c.level, plural(c.totals.chapters, "chapter"), plural(c.totals.topics, "topic"), c.totals.simulations ? plural(c.totals.simulations, "simulation") : ""].filter(Boolean).join("  ·  "), M + 44, doc.y + 1, { width: CW - 60 });
    if (chText) doc.fillColor(C.ink).font("R").fontSize(8.4).text(chText, M + 44, doc.y + 4, { width: CW - 60, lineGap: 1.5 });
    doc.y = y + h + 8;
  });
  plans(doc, g.pricing, g.price);
  const exam = (g.courses.find((c) => c.exam) || {}).exam;
  if (exam) examSection(doc, exam, g.title);
  await contactBlock(doc, `${SITE}/group-package/${g.slug || g._id}`, "Book your seat today");
  footer(doc, "Brochure");
  return toBuffer(doc);
}
