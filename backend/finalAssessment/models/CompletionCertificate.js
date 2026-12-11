/**
 * CompletionCertificate: one row per student + course for the EXISTING
 * course-completion certificate (drawn in the browser on the selected official artwork).
 * Only the QR code is added to that certificate; this row is what the QR verifies.
 */
'use strict';
const mongoose = require('mongoose');

const { Schema } = mongoose;

const CompletionCertificateSchema = new Schema(
  {
    certNo: { type: String, required: true, unique: true }, // IICPA-VAT-2026-000123
    studentId: { type: String, required: true },
    courseId: { type: String, required: true },
    studentName: { type: String, required: true }, // snapshot printed on the certificate
    courseTitle: { type: String, required: true },
    issuedAt: { type: Date, required: true }, // part of the signature
    signature: { type: String, required: true }, // base64url HMAC-SHA256
    status: { type: String, enum: ['valid', 'revoked'], default: 'valid', index: true },
    revokedAt: Date,
    revokeReason: String,
    verifyCount: { type: Number, default: 0 },
    lastVerifiedAt: Date,
  },
  { timestamps: true, collection: 'fa_completion_certificates' }
);

// one certificate number per student per course: re-downloading reuses it
CompletionCertificateSchema.index({ studentId: 1, courseId: 1 }, { unique: true });

module.exports =
  mongoose.models.FaCompletionCertificate || mongoose.model('FaCompletionCertificate', CompletionCertificateSchema);
