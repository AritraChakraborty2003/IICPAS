#!/usr/bin/env node
/**
 * Certificate template calibration (no database needed).
 *   node scripts/calibrateCertificate.js [--template path-or-url] [--out ./calibration]
 *
 * Produces:
 *   calibration_grid.pdf   your template + a % grid + a red dot for each configured field
 *   sample_certificate.pdf a full sample with dummy data (watermark, QR, micro-text...)
 *
 * Open calibration_grid.pdf, read where each field should sit (x = % across,
 * y = % down), put the numbers (as fractions, 43% -> 0.43) into
 * config.certificate.layout, and run again until the sample looks right.
 */
'use strict';
const path = require('path');
const fs = require('fs');
require('./_env');
const config = require('../config/finalAssessment.config');
const { generateCertificatePdf, drawCalibrationGrid, newDocFromTemplate, loadFonts } = require('../services/certificatePdf');
const { signCertificate, buildVerifyUrl, sha256Hex } = require('../services/signing');

(async () => {
  const a = process.argv.slice(2);
  const get = (k) => (a.indexOf(k) >= 0 ? a[a.indexOf(k) + 1] : undefined);
  const cfg = { ...config.certificate, templatePath: get('--template') || config.certificate.templatePath };
  const outDir = path.resolve(get('--out') || 'calibration');
  fs.mkdirSync(outDir, { recursive: true });
  console.log(`Template: ${cfg.templatePath}`);

  // 1) grid
  const { pdf, page } = await newDocFromTemplate(cfg.templatePath, cfg.imagePageSize);
  const fonts = await loadFonts(pdf, cfg);
  drawCalibrationGrid(page, fonts, cfg.layout);
  const { width, height } = page.getSize();
  fs.writeFileSync(path.join(outDir, 'calibration_grid.pdf'), await pdf.save());
  console.log(`Page size: ${width.toFixed(1)} x ${height.toFixed(1)} pt (${width > height ? 'landscape' : 'portrait'})`);

  // 2) full sample (dummy secret if none configured; never use it in production)
  const secret = cfg.signingSecret && cfg.signingSecret.length >= 32 ? cfg.signingSecret : 'calibration-only-secret-calibration-only-secret';
  const sample = {
    certNo: 'IICPA-VAT-2026-000123',
    studentName: get('--name') || 'Aanya Raghavendra Krishnamurthy',
    courseTitle: 'UAE VAT Certification Course',
    levelName: config.certificate.levelNames[2],
    score: 87,
    issuedAt: new Date('2026-12-10T10:30:00Z'),
    instituteName: config.instituteName,
  };
  const sig = signCertificate({ ...sample, studentId: '000000000000000000000001', courseId: '6a3f7871aeca25bb17a4fd1e' }, secret);
  sample.verifyUrl = buildVerifyUrl(config.siteBaseUrl, cfg.verifyPath, sample.certNo, sig);
  const bytes = await generateCertificatePdf(sample, cfg, {
    timezone: config.timezone,
    beforeSave: a.includes('--grid-on-sample') ? (p, pg, f) => drawCalibrationGrid(pg, f, cfg.layout) : undefined,
  });
  fs.writeFileSync(path.join(outDir, 'sample_certificate.pdf'), bytes);
  console.log(`Sample SHA-256: ${sha256Hex(Buffer.from(bytes))}`);
  console.log(`Sample QR URL:  ${sample.verifyUrl}`);
  console.log(`\nWritten to ${outDir}\n  - calibration_grid.pdf\n  - sample_certificate.pdf`);
  console.log('Tip: "pdftoppm -png -r 110 sample_certificate.pdf preview" makes a PNG to share with the client.');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
