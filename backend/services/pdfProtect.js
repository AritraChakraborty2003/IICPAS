/**
 * Copy / edit protection shared by the syllabus and brochure PDFs.
 *
 *  1. pdfOptions()  – AES-256 owner password + permissions: the PDF opens and
 *     prints normally, but text copying, editing, page extraction and
 *     annotation are locked in every standard PDF reader. The owner password
 *     is random per server start (nobody needs it: the PDF is rebuilt from
 *     the course data, never edited by hand). Set PDF_OWNER_PASSWORD in .env
 *     only if someone at IICPA must unlock the files in Acrobat.
 *  2. stampPages()  – on every page: a light tiled "IICPA" watermark across
 *     the whole page (over pictures too) and a thin copyright line along the
 *     right edge with a document reference built from the course id and the
 *     download date, so a copied page can be traced back to IICPA.
 */
import crypto from "crypto";

const OWNER_PASSWORD = process.env.PDF_OWNER_PASSWORD || crypto.randomBytes(24).toString("hex");

export function pdfOptions() {
  return {
    pdfVersion: "1.7ext3", // AES-256
    ownerPassword: OWNER_PASSWORD,
    permissions: {
      printing: "highResolution",
      modifying: false,
      copying: false,
      annotating: false,
      fillingForms: false,
      contentAccessibility: true, // screen readers still work
      documentAssembly: false,
    },
  };
}

/** Short reference like IICPA-AT-20261211-7F3A. */
export function docRef(id, title) {
  const initials = String(title || "")
    .replace(/[^A-Za-z ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(and|of|the|for|with|course|certification|in)$/i.test(w))
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 5) || "IICPA";
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const h = crypto.createHash("sha1").update(`${id || title}|${ymd}`).digest("hex").slice(0, 4).toUpperCase();
  return `IICPA-${initials}-${ymd}-${h}`;
}

/**
 * Call after all pages are drawn (doc must have bufferPages: true).
 * opts: { ref, kind: "Brochure" | "Syllabus", opacity }
 */
export function stampPages(doc, { ref, kind = "Document", opacity = 0.045 } = {}) {
  const range = doc.bufferedPageRange();
  const year = new Date().getFullYear();
  const edge = `© ${year} IICPA Private Limited  ·  www.iicpa.in  ·  Official ${kind}  ·  Ref ${ref}  ·  Copying, editing or reselling is not permitted`;
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const { width: PW, height: PH } = doc.page;
    const saved = { ...doc.page.margins };
    doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };

    // 1. tiled diagonal watermark
    doc.save();
    doc.opacity(opacity).fillColor("#0B2A5B").font("B").fontSize(Math.round(PW / 11));
    const stepX = PW / 1.9;
    const stepY = PH / 3.2;
    let row = 0;
    for (let y = -PH * 0.2; y < PH * 1.2; y += stepY, row++) {
      for (let x = -PW * 0.3 + (row % 2) * (stepX / 2); x < PW * 1.1; x += stepX) {
        doc.save().rotate(-30, { origin: [x, y] }).text("IICPA", x, y, { lineBreak: false }).restore();
      }
    }
    doc.restore();

    // 2. copyright + reference line along the right edge
    doc.save();
    doc.opacity(0.55).fillColor("#6B7A90").font("R").fontSize(5.6);
    const x = PW - 6;
    const y = PH - 14;
    doc.rotate(-90, { origin: [x, y] }).text(edge, x, y, { lineBreak: false, width: PH - 28 });
    doc.restore();

    doc.page.margins = saved;
  }
}
