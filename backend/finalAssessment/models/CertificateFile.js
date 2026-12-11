/** Stores generated certificate PDF bytes when config.certificate.storage === 'mongo'. */
'use strict';
const mongoose = require('mongoose');

const CertificateFileSchema = new mongoose.Schema(
  {
    certNo: { type: String, required: true, unique: true },
    contentType: { type: String, default: 'application/pdf' },
    data: { type: Buffer, required: true }, // keep templates small: MongoDB document limit is 16 MB
    sha256: String,
  },
  { timestamps: true, collection: 'fa_certificate_files' }
);

module.exports = mongoose.models.FaCertificateFile || mongoose.model('FaCertificateFile', CertificateFileSchema);
