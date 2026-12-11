/**
 * Loads env vars for the scripts: first finalAssessment/.env (if present),
 * then the main backend .env one level up. Existing values are never overridden.
 */
'use strict';
const path = require('path');
const fs = require('fs');

for (const p of [path.join(__dirname, '..', '.env'), path.join(__dirname, '..', '..', '.env')]) {
  if (fs.existsSync(p)) require('dotenv').config({ path: p }); // eslint-disable-line global-require
}
