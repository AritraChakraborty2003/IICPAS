/**
 * QR for the existing completion certificate.
 *   issueOrGet()  -> { certNo, verifyUrl, qrDataUrl }   (same number on every download)
 *   verify()      -> public verification view read from the DB
 * The QR holds only https://www.iicpa.in/verify/<certNo>?s=<HMAC>; nothing editable.
 */
'use strict';
const QRCode = require('qrcode');
const config = require('../config/finalAssessment.config');
const CompletionCertificate = require('../models/CompletionCertificate');
const { signCertificate, verifySignature, buildVerifyUrl } = require('./signing');

// completion certificates have no exam score; a fixed value keeps the signed payload format unchanged
const COMPLETION_SCORE = 100;
const C = () => config.certificate;

const fieldsOf = (c) => ({ certNo: c.certNo, studentId: c.studentId, courseId: c.courseId, issuedAt: c.issuedAt, score: COMPLETION_SCORE });
const verifyUrlOf = (c) => buildVerifyUrl(config.siteBaseUrl, C().verifyPath, c.certNo, c.signature);

async function qrDataUrl(text) {
  // high error correction so the code still scans after printing / phone photos
  return QRCode.toDataURL(text, { errorCorrectionLevel: 'H', margin: 1, width: 300, color: { dark: '#0b1f4d', light: '#ffffff' } });
}

async function issueOrGet({ studentId, courseId, studentName, courseTitle }) {
  let cert = await CompletionCertificate.findOne({ studentId: String(studentId), courseId: String(courseId) }).lean();
  if (!cert) {
    // lazy require avoids loading the PDF/mail stack when only the QR is used
    const { nextCertNo } = require('./certificateService'); // eslint-disable-line global-require
    const issuedAt = new Date();
    const certNo = await nextCertNo(courseId, courseTitle, issuedAt);
    const row = { certNo, studentId: String(studentId), courseId: String(courseId), studentName, courseTitle, issuedAt };
    row.signature = signCertificate(fieldsOf(row), C().signingSecret);
    try {
      cert = (await CompletionCertificate.create(row)).toObject();
    } catch (e) {
      if (e.code !== 11000) throw e; // two downloads at once: the other request won, reuse its row
      cert = await CompletionCertificate.findOne({ studentId: String(studentId), courseId: String(courseId) }).lean();
    }
  }
  if (cert.status === 'revoked') {
    const { ExamError } = require('./examService'); // eslint-disable-line global-require
    throw new ExamError(410, 'REVOKED', 'This certificate has been revoked');
  }
  const verifyUrl = verifyUrlOf(cert);
  return { certNo: cert.certNo, issuedAt: cert.issuedAt, studentName: cert.studentName, verifyUrl, qrDataUrl: await qrDataUrl(verifyUrl) };
}

/** Same response shape as certificateService.verify, so the pack's /verify page works unchanged. */
async function verify(certNo, signature) {
  const cert = await CompletionCertificate.findOne({ certNo }).lean();
  if (!cert) return { found: false };
  const signatureState = signature ? (verifySignature(fieldsOf(cert), signature, C().signingSecret) ? 'valid' : 'mismatch') : 'not_provided';
  const recordIntact = verifySignature(fieldsOf(cert), cert.signature, C().signingSecret);
  await CompletionCertificate.updateOne({ _id: cert._id }, { $inc: { verifyCount: 1 }, $set: { lastVerifiedAt: new Date() } });
  return {
    found: true,
    kind: 'completion',
    certNo: cert.certNo,
    status: recordIntact ? cert.status : 'invalid_record',
    signature: signatureState,
    studentName: cert.studentName,
    courseTitle: cert.courseTitle,
    levelName: 'Course completion',
    score: null,
    issuedAt: cert.issuedAt,
    revokedAt: cert.revokedAt || null,
    revokeReason: cert.status === 'revoked' ? cert.revokeReason || '' : undefined,
    supersededBy: null,
    pdfSha256: null, // the PDF is built in the browser, so there is no stored fingerprint
    issuer: config.instituteName,
  };
}

async function revoke(certNo, reason) {
  const r = await CompletionCertificate.updateOne(
    { certNo, status: 'valid' },
    { $set: { status: 'revoked', revokedAt: new Date(), revokeReason: String(reason || '').slice(0, 300) } }
  );
  return { revoked: r.modifiedCount === 1 };
}

/**
 * Is the certificate for this course unlocked by the Final Assessment?
 *   'existing' : the student already holds a completion QR certificate (issued
 *                before the exam rule) -> keeps access
 *   'exam'     : a valid exam certificate exists (its number is reused)
 *   'passed'   : a passed attempt exists but its certificate is still being issued
 *   null       : Final Assessment not passed yet
 */
async function examUnlock(studentId, courseId) {
  /* eslint-disable global-require */
  const Certificate = require('../models/Certificate');
  const ExamAttempt = require('../models/ExamAttempt');
  /* eslint-enable global-require */
  const sid = String(studentId);
  const cid = String(courseId);
  const existing = await CompletionCertificate.findOne({ studentId: sid, courseId: cid, status: 'valid' }).lean();
  if (existing) return { source: 'existing', certificate: existing };
  const examCert = await Certificate.findOne({ studentId: sid, courseId: cid, status: 'valid' }).sort({ issuedAt: -1 }).lean();
  if (examCert) return { source: 'exam', certificate: examCert };
  const passed = await ExamAttempt.exists({ studentId: sid, courseId: cid, 'result.passed': true });
  if (passed) return { source: 'passed', certificate: null };
  return null;
}

module.exports = { issueOrGet, verify, revoke, examUnlock, qrDataUrl, COMPLETION_SCORE };
