/**
 * Certificate: the single source of truth for verification.
 * The QR only carries certNo + HMAC signature; the verify page reads THIS record.
 */
'use strict';
const mongoose = require('mongoose');

const { Schema } = mongoose;

const EmailDeliverySchema = new Schema(
  {
    at: { type: Date, default: Date.now },
    to: String,
    status: { type: String, enum: ['sent', 'failed', 'skipped'] },
    messageId: String,
    error: String,
    trigger: { type: String, enum: ['auto', 'retry', 'admin_resend', 'script'] },
  },
  { _id: false }
);

const CertificateSchema = new Schema(
  {
    certNo: { type: String, required: true, unique: true }, // IICPA-VAT-2026-000123
    studentId: { type: String, required: true, index: true },
    courseId: { type: String, required: true, index: true },
    attemptId: { type: String, required: true },

    // Snapshot of what is printed (so later profile edits do not change history)
    studentName: { type: String, required: true },
    studentEmail: String,
    courseTitle: { type: String, required: true },
    level: { type: Number, required: true },
    levelName: String,
    score: { type: Number, required: true }, // percent, integer (part of the signature)
    correct: Number,
    total: Number,
    // One certificate per student per course: every exam level passed is added here
    // (the signed fields above stay unchanged, so the QR keeps verifying).
    levelsCleared: {
      type: [{ level: Number, levelName: String, score: Number, attemptId: String, passedAt: Date, _id: false }],
      default: [],
    },

    issuedAt: { type: Date, required: true }, // part of the signature (ISO string, ms precision)
    signature: { type: String, required: true }, // base64url HMAC-SHA256
    pdfSha256: { type: String, required: true }, // hex SHA-256 of the exact PDF bytes issued
    pdfSize: Number,
    storage: { type: String, enum: ['mongo', 'disk', 'custom'] },
    storageRef: String,

    status: { type: String, enum: ['valid', 'revoked', 'superseded'], default: 'valid', index: true },
    revokedAt: Date,
    revokedBy: String,
    revokeReason: String,
    supersededBy: String,
    reissueOf: String,

    email: {
      status: { type: String, enum: ['pending', 'sent', 'failed', 'skipped'], default: 'pending', index: true },
      attempts: { type: Number, default: 0 },
      lastError: String,
      sentAt: Date,
      nextRetryAt: Date,
      deliveries: { type: [EmailDeliverySchema], default: [] },
    },
    verifyCount: { type: Number, default: 0 },
    lastVerifiedAt: Date,
  },
  { timestamps: true, collection: 'fa_certificates' }
);

CertificateSchema.index({ studentId: 1, courseId: 1, status: 1 });

module.exports = mongoose.models.FaCertificate || mongoose.model('FaCertificate', CertificateSchema);
