/**
 * Certificate signing (HMAC-SHA256) and verification URL building.
 * The QR code contains ONLY: https://www.iicpa.in/verify/<certNo>?s=<signature>
 * signature = HMAC-SHA256(secret, "certNo|studentId|courseId|issuedAtISO|score")
 * Nothing editable is in the QR; the verify page always reads the database.
 */
'use strict';
const crypto = require('crypto');

function assertSecret(secret) {
  if (!secret || String(secret).length < 32) {
    throw new Error('CERT_SIGNING_SECRET is missing or shorter than 32 characters');
  }
}

/** Canonical string that is signed. Order and format must never change. */
function canonicalPayload({ certNo, studentId, courseId, issuedAt, score }) {
  const iso = new Date(issuedAt).toISOString();
  return [certNo, String(studentId), String(courseId), iso, String(Math.round(Number(score)))].join('|');
}

function signCertificate(fields, secret) {
  assertSecret(secret);
  return crypto.createHmac('sha256', secret).update(canonicalPayload(fields)).digest('base64url');
}

/** Constant-time compare of a provided signature against the expected one. */
function verifySignature(fields, provided, secret) {
  if (!provided) return false;
  const expected = Buffer.from(signCertificate(fields, secret));
  const given = Buffer.from(String(provided));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function buildVerifyUrl(siteBaseUrl, verifyPath, certNo, signature) {
  const base = String(siteBaseUrl).replace(/\/+$/, '');
  return `${base}${verifyPath}/${encodeURIComponent(certNo)}?s=${encodeURIComponent(signature)}`;
}

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

module.exports = { canonicalPayload, signCertificate, verifySignature, buildVerifyUrl, sha256Hex };
