/**
 * One-line integration for your Express app:
 *
 *   const { mountFinalAssessment } = require('./finalAssessment/routes');   // path depends on where you copy the folder
 *   mountFinalAssessment(app);            // after app.use(cors()) and after mongoose.connect(...)
 *
 * Mounts:
 *   /api/final-assessment/...            student exam (auth: student)
 *   /api/certificates/...                verify (PUBLIC) + download (owner/admin)
 *   /api/admin/final-assessment/...      admin (auth: admin)
 */
'use strict';
const config = require('../config/finalAssessment.config');

function mountFinalAssessment(app, { basePath = '/api', startSweeper = true } = {}) {
  if (!config.certificate.signingSecret || config.certificate.signingSecret.length < 32) {
    // Fail loudly at boot rather than issuing unsigned certificates.
    throw new Error('[finalAssessment] CERT_SIGNING_SECRET must be set (32+ random characters). See .env.example');
  }
  app.use(`${basePath}/final-assessment`, require('./finalAssessment.routes')); // eslint-disable-line global-require
  app.use(`${basePath}/certificates`, require('./certificate.routes')); // eslint-disable-line global-require
  app.use(`${basePath}/admin/final-assessment`, require('./adminFinalAssessment.routes')); // eslint-disable-line global-require
  if (startSweeper) require('../services/examService').startExpirySweeper(60000); // eslint-disable-line global-require
  console.log(`[finalAssessment] routes mounted under ${basePath}`);
}

function mountCertificateQr(app, { basePath = '/api' } = {}) {
  if (!config.certificate.signingSecret || config.certificate.signingSecret.length < 32) {
    throw new Error('[finalAssessment] CERT_SIGNING_SECRET must be set (32+ random characters). See .env.example');
  }
  app.use(`${basePath}/certificates`, require('./certificate.routes'));
  console.log(`[finalAssessment] certificate QR routes mounted under ${basePath}/certificates`);
}

module.exports = { mountFinalAssessment, mountCertificateQr };
