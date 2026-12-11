'use strict';

function getCertificateType(courseTitle = '') {
  const title = String(courseTitle).toLowerCase();
  if (!/\bcca\b|certified corporate accountant/.test(title)) return 'course';

  const hasLevelOne = /\blevel[\s-]*(?:1|i|one)\b|\bl[\s-]*1\b/.test(title);
  const hasLevelTwo =
    /\blevel[\s-]*(?:2|ii|two)\b|\bl[\s-]*2\b/.test(title) ||
    (hasLevelOne &&
      /(?:&|and)\s*(?:(?:level[\s-]*)?(?:2|ii|two)|l[\s-]*2)\b/.test(title));

  if (hasLevelOne && hasLevelTwo) return 'cca-level-1-and-2';
  if (hasLevelOne) return 'cca-level-1';
  if (hasLevelTwo) return 'cca-level-2';
  return 'course';
}

module.exports = { getCertificateType };
