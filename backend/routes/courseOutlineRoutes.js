/**
 * PUBLIC live course outline + designed PDFs (mounted at /api/course-outline).
 *
 *   GET /course/:idOrSlug                 chapter-wise outline (syllabus, case studies,
 *                                         assignments, simulations, exam rules)
 *   GET /course/:idOrSlug/syllabus.pdf    designed syllabus PDF
 *   GET /course/:idOrSlug/brochure.pdf    designed brochure PDF
 *   GET /group/:idOrSlug                  same for a group package (one outline per course)
 *   GET /group/:idOrSlug/syllabus.pdf
 *   GET /group/:idOrSlug/brochure.pdf
 *
 * Built from the live course-editor data on every request, so the course page
 * tabs and the PDFs follow whatever the content team has published.
 */
import express from "express";
import { buildCourseOutline, buildGroupOutline } from "../services/courseOutlineService.js";
import {
  renderCourseSyllabus,
  renderCourseBrochure,
  renderGroupSyllabus,
  renderGroupBrochure,
} from "../services/coursePdfService.js";
import { renderBrochureDesign, DESIGNS } from "../services/brochureDesigns.js";

// Brochure look: ?design=1|2|3 (landscape, IICPA cover first) or 0 (portrait).
// The default can be changed with BROCHURE_DESIGN in .env without a code change.
const pickDesign = (req) => {
  const d = Number(req.query.design ?? process.env.BROCHURE_DESIGN ?? 1);
  return d === 0 || DESIGNS[d] ? d : 1;
};

const router = express.Router();

const fileName = (title, kind) =>
  `${String(title || "IICPA").replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "_") || "IICPA"}_${kind}.pdf`;

const sendPdf = (res, buf, title, kind, inline) => {
  res.set({
    "Content-Type": "application/pdf",
    "Content-Length": buf.length,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fileName(title, kind)}"`,
    "Cache-Control": "no-store",
  });
  res.end(buf);
};

const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error("[course-outline]", req.originalUrl, err);
    if (!res.headersSent) res.status(500).json({ message: "Could not build the course outline" });
  }
};

router.get(
  "/course/:id",
  wrap(async (req, res) => {
    const o = await buildCourseOutline(req.params.id);
    if (!o) return res.status(404).json({ message: "Course not found" });
    res.set("Cache-Control", "no-store");
    return res.json(o);
  }),
);

const coursePdf = (syll) =>
  wrap(async (req, res) => {
    const o = await buildCourseOutline(req.params.id);
    if (!o) return res.status(404).json({ message: "Course not found" });
    const design = pickDesign(req);
    const buf = syll ? await renderCourseSyllabus(o) : design === 0 ? await renderCourseBrochure(o) : await renderBrochureDesign(o, design);
    return sendPdf(res, buf, o.title, syll ? "Syllabus" : "Brochure", req.query.inline === "1");
  });
router.get("/course/:id/syllabus.pdf", coursePdf(true));
router.get("/course/:id/brochure.pdf", coursePdf(false));

router.get(
  "/group/:id",
  wrap(async (req, res) => {
    const g = await buildGroupOutline(req.params.id);
    if (!g) return res.status(404).json({ message: "Package not found" });
    res.set("Cache-Control", "no-store");
    return res.json(g);
  }),
);

const groupPdf = (syll) =>
  wrap(async (req, res) => {
    const o = await buildGroupOutline(req.params.id);
    if (!o) return res.status(404).json({ message: "Package not found" });
    const design = pickDesign(req);
    const buf = syll ? await renderGroupSyllabus(o) : design === 0 ? await renderGroupBrochure(o) : await renderBrochureDesign(o, design);
    return sendPdf(res, buf, o.title, syll ? "Syllabus" : "Brochure", req.query.inline === "1");
  });
router.get("/group/:id/syllabus.pdf", groupPdf(true));
router.get("/group/:id/brochure.pdf", groupPdf(false));

export default router;
