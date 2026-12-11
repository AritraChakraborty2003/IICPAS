/**
 * Certificate email (nodemailer). Every try is logged on the Certificate
 * (email.deliveries[]). Failures are retried in-process with back-off
 * (config.mail.retryDelaysSeconds); anything still failing after a server
 * restart is picked up by scripts/retryFailedEmails.js (run it from cron).
 */
'use strict';
const nodemailer = require('nodemailer');
const config = require('../config/finalAssessment.config');
const Certificate = require('../models/Certificate');
const { loadPdf } = require('./certificateStorage');
const { formatDate } = require('./certificatePdf');

let transport = null;
function getTransport() {
  if (transport) return transport;
  const m = config.mail;
  if (!m.host) throw new Error('SMTP_HOST is not configured');
  transport = nodemailer.createTransport({
    host: m.host,
    port: m.port,
    secure: m.secure,
    auth: m.user ? { user: m.user, pass: m.pass } : undefined,
    pool: true,
    maxConnections: 3,
  });
  return transport;
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Clean, table-based HTML (works in Gmail/Outlook). Blue / green / gold palette. */
function buildEmailHtml(cert, verifyUrl) {
  const firstName = esc(String(cert.studentName).split(/\s+/)[0]);
  return `<!doctype html><html><body style="margin:0;background:#f2f5fa;font-family:Arial,Helvetica,sans-serif;color:#1f2a3d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5fa;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #dfe6f1">
<tr><td style="background:#0b2a5b;padding:22px 28px;color:#ffffff">
  <div style="font-size:13px;letter-spacing:2px;color:#d4af37;font-weight:bold">IICPA CERTIFICATION</div>
  <div style="font-size:22px;font-weight:bold;margin-top:6px">Congratulations, ${firstName}!</div>
</td></tr>
<tr><td style="padding:26px 28px;font-size:15px;line-height:1.6">
  <p style="margin:0 0 14px">You have passed the <b>Final Assessment</b> of <b>${esc(cert.courseTitle)}</b>. Your certificate is attached to this email as a PDF.</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dfe6f1;border-radius:8px;font-size:14px">
    <tr><td style="padding:10px 14px;background:#f7f9fc;width:42%;color:#5a6b85">Certificate No.</td><td style="padding:10px 14px;font-weight:bold">${esc(cert.certNo)}</td></tr>
    <tr><td style="padding:10px 14px;background:#f7f9fc;color:#5a6b85;border-top:1px solid #dfe6f1">Level</td><td style="padding:10px 14px;border-top:1px solid #dfe6f1">${esc(cert.levelName)}</td></tr>
    <tr><td style="padding:10px 14px;background:#f7f9fc;color:#5a6b85;border-top:1px solid #dfe6f1">Score</td><td style="padding:10px 14px;border-top:1px solid #dfe6f1;color:#137a3e;font-weight:bold">${esc(cert.score)}%</td></tr>
    <tr><td style="padding:10px 14px;background:#f7f9fc;color:#5a6b85;border-top:1px solid #dfe6f1">Date of Issue</td><td style="padding:10px 14px;border-top:1px solid #dfe6f1">${esc(formatDate(cert.issuedAt, config.timezone))}</td></tr>
  </table>
  <p style="margin:20px 0 8px">Anyone (an employer, a client) can check that this certificate is genuine by scanning the QR code on it, or here:</p>
  <p style="margin:0 0 20px"><a href="${esc(verifyUrl)}" style="display:inline-block;background:#137a3e;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:6px;font-weight:bold">Verify this certificate</a></p>
  <p style="margin:0;font-size:13px;color:#5a6b85">Please keep the original PDF. Edited copies fail verification.</p>
</td></tr>
<tr><td style="background:#f7f9fc;padding:14px 28px;font-size:12px;color:#7a879b;border-top:3px solid #d4af37">
  ${esc(config.instituteName)} &middot; <a href="${esc(config.siteBaseUrl)}" style="color:#0b2a5b">${esc(config.siteBaseUrl.replace(/^https?:\/\//, ''))}</a><br>This is an automated email. Do not share your login details with anyone.
</td></tr></table></td></tr></table></body></html>`;
}

function buildEmailText(cert, verifyUrl) {
  return [
    `Congratulations ${cert.studentName}!`,
    `You passed the Final Assessment of ${cert.courseTitle}.`,
    `Certificate No: ${cert.certNo}`,
    `Level: ${cert.levelName}  Score: ${cert.score}%`,
    `Verify: ${verifyUrl}`,
    '',
    config.instituteName,
  ].join('\n');
}

const retryTimers = new Map();

/**
 * Send (or re-send) a certificate email. Never throws: the result is logged.
 * @param {string} certNo
 * @param {'auto'|'retry'|'admin_resend'|'script'} trigger
 * @param {string} verifyUrl
 */
async function sendCertificateEmail(certNo, trigger, verifyUrl) {
  const cert = await Certificate.findOne({ certNo });
  if (!cert) return { ok: false, error: 'not found' };
  const to = cert.studentEmail;
  const log = async (status, extra = {}) => {
    const update = {
      $inc: { 'email.attempts': 1 },
      $push: { 'email.deliveries': { $each: [{ at: new Date(), to, status, trigger, ...extra }], $slice: -20 } },
      $set: { 'email.status': status, 'email.lastError': extra.error || null },
    };
    if (status === 'sent') update.$set['email.sentAt'] = new Date();
    await Certificate.updateOne({ _id: cert._id }, update);
  };

  if (!to) {
    await log('skipped', { error: 'student has no email' });
    return { ok: false, error: 'no email' };
  }
  if (config.mail.disabled) {
    await log('skipped', { error: 'MAIL_DISABLED=true' });
    console.log(`[finalAssessment] (mail disabled) would email ${certNo} to ${to}`);
    return { ok: true, skipped: true };
  }
  try {
    const pdf = await loadPdf(cert);
    const info = await getTransport().sendMail({
      from: config.mail.from,
      to,
      bcc: config.mail.bcc || undefined,
      replyTo: config.mail.replyTo || undefined,
      subject: `Your IICPA Certificate - ${cert.courseTitle} (${cert.certNo})`,
      text: buildEmailText(cert, verifyUrl),
      html: buildEmailHtml(cert, verifyUrl),
      attachments: [{ filename: `${cert.certNo}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
    await log('sent', { messageId: info.messageId });
    await Certificate.updateOne({ _id: cert._id }, { $unset: { 'email.nextRetryAt': 1 } });
    return { ok: true, messageId: info.messageId };
  } catch (e) {
    await log('failed', { error: String(e.message || e).slice(0, 500) });
    await scheduleRetry(certNo, verifyUrl).catch(() => {});
    return { ok: false, error: e.message };
  }
}

/** In-process back-off. Also stores nextRetryAt so the cron script can take over. */
async function scheduleRetry(certNo, verifyUrl) {
  const cert = await Certificate.findOne({ certNo }).select('email').lean();
  const n = cert ? cert.email.attempts : 99;
  if (n >= config.mail.maxAttempts) {
    await Certificate.updateOne({ certNo }, { $unset: { 'email.nextRetryAt': 1 } });
    return;
  }
  const delays = config.mail.retryDelaysSeconds;
  const delay = delays[Math.min(n, delays.length - 1)] || 60;
  await Certificate.updateOne({ certNo }, { $set: { 'email.nextRetryAt': new Date(Date.now() + delay * 1000) } });
  if (retryTimers.has(certNo)) clearTimeout(retryTimers.get(certNo));
  const t = setTimeout(() => {
    retryTimers.delete(certNo);
    sendCertificateEmail(certNo, 'retry', verifyUrl).catch(() => {});
  }, delay * 1000);
  if (t.unref) t.unref();
  retryTimers.set(certNo, t);
}

module.exports = { sendCertificateEmail, buildEmailHtml, buildEmailText, getTransport };
