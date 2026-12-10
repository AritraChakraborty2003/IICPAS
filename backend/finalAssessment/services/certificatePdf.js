/**
 * Certificate PDF generator (pdf-lib).
 * ------------------------------------
 * Overlays the permitted dynamic fields onto IICPA's EXISTING certificate
 * artwork. For the approved templates, only the student name, general course
 * name, and replacement QR are enabled. (certNo + initials repeated)
 *   - PDF metadata (title/subject/keywords contain certNo + verify URL)
 *
 * Positions come from config.certificate.layout as FRACTIONS of the page,
 * measured from the TOP-LEFT corner. Calibrate with scripts/calibrateCertificate.js.
 */
'use strict';
const fs = require('fs/promises');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const QRCode = require('qrcode');

/* ----------------------------- helpers ------------------------------ */

function hexToRgb(hex) {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Read bytes from a local path or http(s) URL. */
async function readBytes(src) {
  if (!src) throw new Error('Empty asset path');
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Cannot download ${src}: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  return new Uint8Array(await fs.readFile(src));
}

function sniffType(bytes) {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  throw new Error('Certificate template must be a PDF, PNG or JPG file');
}

/** Make text printable with the chosen font (standard fonts only cover WinAnsi). */
function safeText(font, text) {
  const s = String(text == null ? '' : text);
  try {
    font.encodeText(s);
    return s;
  } catch (e) {
    const stripped = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return Array.from(stripped)
      .map((ch) => {
        try {
          font.encodeText(ch);
          return ch;
        } catch (e2) {
          return '?';
        }
      })
      .join('');
  }
}

/** Initials from a name: "Ravi Kumar Sharma" -> "RKS" (max 3 letters). */
function initialsOf(name) {
  return String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase())
    .slice(0, 3)
    .join('');
}

function formatDate(d, timeZone = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone }).format(new Date(d));
}

/* ---------------------------- template ------------------------------ */

const templateCache = new Map();

/**
 * Create a new PDFDocument whose first page is the template.
 * @returns {Promise<{pdf:PDFDocument, page:PDFPage}>}
 */
async function newDocFromTemplate(templatePath, imagePageSize) {
  let bytes = templateCache.get(templatePath);
  if (!bytes) {
    bytes = await readBytes(templatePath);
    templateCache.set(templatePath, bytes);
  }
  const type = sniffType(bytes);
  const pdf = await PDFDocument.create();
  if (type === 'pdf') {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
    const [first] = await pdf.copyPages(src, [0]);
    pdf.addPage(first);
    return { pdf, page: first };
  }
  const img = type === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const { width, height } = imagePageSize || { width: img.width, height: img.height };
  const page = pdf.addPage([width, height]);
  page.drawImage(img, { x: 0, y: 0, width, height });
  return { pdf, page };
}

/** Standard fonts + optional custom TTF fonts (for names with non-Latin letters). */
async function loadFonts(pdf, { nameFontPath, bodyFontPath }) {
  const fonts = {
    nameBold: await pdf.embedFont(StandardFonts.TimesRomanBold),
    body: await pdf.embedFont(StandardFonts.Helvetica),
    bodyBold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  if (nameFontPath || bodyFontPath) {
    // eslint-disable-next-line global-require
    const fontkit = require('@pdf-lib/fontkit');
    pdf.registerFontkit(fontkit);
    if (nameFontPath) fonts.nameBold = await pdf.embedFont(await readBytes(nameFontPath), { subset: true });
    if (bodyFontPath) {
      fonts.body = await pdf.embedFont(await readBytes(bodyFontPath), { subset: true });
      fonts.bodyBold = fonts.body;
    }
  }
  return fonts;
}

/* ---------------------------- drawing ------------------------------- */

/** Draw text at a layout spec; shrinks to maxWidth if needed. */
function drawField(page, fonts, spec, text) {
  if (!spec || text == null || text === '') return;
  const { width: W, height: H } = page.getSize();
  const font = fonts[spec.font] || fonts.body;
  const str = safeText(font, `${spec.label || ''}${text}`);
  let size = spec.size || 12;
  const maxW = spec.maxWidth ? spec.maxWidth * W : Infinity;
  while (font.widthOfTextAtSize(str, size) > maxW && size > 6) size -= 0.5;
  const tw = font.widthOfTextAtSize(str, size);
  let x = spec.x * W;
  if (spec.align === 'center') x -= tw / 2;
  else if (spec.align === 'right') x -= tw;
  page.drawText(str, { x, y: H - spec.y * H, size, font, color: hexToRgb(spec.color) });
}

/** Diagonal repeated low-opacity watermark across the whole page. */
function drawWatermark(page, font, spec, certNo) {
  if (!spec) return;
  const { width: W, height: H } = page.getSize();
  const text = safeText(font, spec.text.replace('{CERT_NO}', certNo));
  const stepX = (spec.gapX || 0.32) * W;
  const stepY = (spec.gapY || 0.12) * H;
  let row = 0;
  for (let y = -H * 0.5; y < H * 1.5; y += stepY) {
    const offset = (row % 2) * (stepX / 2);
    for (let x = -W * 0.5 + offset; x < W * 1.2; x += stepX) {
      page.drawText(text, {
        x,
        y,
        size: spec.size || 14,
        font,
        color: hexToRgb(spec.color),
        opacity: spec.opacity == null ? 0.06 : spec.opacity,
        rotate: degrees(spec.angleDeg || 30),
      });
    }
    row += 1;
  }
}

/** Guilloche-style interlaced sine waves (thin lines, hard to retouch cleanly). */
function drawGuilloche(page, spec) {
  if (!spec) return;
  const { width: W, height: H } = page.getSize();
  const yTop = spec.y * H; // SVG coordinates grow downwards from the origin we pass
  const amp = (spec.amplitude || 0.006) * H;
  const waves = spec.waves || 60;
  const steps = 900;
  const x0 = 0.05 * W;
  const span = 0.9 * W;
  for (let k = 0; k < 3; k += 1) {
    const phase = (k * Math.PI) / 3;
    let d = '';
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = x0 + t * span;
      const y = yTop + amp * Math.sin(2 * Math.PI * waves * t + phase) * Math.cos(2 * Math.PI * 3 * t + phase);
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)} `;
    }
    page.drawSvgPath(d, { x: 0, y: H, borderColor: hexToRgb(spec.color), borderWidth: 0.25, borderOpacity: spec.opacity == null ? 0.6 : spec.opacity });
  }
}

/** One line of tiny repeated text (micro-text). Looks like a rule; reads as text when zoomed. */
function drawMicroText(page, font, spec, certNo, initials) {
  if (!spec) return;
  const { width: W, height: H } = page.getSize();
  const unit = safeText(font, `IICPA VERIFIED ${certNo} ${initials} • `);
  const size = spec.size || 3.2;
  const avail = W * (1 - 2 * (spec.marginX || 0.05));
  const unitW = font.widthOfTextAtSize(unit, size);
  let line = '';
  while (font.widthOfTextAtSize(line + unit, size) <= avail) line += unit;
  if (!line) line = unit;
  page.drawText(line, { x: (W - font.widthOfTextAtSize(line, size)) / 2, y: H - spec.y * H, size, font, color: hexToRgb(spec.color) });
  return unitW;
}

function drawInitialsSeal(page, font, spec, initials) {
  if (!spec || !initials) return;
  const { width: W, height: H } = page.getSize();
  const r = (spec.radius || 0.028) * W;
  const cx = spec.x * W;
  const cy = H - spec.y * H;
  const color = hexToRgb(spec.color || '#9a7b1e');
  page.drawCircle({ x: cx, y: cy, size: r, borderColor: color, borderWidth: 1.2, opacity: 0, borderOpacity: 0.9 });
  page.drawCircle({ x: cx, y: cy, size: r * 0.82, borderColor: color, borderWidth: 0.4, opacity: 0, borderOpacity: 0.9 });
  const s = safeText(font, initials);
  const size = spec.size || 13;
  page.drawText(s, { x: cx - font.widthOfTextAtSize(s, size) / 2, y: cy - size * 0.35, size, font, color });
}

async function drawSignatories(pdf, page, fonts, list) {
  const { width: W, height: H } = page.getSize();
  for (const s of list || []) {
    const w = (s.width || 0.14) * W;
    const x = s.x * W - w / 2;
    let y = H - s.y * H;
    if (s.image) {
      const bytes = await readBytes(s.image);
      const img = sniffType(bytes) === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const h = (img.height / img.width) * w;
      page.drawImage(img, { x, y, width: w, height: h });
    }
    page.drawLine({ start: { x, y: y - 2 }, end: { x: x + w, y: y - 2 }, thickness: 0.5, color: hexToRgb(s.color) });
    y -= 2 + (s.size || 9) + 2;
    drawField(page, fonts, { x: s.x, y: 1 - y / H, size: s.size || 9, align: 'center', color: s.color, font: 'bodyBold' }, s.name);
    if (s.title) drawField(page, fonts, { x: s.x, y: 1 - (y - (s.size || 9) - 2) / H, size: (s.size || 9) - 1, align: 'center', color: s.color, font: 'body' }, s.title);
  }
}

/* ------------------------------ main -------------------------------- */

/**
 * @param {Object} data { certNo, studentName, courseTitle, levelName, score, issuedAt, verifyUrl, instituteName }
 * @param {Object} certCfg config.certificate
 * @param {Object} [opts] { timezone, beforeSave(pdf,page,fonts) } beforeSave is used by the calibration script
 * @returns {Promise<Uint8Array>} final PDF bytes (hash THESE bytes)
 */
async function generateCertificatePdf(data, certCfg, opts = {}) {
  const L = certCfg.layout;
  const { pdf, page } = await newDocFromTemplate(certCfg.templatePath, certCfg.imagePageSize);
  const fonts = await loadFonts(pdf, certCfg);
  const { width: W, height: H } = page.getSize();
  const initials = initialsOf(data.studentName);

  // 1. security background layers first (under the text)
  drawWatermark(page, fonts.bodyBold, L.watermark, data.certNo);
  drawGuilloche(page, L.guilloche);
  drawMicroText(page, fonts.body, L.microText, data.certNo, initials);

  // 2. data fields
  drawField(page, fonts, L.studentPrompt, L.studentPrompt && L.studentPrompt.text);
  drawField(page, fonts, L.studentName, data.studentName);
  drawField(page, fonts, L.courseTitle, data.courseTitle);
  drawField(page, fonts, L.levelAndScore, `${data.levelName}  |  Score: ${Math.round(data.score)}%`);
  drawField(page, fonts, L.issueDate, formatDate(data.issuedAt, opts.timezone));
  drawField(page, fonts, L.certificateNo, data.certNo);
  drawInitialsSeal(page, fonts.nameBold, L.initialsSeal, initials);
  await drawSignatories(pdf, page, fonts, L.signatories);

  // 3. QR code (verification URL ONLY)
  if (L.qr && data.verifyUrl) {
    const png = await QRCode.toBuffer(data.verifyUrl, { errorCorrectionLevel: 'M', margin: 1, width: 600, color: { dark: '#0b2a5bff', light: '#ffffffff' } });
    const img = await pdf.embedPng(png);
    const size = (L.qr.sizeFraction || 0.13) * W;
    const x = L.qr.x * W;
    const y = H - L.qr.y * H - size;
    if (L.qr.whitePatch) {
      page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });
    }
    page.drawImage(img, { x, y, width: size, height: size });
    if (L.qrCaption) drawField(page, fonts, L.qrCaption, L.qrCaption.text || 'Scan to verify');
  }

  if (typeof opts.beforeSave === 'function') await opts.beforeSave(pdf, page, fonts);

  // 4. metadata (fixed dates so the bytes depend only on the data)
  const issued = new Date(data.issuedAt);
  pdf.setTitle(`Certificate ${data.certNo}`);
  pdf.setAuthor(data.instituteName || 'IICPA');
  pdf.setSubject(`${data.courseTitle} - ${data.studentName}`);
  pdf.setKeywords([data.certNo, data.verifyUrl || '', `initials:${initials}`]);
  pdf.setCreator('IICPA Final Assessment');
  pdf.setProducer('IICPA Certificate Service');
  pdf.setCreationDate(issued);
  pdf.setModificationDate(issued);

  return pdf.save({ useObjectStreams: true });
}

/**
 * Calibration overlay: grid every 5% (labels every 10%) + a marker for each
 * configured field, so the developer can read positions off the template.
 */
function drawCalibrationGrid(page, fonts, layout) {
  const { width: W, height: H } = page.getSize();
  const red = rgb(0.85, 0.1, 0.1);
  const blue = rgb(0.1, 0.3, 0.85);
  for (let p = 0; p <= 100; p += 5) {
    const major = p % 10 === 0;
    const x = (p / 100) * W;
    const y = H - (p / 100) * H;
    page.drawLine({ start: { x, y: 0 }, end: { x, y: H }, thickness: major ? 0.6 : 0.25, color: blue, opacity: major ? 0.55 : 0.3 });
    page.drawLine({ start: { x: 0, y }, end: { x: W, y }, thickness: major ? 0.6 : 0.25, color: blue, opacity: major ? 0.55 : 0.3 });
    if (major) {
      page.drawText(`x${p}`, { x: x + 1, y: H - 9, size: 6, font: fonts.bodyBold, color: blue });
      page.drawText(`y${p}`, { x: 2, y: y - 7, size: 6, font: fonts.bodyBold, color: blue });
    }
  }
  Object.entries(layout).forEach(([name, spec]) => {
    if (!spec || typeof spec.x !== 'number' || typeof spec.y !== 'number') return;
    const x = spec.x * W;
    const y = H - spec.y * H;
    page.drawCircle({ x, y, size: 2.5, color: red });
    page.drawText(`${name} (${spec.x}, ${spec.y})`, { x: x + 4, y: y + 3, size: 6.5, font: fonts.bodyBold, color: red });
  });
}

module.exports = { generateCertificatePdf, drawCalibrationGrid, initialsOf, formatDate, safeText, newDocFromTemplate, loadFonts };
