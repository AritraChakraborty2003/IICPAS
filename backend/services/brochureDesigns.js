/**
 * Landscape (4:3) course brochures in three designs, all opening with the
 * IICPA cover page. Content is built from the live course outline
 * (courseOutlineService), so headings / topics / prices follow the admin panel.
 *
 *   design 1  "Navy Classic"   – navy waves like the IICPA cover, chevron info rows
 *   design 2  "Emerald Fresh"  – white pages, green accents, timeline syllabus
 *   design 3  "Gold Split"     – navy side panel on every page, gold highlights
 */
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { pdfOptions, stampPages, docRef } from "./pdfProtect.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRAND = path.join(__dirname, "..", "assets", "brand");
const asset = (f) => path.join(BRAND, f);
const has = (f) => fs.existsSync(asset(f));

const W = 768;
const H = 576;
const SITE = (process.env.SITE_BASE_URL || "https://www.iicpa.in").replace(/\/+$/, "");
const CONTACT = {
  phone: "+91 95933 30999",
  web: "www.iicpa.in",
  address: "Shop No. 712-A, Seventh Floor, Kasana Tower, Alpha Commercial Belt, Greater Noida, Gautam Buddha Nagar, Uttar Pradesh 201308",
  cin: "CIN - U85500UP2025PTC234250",
  legal: "IICPA Private Limited",
};

export const DESIGNS = {
  1: {
    name: "Navy Classic",
    primary: "#3D5A80",
    dark: "#22314A",
    accent: "#2B3FD6",
    accent2: "#D7262F",
    soft: "#EEF3F9",
    ink: "#1C2433",
    muted: "#5C6B80",
  },
  2: {
    name: "Emerald Fresh",
    primary: "#0E9F6E",
    dark: "#064E3B",
    accent: "#10B981",
    accent2: "#F59E0B",
    soft: "#ECFDF5",
    ink: "#13241D",
    muted: "#5B6B65",
  },
  3: {
    name: "Gold Split",
    primary: "#0B2A5B",
    dark: "#071C3D",
    accent: "#C9A227",
    accent2: "#C9A227",
    soft: "#F7F3E6",
    ink: "#1F2A3D",
    muted: "#5B6B82",
  },
};

const rupee = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const certFile = (title = "") => {
  const t = String(title).toLowerCase();
  if (!/\bcca\b|certified corporate accountant/.test(t)) return "course-completion-certificate-sample.jpg";
  const l1 = /level[\s-]*(1|i)\b/.test(t);
  const l2 = /level[\s-]*(2|ii)\b/.test(t);
  if (l1 && l2) return "cca-level-1-and-2-certificate-sample.jpg";
  return l2 ? "cca-level-2-certificate-sample.jpg" : "cca-level-1-certificate-sample.jpg";
};

/** MRP, offer price and discount shown on the price page. */
function priceInfo(o) {
  const p = o.pricing || {};
  const plans = [
    ["Digital Hub", "Recorded Session", p.recordedSession],
    ["Digital Hub", "Live Session", p.liveSession],
    ["Digital Hub+", "Recorded Session+ Center", p.recordedSessionCenter],
    ["Digital Hub+", "Live Session+ Center", p.liveSessionCenter],
  ]
    .filter(([, , v]) => v && (Number(v.finalPrice) > 0 || Number(v.price) > 0))
    .map(([name, sub, v]) => ({ name, sub, mrp: Number(v.price) || 0, price: Number(v.finalPrice) || Number(v.price) || 0 }));
  const offer = plans.length ? Math.min(...plans.map((x) => x.price)) : Number(o.price) || 0;
  const mrp = Math.max(Number(o.price) || 0, ...plans.map((x) => x.mrp), offer);
  const discount = mrp > offer && offer > 0 ? Math.round((1 - offer / mrp) * 100) : 0;
  return { plans, offer, mrp, discount };
}

/* ------------------------------------------------------------------ */
/* shared drawing helpers                                               */
/* ------------------------------------------------------------------ */

function newDoc(title) {
  const doc = new PDFDocument({ size: [W, H], margin: 0, bufferPages: true, info: { Title: title, Author: CONTACT.legal, Subject: `© ${CONTACT.legal}`, Keywords: "IICPA" }, ...pdfOptions() });
  doc._iicpaTitle = title;
  doc.registerFont("R", path.join(BRAND, "fonts", "Poppins-Regular.ttf"));
  doc.registerFont("M", path.join(BRAND, "fonts", "Poppins-Medium.ttf"));
  doc.registerFont("B", path.join(BRAND, "fonts", "Poppins-Bold.ttf"));
  doc.registerFont("L", path.join(BRAND, "fonts", "Poppins-Light.ttf"));
  return doc;
}
const toBuffer = (doc) =>
  new Promise((resolve, reject) => {
    const t = doc._iicpaTitle || "";
    stampPages(doc, { ref: docRef(t, t), kind: "Brochure" });
    const parts = [];
    doc.on("data", (c) => parts.push(c));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
    doc.end();
  });

const rr = (doc, x, y, w, h, r, fill, stroke) => {
  doc.save().roundedRect(x, y, w, h, r);
  if (stroke) doc.lineWidth(0.8).fillAndStroke(fill, stroke);
  else doc.fill(fill);
  doc.restore();
};

function coverPage(doc) {
  if (has("brochure-cover.jpg")) doc.image(asset("brochure-cover.jpg"), 0, 0, { width: W, height: H });
}

function watermark(doc, opacity = 0.05) {
  const f = has("logo-crisp.png") ? "logo-crisp.png" : has("logo-hd.png") ? "logo-hd.png" : "logo.png";
  doc.save().opacity(opacity).image(asset(f), W / 2 - 190, H / 2 - 70, { width: 380 }).restore();
}

function logo(doc, x, y, w = 110) {
  const f = has("logo-crisp.png") ? "logo-crisp.png" : has("logo-hd.png") ? "logo-hd.png" : "logo.png";
  doc.image(asset(f), x, y, { width: w });
}

/** Text that shrinks until it fits a box. */
function fitText(doc, text, x, y, w, maxH, { font = "B", size = 26, min = 12, color, align = "left", lineGap = 0 } = {}) {
  let s = size;
  doc.font(font);
  while (s > min) {
    doc.fontSize(s);
    if (doc.heightOfString(text, { width: w, lineGap }) <= maxH) break;
    s -= 1;
  }
  doc.fillColor(color).fontSize(s).text(text, x, y, { width: w, align, lineGap });
  return doc.y;
}

function paragraphFit(doc, text, x, y, w, maxH, color, size = 11) {
  // Full description exactly as on the portal (paragraphs kept). The font steps
  // down to fit the space; text is only shortened if it still cannot fit at 8.5 pt.
  const paras = String(text || "")
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!paras.length) return y;
  let t = paras.join("\n");
  const opts = { width: w, align: "justify", lineGap: 2, paragraphGap: 5 };
  let s = size;
  doc.font("R");
  while (s > 8.5 && doc.fontSize(s).heightOfString(t, opts) > maxH) s -= 0.5;
  doc.fontSize(s);
  while (t.length > 80 && doc.heightOfString(t, opts) > maxH) {
    t = `${t.slice(0, Math.floor(t.length * 0.95)).replace(/\s+\S*$/, "")}…`;
  }
  doc.fillColor(color).text(t, x, y, opts);
  return doc.y;
}

/** Pages are numbered after the cover; returns nothing. */
function footers(doc, T, style) {
  const range = doc.bufferedPageRange();
  for (let i = 1; i < range.count - 1; i += 1) {
    doc.switchToPage(i);
    const txt = `${CONTACT.web}   ·   ${CONTACT.phone}`;
    if (style === 3) {
      doc.fillColor("#C9D6EA").font("R").fontSize(7.5).text(txt, 22, H - 24, { width: 200, lineBreak: false });
      doc.fillColor(T.muted).font("M").fontSize(8).text(`${i + 1}`, W - 50, H - 24, { width: 28, align: "right", lineBreak: false });
    } else {
      doc.save().rect(0, H - 22, W, 22).fill(style === 1 ? T.dark : "#FFFFFF").restore();
      if (style === 2) doc.save().rect(0, H - 22, W, 1).fill("#D1FAE5").restore();
      doc.fillColor(style === 1 ? "#DCE6F2" : T.muted).font("R").fontSize(7.5).text(`${CONTACT.legal}   ·   ${txt}`, 28, H - 15, { width: W - 120, lineBreak: false });
      doc.fillColor(style === 1 ? "#FFFFFF" : T.primary).font("M").fontSize(8).text(`${i + 1}`, W - 60, H - 15, { width: 32, align: "right", lineBreak: false });
    }
  }
}

/* Decorations per design ------------------------------------------- */

function waves(doc, T) {
  // navy waves in the corners, echoing the cover page
  doc.save();
  doc.path(`M ${W - 230} 0 C ${W - 170} 40 ${W - 120} 10 ${W - 60} 70 C ${W - 30} 100 ${W - 20} 140 ${W} 160 L ${W} 0 Z`).fill(T.primary);
  doc.path(`M ${W - 150} 0 C ${W - 110} 20 ${W - 70} 5 ${W - 30} 40 C ${W - 15} 55 ${W - 8} 75 ${W} 85 L ${W} 0 Z`).fill(T.dark);
  doc.path(`M 0 ${H - 70} C 30 ${H - 60} 60 ${H - 40} 110 ${H - 32} C 150 ${H - 26} 175 ${H - 22} 200 ${H} L 0 ${H} Z`).fill(T.primary);
  doc.path(`M 0 ${H - 42} C 25 ${H - 36} 50 ${H - 28} 80 ${H - 22} L 0 ${H} Z`).fill(T.dark);
  doc.opacity(0.35);
  for (let r = 0; r < 4; r += 1) for (let c = 0; c < 5; c += 1) doc.circle(22 + c * 9, 20 + r * 9, 1.6).fill(T.primary);
  doc.restore();
}

function emeraldDeco(doc, T) {
  doc.save();
  doc.rect(0, 0, 10, H).fill(T.primary);
  doc.opacity(0.08).circle(W - 40, 40, 120).fill(T.accent);
  doc.opacity(0.06).circle(W - 140, H - 30, 80).fill(T.accent2);
  doc.restore();
}

/** Page heading per design; returns y where content starts. */
function pageTitle(doc, T, style, kicker, title) {
  if (style === 1) {
    waves(doc, T);
    watermark(doc);
    doc.fillColor(T.accent).font("M").fontSize(9).text(kicker.toUpperCase(), 48, 34, { characterSpacing: 2 });
    fitText(doc, title, 48, 48, W - 320, 64, { size: 24, color: T.dark });
    doc.save().rect(48, doc.y + 6, 60, 3).fill(T.accent2).restore();
    return doc.y + 22;
  }
  if (style === 2) {
    emeraldDeco(doc, T);
    watermark(doc, 0.04);
    logo(doc, W - 150, 26, 110);
    doc.fillColor(T.primary).font("M").fontSize(9).text(kicker.toUpperCase(), 44, 34, { characterSpacing: 2 });
    fitText(doc, title, 44, 48, W - 230, 64, { size: 24, color: T.ink });
    return doc.y + 16;
  }
  // style 3: navy side panel
  doc.save().rect(0, 0, 236, H).fill(T.primary).restore();
  doc.save().rect(236, 0, 4, H).fill(T.accent).restore();
  doc.save().opacity(0.08).circle(40, H - 40, 140).fill("#FFFFFF").restore();
  rr(doc, 22, 26, 150, 62, 8, "#FFFFFF");
  logo(doc, 30, 31, 132);
  doc.fillColor(T.accent).font("M").fontSize(9).text(kicker.toUpperCase(), 24, 130, { width: 196, characterSpacing: 2 });
  fitText(doc, title, 24, 146, 196, 230, { size: 26, color: "#FFFFFF", lineGap: 2 });
  doc.save().rect(24, doc.y + 10, 48, 3).fill(T.accent).restore();
  return 40;
}

/** Content box for each design. */
const box = (style) => (style === 3 ? { x: 268, w: W - 268 - 34 } : style === 2 ? { x: 44, w: W - 88 } : { x: 48, w: W - 96 });

/* ------------------------------------------------------------------ */
/* Page builders                                                        */
/* ------------------------------------------------------------------ */

function aboutPage(doc, T, style, o, isGroup) {
  doc.addPage();
  const y0 = pageTitle(doc, T, style, isGroup ? "About the programme" : "About the course", o.title);
  const { x, w } = box(style);
  let y = (o.description ? paragraphFit(doc, o.description, x, y0, w, style === 3 ? 230 : 210, T.ink, 11) : y0) + 14;

  // course information rows (chevrons, like the IICPA brochure)
  const info = [
    ["Duration", o.duration || "-"],
    ["Level", o.level || "-"],
    [isGroup ? "Courses included" : "Chapters", isGroup ? String(o.courses.length) : String(o.totals.chapters)],
    ["Price", rupee(priceInfo(o).mrp || o.price)],
  ];
  doc.fillColor(T.ink).font("B").fontSize(15).text(isGroup ? "Programme Information:" : "Course Information:", x, y);
  y = doc.y + 6;
  info.forEach(([k, v], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = x + col * (w / 2);
    const cy = y + row * 30;
    doc.fillColor(T.muted).font("R").fontSize(11.5).text(k, cx, cy, { width: 110, lineBreak: false });
    // chevrons
    for (let c = 0; c < 3; c += 1) {
      const ax = cx + 112 + c * 6;
      doc.save().moveTo(ax, cy + 4).lineTo(ax + 6, cy + 9.5).lineTo(ax, cy + 15).lineWidth(2.2).strokeColor(T.accent).stroke().restore();
    }
    doc.fillColor(T.ink).font("M").fontSize(11.5).text(v, cx + 140, cy, { width: w / 2 - 150, lineBreak: false, ellipsis: true });
  });
  y += 70;

  // stat tiles
  const t = o.totals;
  const stats = [
    [t.topics, "Topics"],
    [t.caseStudies + t.assignments, "Case studies & assignments"],
    [t.simulations, "Practice simulations"],
    [isGroup ? `${t.courses}` : `${(o.exam || {}).questionsPerAttempt || 30} MCQs`, isGroup ? "Courses included" : "Final Assessment"],
  ];
  const gap = 10;
  const tw = (w - gap * 3) / 4;
  stats.forEach(([v, l], i) => {
    const tx = x + i * (tw + gap);
    if (style === 1) rr(doc, tx, y, tw, 64, 10, T.soft);
    else if (style === 2) rr(doc, tx, y, tw, 64, 10, "#FFFFFF", "#A7F3D0");
    else rr(doc, tx, y, tw, 64, 4, T.soft);
    doc.save().rect(tx + 12, y + 10, 20, 3).fill(i % 2 ? T.accent2 : T.accent).restore();
    doc.fillColor(T.dark).font("B").fontSize(18).text(String(v), tx + 12, y + 16, { width: tw - 20, lineBreak: false });
    doc.fillColor(T.muted).font("R").fontSize(8).text(l, tx + 12, y + 44, { width: tw - 20, lineBreak: false, ellipsis: true });
  });
  // photo strip in the space left at the bottom
  const py = y + 80;
  const ph = H - 40 - py;
  if (ph > 70 && has("students-exam.jpg")) {
    doc.save().roundedRect(x, py, w, ph, style === 3 ? 4 : 12).clip();
    doc.image(asset("students-exam.jpg"), x, py, { cover: [w, ph], align: "center", valign: "center" });
    const g = doc.linearGradient(x, py, x + w * 0.65, py);
    g.stop(0, T.dark, 0.88).stop(1, T.dark, 0);
    doc.rect(x, py, w * 0.65, ph).fill(g);
    doc.restore();
    doc.fillColor("#FFFFFF").font("B").fontSize(16).text("Practical. Job-ready. Certified.", x + 20, py + ph / 2 - 20, { width: w * 0.5 });
    doc.fillColor("#E2E8F0").font("R").fontSize(9.5).text("Learn on real cases and simulations, then prove it in the Final Assessment.", x + 20, doc.y + 2, { width: w * 0.45 });
  }
}

function pricePage(doc, T, style, o) {
  const pi = priceInfo(o);
  if (!pi.offer && !pi.mrp) return;
  doc.addPage();
  const y0 = pageTitle(doc, T, style, "Fees & offers", "Course Price");
  const { x, w } = box(style);
  // left: students photo; right: big price
  const photoW = style === 3 ? 150 : 210;
  if (has("student-single.png")) {
    const img = asset("student-single.png");
    const ph = style === 3 ? 300 : 360;
    doc.image(img, x + (style === 3 ? w - photoW : 0), y0 + 4, { height: ph });
  }
  const px = style === 3 ? x : x + photoW + 10;
  const pw = w - photoW - 10;
  let y = y0 + 6;
  if (pi.discount > 0) {
    doc.fillColor(T.accent).font("B").fontSize(38);
    const s = `${rupee(pi.mrp)}`;
    doc.text(s, px, y, { width: pw, align: "center" });
    const sw = doc.widthOfString(s);
    const sx = px + (pw - sw) / 2;
    doc.save().moveTo(sx - 4, y + 30).lineTo(sx + sw + 4, y + 26).lineWidth(4).strokeColor(T.dark).stroke().restore();
    y = doc.y;
    doc.fillColor(T.accent2).font("B").fontSize(30).text(`${pi.discount}% Discount`, px, y, { width: pw, align: "center" });
    y = doc.y + 6;
    doc.save().rect(px + pw * 0.15, y, pw * 0.7, 2).fill(T.accent).restore();
    y += 10;
  }
  doc.fillColor(T.accent).font("B").fontSize(20).text("Now only", px, y + 8, { width: pw, align: "center" });
  doc.fillColor(T.dark).font("B").fontSize(46).text(rupee(pi.offer), px, doc.y - 2, { width: pw, align: "center" });
  y = doc.y + 10;

  // plan cards
  if (pi.plans.length) {
    const n = pi.plans.length;
    const gap = 8;
    const cw = (pw - gap * (n - 1)) / n;
    pi.plans.forEach((p, i) => {
      const cx = px + i * (cw + gap);
      rr(doc, cx, y, cw, 74, 8, "#FFFFFF", style === 2 ? "#A7F3D0" : "#D5DEEA");
      doc.save().rect(cx, y, cw, 4).fill(i % 2 ? T.accent2 : T.accent).restore();
      doc.fillColor(T.primary).font("B").fontSize(7.2).text(p.name.toUpperCase(), cx + 4, y + 10, { width: cw - 8, align: "center" });
      doc.fillColor(T.muted).font("R").fontSize(6.8).text(p.sub, cx + 4, doc.y, { width: cw - 8, align: "center" });
      doc.fillColor(T.ink).font("B").fontSize(14).text(rupee(p.price), cx + 2, y + 44, { width: cw - 4, align: "center", lineBreak: false });
    });
    y += 82;
  }
  doc.fillColor(T.muted).font("R").fontSize(7.5).text("Offer prices as shown on www.iicpa.in on the date of download; offers may change.", px, y, { width: pw, align: "center" });
}

const WHY = [
  ["Learn by doing", "Case studies and assignments in every chapter, built on real business situations."],
  ["Practice simulations", "Practise on training simulations of the real portals and software before doing it at work."],
  ["Live + recorded", "Live classes with your trainer, or learn at your own pace on the Digital Hub."],
  ["Expert trainers", "Taught by practising Chartered Accountants and experienced trainers, with hands-on, practical sessions."],
  ["Verified certificate", "Pass the Final Assessment and get a QR-verified certificate from IICPA Private Limited."],
  ["Career support", "Interview preparation and placement assistance after you complete the course."],
];

function whyPage(doc, T, style, o) {
  doc.addPage();
  const y0 = pageTitle(doc, T, style, "Why IICPA", "Built for real jobs");
  const { x, w } = box(style);
  const cols = style === 3 ? 2 : 3;
  const gap = 12;
  const cw = (w - gap * (cols - 1)) / cols;
  const ch = style === 3 ? 96 : 112;
  WHY.forEach(([t, d], i) => {
    const cx = x + (i % cols) * (cw + gap);
    const cy = y0 + Math.floor(i / cols) * (ch + gap);
    if (style === 2) rr(doc, cx, cy, cw, ch, 12, "#FFFFFF", "#A7F3D0");
    else rr(doc, cx, cy, cw, ch, style === 3 ? 4 : 12, T.soft);
    const col = i % 2 ? T.accent2 : T.accent;
    doc.circle(cx + 24, cy + 24, 13).fill(col);
    doc.fillColor("#FFFFFF").font("B").fontSize(11).text(String(i + 1), cx + 11, cy + 17.5, { width: 26, align: "center", lineBreak: false });
    doc.fillColor(T.dark).font("B").fontSize(12).text(t, cx + 46, cy + 16, { width: cw - 54 });
    doc.fillColor(T.muted).font("R").fontSize(9.2).text(d, cx + 14, cy + 46, { width: cw - 26, lineGap: 1.5 });
  });
  // group photo strip
  const yb = y0 + Math.ceil(WHY.length / cols) * (ch + gap);
  if (has("students-group.png") && H - 30 - yb > 90) {
    const hh = Math.min(140, H - 30 - yb);
    doc.image(asset("students-group.png"), x + w - hh * 1.37, yb, { height: hh });
    doc.fillColor(T.dark).font("B").fontSize(15).text("Join thousands of learners", x, yb + hh / 2 - 22, { width: w - hh * 1.4 - 10 });
    doc.fillColor(T.muted).font("R").fontSize(10).text("building practical, job-ready skills with IICPA.", x, doc.y + 2, { width: w - hh * 1.4 - 10 });
  }
}

/** Syllabus pages: flows chapters (or courses > chapters) through columns. */
function syllabusPages(doc, T, style, o, isGroup) {
  const { x, w } = box(style);
  const cols = 2;
  const gap = style === 3 ? 18 : 24;
  const cw = (w - gap * (cols - 1)) / cols;
  const bottom = H - 34;
  let col = 0;
  let y = 0;
  let top = 0;
  const startPage = (contd) => {
    doc.addPage();
    top = pageTitle(doc, T, style, "Syllabus", contd ? "Syllabus (continued)" : isGroup ? "Programme Syllabus" : "Detailed Syllabus");
    col = 0;
    y = top;
  };
  const nextCol = () => {
    col += 1;
    if (col >= cols) startPage(true);
    else y = top;
  };
  const cx = () => x + col * (cw + gap);
  const need = (h) => {
    if (y + h > bottom) nextCol();
  };

  const courseHead = (c, i) => {
    const label = `${i + 1}. ${c.title}`;
    doc.font("B").fontSize(10.5);
    const bh = doc.heightOfString(label, { width: cw - 20 }) + 16;
    need(bh + 16);
    rr(doc, cx(), y, cw, bh, style === 3 ? 3 : 6, T.primary);
    doc.fillColor("#FFFFFF").font("B").fontSize(10.5).text(label, cx() + 10, y + 8, { width: cw - 20 });
    y += bh + 8;
  };
  const chapterHead = (ch) => {
    doc.font("B").fontSize(11.5);
    const h = doc.heightOfString(`${ch.number}. ${ch.title}`, { width: cw - 30 }) + 6;
    need(h + 18);
    if (style === 2) {
      doc.circle(cx() + 8, y + 7, 7).fill(T.accent);
      doc.fillColor("#FFFFFF").font("B").fontSize(7.5).text(String(ch.number), cx() + 1, y + 3.3, { width: 14, align: "center", lineBreak: false });
      doc.fillColor(T.ink).font("B").fontSize(11.5).text(ch.title, cx() + 22, y, { width: cw - 30 });
    } else {
      doc.fillColor(style === 3 ? T.primary : T.ink).font("B").fontSize(11.5).text(`${ch.number}. ${ch.title}`, cx(), y, { width: cw - 10 });
    }
    y = doc.y + 3;
  };
  const topicLine = (t, last) => {
    doc.font("R").fontSize(9.6);
    const h = doc.heightOfString(t, { width: cw - 30 }) + 2.5;
    need(h);
    const bx = cx() + (style === 2 ? 22 : 12);
    if (style === 2) doc.save().moveTo(cx() + 8, y - 2).lineTo(cx() + 8, y + h).lineWidth(1).strokeColor("#A7F3D0").stroke().restore();
    doc.circle(bx, y + 6.2, 1.9).fill(style === 3 ? T.accent : T.ink);
    doc.fillColor(T.ink).font("R").fontSize(9.6).text(t, bx + 8, y, { width: cw - (bx - cx()) - 10 });
    y = doc.y + 1.5;
    if (last) y += 7;
  };

  startPage(false);
  const courses = isGroup ? o.courses : [o];
  courses.forEach((c, ci) => {
    if (isGroup) courseHead(c, ci);
    if (!c.chapters.length) {
      topicLine("Syllabus will be published soon.", true);
      return;
    }
    c.chapters.forEach((ch) => {
      chapterHead(ch);
      if (!ch.topics.length) topicLine("Topics will be published soon.", true);
      ch.topics.forEach((t, i) => topicLine(t, i === ch.topics.length - 1));
    });
    if (isGroup) y += 6;
  });
}

function certificatePage(doc, T, style, o, isGroup) {
  doc.addPage();
  const y0 = pageTitle(doc, T, style, "Assessment & certification", "Get certified by IICPA");
  const { x, w } = box(style);
  const exam = (isGroup ? (o.courses[0] || {}).exam : o.exam) || { questionsPerAttempt: 30, durationMinutes: 30, passPercent: 60, levels: [1, 2, 3], maxAttemptsPerLevel: 3 };
  const imgW = style === 3 ? w * 0.52 : w * 0.48;
  const imgH = imgW * (990 / 1400);
  if (has(certFile(o.title))) {
    rr(doc, x - 6, y0 - 6, imgW + 12, imgH + 12, 8, style === 2 ? "#FEF3C7" : T.soft);
    doc.image(asset(certFile(o.title)), x, y0, { width: imgW, height: imgH });
  }
  const tx = x + imgW + 22;
  const tw = w - imgW - 22;
  const rows = [
    ["Eligibility", "Complete 100% of the course"],
    ["Exam", `${exam.questionsPerAttempt} MCQs · ${exam.durationMinutes} minutes, online`],
    ["Pass mark", `${exam.passPercent}%`],
    ["Levels", `${(exam.levels || [1, 2, 3]).length} levels · ${exam.maxAttemptsPerLevel} attempts each`],
    ["Certificate", "Issued instantly with a QR code anyone can verify"],
  ];
  let y = y0;
  rows.forEach(([k, v]) => {
    doc.fillColor(T.accent).font("M").fontSize(8.5).text(k.toUpperCase(), tx, y, { width: tw, characterSpacing: 1 });
    doc.fillColor(T.ink).font("M").fontSize(10.5).text(v, tx, doc.y + 1, { width: tw });
    y = doc.y + 8;
  });
  const yb = Math.max(y, y0 + imgH) + 18;
  doc.fillColor(T.muted).font("R").fontSize(9.5).text(
    isGroup
      ? "Every course in this programme has its own Final Assessment and certificate. The programme certificate's verification page lists each course with the result."
      : "Every student gets a different question set; questions and options are shuffled. Sample certificate shown blurred.",
    x,
    yb,
    { width: w },
  );
}

async function thanksPage(doc, T, style, url) {
  doc.addPage();
  if (style === 1) {
    doc.save().rect(0, 0, W, H).fill("#FFFFFF").restore();
    waves(doc, T);
  } else if (style === 2) {
    doc.save().rect(0, 0, W, H).fill(T.dark).restore();
    doc.save().opacity(0.15).circle(W - 60, 60, 200).fill(T.accent).restore();
  } else {
    doc.save().rect(0, 0, W, H).fill(T.primary).restore();
    doc.save().rect(0, H - 8, W, 8).fill(T.accent).restore();
  }
  const light = style !== 1;
  rr(doc, 60, 70, 190, 80, 10, "#FFFFFF");
  logo(doc, 72, 78, 166);
  doc.fillColor(light ? "#FFFFFF" : T.dark).font("B").fontSize(40).text("THANK YOU", 60, 190);
  doc.fillColor(light ? (style === 3 ? T.accent : "#A7F3D0") : T.accent).font("M").fontSize(16).text("FOR YOUR ATTENTION", 62, doc.y - 4, { characterSpacing: 2 });
  let y = doc.y + 26;
  const line = (k, v) => {
    doc.fillColor(light ? "#C9D6EA" : T.muted).font("M").fontSize(9).text(k.toUpperCase(), 62, y, { characterSpacing: 1.2 });
    doc.fillColor(light ? "#FFFFFF" : T.ink).font("M").fontSize(13).text(v, 62, doc.y + 1, { width: 420 });
    y = doc.y + 10;
  };
  line("Call / WhatsApp", CONTACT.phone);
  line("Website", CONTACT.web);
  line("Address", CONTACT.address);
  try {
    const png = await QRCode.toBuffer(url, { margin: 1, width: 300 });
    rr(doc, W - 230, 200, 160, 180, 12, "#FFFFFF");
    doc.image(png, W - 215, 212, { width: 130 });
    doc.fillColor(T.dark).font("M").fontSize(9).text("Scan to open the course", W - 230, 350, { width: 160, align: "center" });
  } catch (_) {
    /* QR optional */
  }
  doc.fillColor(light ? "#8FA3C0" : T.muted).font("R").fontSize(8).text(`${CONTACT.legal}  ·  ${CONTACT.cin}`, 240, H - 40);
}

/* ------------------------------------------------------------------ */

export async function renderBrochureDesign(o, design = 1) {
  const style = DESIGNS[design] ? Number(design) : 1;
  const T = DESIGNS[style];
  const isGroup = Boolean(o.isPackage);
  const doc = newDoc(`${o.title} - Brochure`);
  coverPage(doc);
  aboutPage(doc, T, style, o, isGroup);
  pricePage(doc, T, style, o);
  syllabusPages(doc, T, style, o, isGroup);
  whyPage(doc, T, style, o);
  certificatePage(doc, T, style, o, isGroup);
  await thanksPage(doc, T, style, isGroup ? `${SITE}/group-package/${o.slug || o._id}` : `${SITE}/course/${o.slug || o._id}`);
  footers(doc, T, style);
  return toBuffer(doc);
}
