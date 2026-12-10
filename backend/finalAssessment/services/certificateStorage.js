/**
 * Stores / loads generated certificate PDFs.
 * 'mongo' (default): fa_certificate_files collection. 'disk': CERT_STORAGE_DIR.
 * TODO(dev): for cdn.iicpa.in (S3/Spaces), add a 'custom' branch here.
 */
'use strict';
const fs = require('fs/promises');
const path = require('path');
const config = require('../config/finalAssessment.config');
const CertificateFile = require('../models/CertificateFile');

const safeName = (certNo) => String(certNo).replace(/[^A-Za-z0-9_-]/g, '_');

async function savePdf(certNo, bytes, sha256) {
  const mode = config.certificate.storage;
  if (mode === 'disk') {
    await fs.mkdir(config.certificate.storageDir, { recursive: true });
    const file = path.join(config.certificate.storageDir, `${safeName(certNo)}.pdf`);
    await fs.writeFile(file, bytes, { flag: 'wx' }).catch(async (e) => {
      if (e.code !== 'EEXIST') throw e;
      await fs.writeFile(file, bytes);
    });
    return { storage: 'disk', storageRef: file };
  }
  await CertificateFile.updateOne(
    { certNo },
    { $set: { data: Buffer.from(bytes), sha256, contentType: 'application/pdf' } },
    { upsert: true }
  );
  return { storage: 'mongo', storageRef: certNo };
}

async function loadPdf(cert) {
  if (cert.storage === 'disk') return fs.readFile(cert.storageRef);
  const f = await CertificateFile.findOne({ certNo: cert.certNo }).lean();
  if (!f) throw new Error(`PDF not found for ${cert.certNo}`);
  return Buffer.from(f.data.buffer || f.data);
}

module.exports = { savePdf, loadPdf };
