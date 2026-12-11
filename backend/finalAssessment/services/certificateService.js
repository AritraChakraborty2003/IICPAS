/**
 * Certificate lifecycle: issue (on pass), verify, revoke, reissue, resend.
 */
'use strict';
const config = require('../config/finalAssessment.config');
const Certificate = require('../models/Certificate');
const Counter = require('../models/Counter');
const { generateCertificatePdf } = require('./certificatePdf');
const { signCertificate, verifySignature, buildVerifyUrl, sha256Hex } = require('./signing');
const { savePdf } = require('./certificateStorage');
const { sendCertificateEmail } = require('./mailer');
const { getCertificateType } = require('./certificateTemplates');

const C = () => config.certificate;

function courseCode(courseId, courseTitle) {
  const map = config.course.certificateCodeByCourseId || {};
  if (map[String(courseId)]) return map[String(courseId)];
  const letters = String(courseTitle || 'GEN')
    .replace(/certification|course|programme|program|professional/gi, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return (letters || 'GEN').slice(0, 5);
}

/** Year in the institute's timezone (so 31 Dec 23:00 IST stays in that year). */
const yearIn = (d) => Number(new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: config.timezone }).format(d));

async function nextCertNo(courseId, courseTitle, issuedAt) {
  const code = courseCode(courseId, courseTitle);
  const year = yearIn(issuedAt);
  const seq = await Counter.next(`${C().prefix}-${code}-${year}`);
  return C()
    .numberFormat.replace('{PREFIX}', C().prefix)
    .replace('{CODE}', code)
    .replace('{YEAR}', String(year))
    .replace('{SEQ}', String(seq).padStart(C().seqDigits, '0'));
}

const verifyUrlFor = (cert) => buildVerifyUrl(config.siteBaseUrl, C().verifyPath, cert.certNo, cert.signature);

/** Core builder: number -> sign -> PDF -> hash -> store -> DB row. */
async function buildAndStore({ studentId, courseId, attemptId, studentName, studentEmail, courseTitle, level, score, correct, total, reissueOf }) {
  const issuedAt = new Date();
  issuedAt.setMilliseconds(0); // stable ISO string in the signature
  const certNo = await nextCertNo(courseId, courseTitle, issuedAt);
  const roundedScore = Math.round(score);
  const signature = signCertificate({ certNo, studentId, courseId, issuedAt, score: roundedScore }, C().signingSecret);
  const verifyUrl = buildVerifyUrl(config.siteBaseUrl, C().verifyPath, certNo, signature);
  const levelName = C().levelNames[level] || `Level ${level}`;
  const templateType = getCertificateType(courseTitle);
  const typeTemplate = C().templatePathByType[templateType];
  const typeLayout = C().layoutByType[templateType] || {};
  const courseTemplate = C().templatePathByCourseId[String(courseId)];
  const courseLayout = C().layoutByCourseId[String(courseId)] || {};
  const bytes = await generateCertificatePdf(
    { certNo, studentName, courseTitle, levelName, score: roundedScore, issuedAt, verifyUrl, instituteName: config.instituteName },
    {
      ...C(),
      templatePath: courseTemplate || typeTemplate || C().templatePath,
      layout: {
        ...C().layout,
        ...typeLayout,
        ...courseLayout,
        qr: { ...C().layout.qr, ...typeLayout.qr, ...courseLayout.qr },
      },
    },
    { timezone: config.timezone }
  );
  const pdfSha256 = sha256Hex(Buffer.from(bytes));
  const stored = await savePdf(certNo, bytes, pdfSha256);
  const cert = await Certificate.create({
    certNo,
    studentId: String(studentId),
    courseId: String(courseId),
    attemptId: String(attemptId),
    studentName,
    studentEmail,
    courseTitle,
    level,
    levelName,
    score: roundedScore,
    correct,
    total,
    issuedAt,
    signature,
    pdfSha256,
    pdfSize: bytes.length,
    ...stored,
    reissueOf: reissueOf || undefined,
    levelsCleared: [{ level, levelName, score: roundedScore, attemptId: String(attemptId), passedAt: issuedAt }],
  });
  return { cert, verifyUrl };
}

/**
 * Called after a PASSED attempt. Idempotent (one certificate per attempt).
 * Respects config.certificate.policy ('upgrade' | 'first').
 */
async function issueForAttempt(attempt) {
  if (!attempt.result || !attempt.result.passed) return null;
  const existing = await Certificate.findOne({ attemptId: String(attempt._id) });
  if (existing) return existing;

  const current = await Certificate.findOne({ studentId: attempt.studentId, courseId: attempt.courseId, status: 'valid' }).sort({ level: -1 });
  if (current) {
    // ONE certificate per student per course: a newly passed level is added to it
    // (same number, same QR). Nothing new is generated.
    const cleared = current.levelsCleared && current.levelsCleared.length
      ? current.levelsCleared
      : [{ level: current.level, levelName: current.levelName, score: current.score, attemptId: current.attemptId, passedAt: current.issuedAt }];
    if (!cleared.some((l) => l.level === attempt.level)) {
      const entry = {
        level: attempt.level,
        levelName: C().levelNames[attempt.level] || `Level ${attempt.level}`,
        score: Math.round(attempt.result.percent),
        attemptId: String(attempt._id),
        passedAt: new Date(),
      };
      const highest = Math.max(current.level, attempt.level);
      await Certificate.updateOne(
        { _id: current._id },
        {
          $set: {
            levelsCleared: [...cleared, entry].sort((a, b) => a.level - b.level),
            level: highest,
            levelName: C().levelNames[highest] || `Level ${highest}`,
          },
        }
      );
    }
    return Certificate.findById(current._id);
  }
  const profile = await config.getStudentProfile(attempt.studentId);
  if (!profile) throw new Error(`Student ${attempt.studentId} not found`);

  const { cert, verifyUrl } = await buildAndStore({
    studentId: attempt.studentId,
    courseId: attempt.courseId,
    attemptId: attempt._id,
    studentName: profile.name,
    studentEmail: profile.email,
    courseTitle: attempt.courseTitle,
    level: attempt.level,
    score: attempt.result.percent,
    correct: attempt.result.correct,
    total: attempt.result.total,
  });
  if (current) {
    await Certificate.updateOne({ _id: current._id }, { $set: { status: 'superseded', supersededBy: cert.certNo } });
  }
  // email in the background; the student sees the certificate on the result page immediately
  setImmediate(() => sendCertificateEmail(cert.certNo, 'auto', verifyUrl).catch((e) => console.error('[finalAssessment] email', e.message)));
  return cert;
}

/** Public verification view. The QR never carries data; we read the DB. */
async function verify(certNo, signature) {
  const cert = await Certificate.findOne({ certNo: String(certNo).trim().toUpperCase() }).lean();
  if (!cert) return { found: false };
  let signatureState = 'not_provided';
  if (signature) {
    signatureState = verifySignature(
      { certNo: cert.certNo, studentId: cert.studentId, courseId: cert.courseId, issuedAt: cert.issuedAt, score: cert.score },
      signature,
      C().signingSecret
    )
      ? 'valid'
      : 'mismatch';
  }
  // also check the DB row itself was not edited (signature stored at issue time)
  const recordIntact = verifySignature(
    { certNo: cert.certNo, studentId: cert.studentId, courseId: cert.courseId, issuedAt: cert.issuedAt, score: cert.score },
    cert.signature,
    C().signingSecret
  );
  await Certificate.updateOne({ _id: cert._id }, { $inc: { verifyCount: 1 }, $set: { lastVerifiedAt: new Date() } });
  return {
    found: true,
    certNo: cert.certNo,
    status: recordIntact ? cert.status : 'invalid_record',
    signature: signatureState,
    studentName: cert.studentName,
    courseTitle: cert.courseTitle,
    level: cert.level,
    levelName: cert.levelName,
    score: cert.score,
    levelsCleared: (cert.levelsCleared && cert.levelsCleared.length
      ? cert.levelsCleared
      : [{ level: cert.level, levelName: cert.levelName, score: cert.score, passedAt: cert.issuedAt }]
    )
      .map((l) => ({ level: l.level, levelName: C().levelNames[l.level] || l.levelName, score: l.score, passedAt: l.passedAt }))
      .sort((a, b) => a.level - b.level),
    issuedAt: cert.issuedAt,
    revokedAt: cert.revokedAt || null,
    revokeReason: cert.status === 'revoked' ? cert.revokeReason || '' : undefined,
    supersededBy: cert.supersededBy || null,
    pdfSha256: cert.pdfSha256,
    issuer: config.instituteName,
  };
}

async function compareHash(certNo, sha256) {
  const cert = await Certificate.findOne({ certNo: String(certNo).trim().toUpperCase() }).select('pdfSha256').lean();
  if (!cert) return { found: false };
  return { found: true, match: String(sha256 || '').toLowerCase() === cert.pdfSha256 };
}

async function revoke(certNo, adminId, reason) {
  const cert = await Certificate.findOneAndUpdate(
    { certNo, status: { $ne: 'revoked' } },
    { $set: { status: 'revoked', revokedAt: new Date(), revokedBy: String(adminId || ''), revokeReason: reason || '' } },
    { new: true }
  );
  return cert;
}

/** Reissue: new number/PDF/signature from the same attempt; old one becomes superseded. */
async function reissue(certNo, adminId, { reason, nameOverride } = {}) {
  const old = await Certificate.findOne({ certNo });
  if (!old) return null;
  const profile = await config.getStudentProfile(old.studentId);
  const { cert, verifyUrl } = await buildAndStore({
    studentId: old.studentId,
    courseId: old.courseId,
    attemptId: `${old.attemptId}#reissue-${Date.now()}`,
    studentName: nameOverride || (profile && profile.name) || old.studentName,
    studentEmail: (profile && profile.email) || old.studentEmail,
    courseTitle: old.courseTitle,
    level: old.level,
    score: old.score,
    correct: old.correct,
    total: old.total,
    reissueOf: old.certNo,
  });
  old.status = old.status === 'revoked' ? 'revoked' : 'superseded';
  old.supersededBy = cert.certNo;
  old.revokeReason = `${old.revokeReason ? `${old.revokeReason}; ` : ''}Reissued by admin ${adminId || ''}: ${reason || ''}`.trim();
  await old.save();
  setImmediate(() => sendCertificateEmail(cert.certNo, 'auto', verifyUrl).catch(() => {}));
  return cert;
}

async function resend(certNo) {
  const cert = await Certificate.findOne({ certNo }).lean();
  if (!cert) return { ok: false, error: 'not found' };
  return sendCertificateEmail(certNo, 'admin_resend', verifyUrlFor(cert));
}

module.exports = { issueForAttempt, verify, compareHash, revoke, reissue, resend, verifyUrlFor, nextCertNo, courseCode };
