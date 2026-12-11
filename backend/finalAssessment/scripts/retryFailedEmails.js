#!/usr/bin/env node
/**
 * Re-sends certificate emails that failed (or never went out, e.g. server
 * restarted). Run from cron every 15 minutes:
 *   * /15 * * * *  cd /path/to/backend && node scripts/retryFailedEmails.js >> logs/cert-mail.log 2>&1
 *   (remove the space in "* /15"; it is there only to keep this comment valid)
 */
'use strict';
require('./_env');
const mongoose = require('mongoose');
const config = require('../config/finalAssessment.config');
const Certificate = require('../models/Certificate');
const { sendCertificateEmail } = require('../services/mailer');
const { verifyUrlFor } = require('../services/certificateService');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  if (process.env.FA_USE_DEV_MODELS === 'true') require('./_devModels').registerDevModels(); // eslint-disable-line global-require
  const now = new Date();
  const due = await Certificate.find({
    status: 'valid',
    'email.status': { $in: ['failed', 'pending'] },
    'email.attempts': { $lt: config.mail.maxAttempts + 2 }, // the script gets 2 extra tries beyond in-process retries
    createdAt: { $lt: new Date(now.getTime() - 2 * 60000) },
    $or: [{ 'email.nextRetryAt': { $exists: false } }, { 'email.nextRetryAt': null }, { 'email.nextRetryAt': { $lte: now } }],
  })
    .limit(100)
    .lean();
  console.log(`${now.toISOString()} ${due.length} certificate email(s) to retry`);
  for (const c of due) {
    const r = await sendCertificateEmail(c.certNo, 'script', verifyUrlFor(c));
    console.log(`  ${c.certNo} -> ${r.ok ? 'sent' : `failed: ${r.error}`}`);
  }
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
