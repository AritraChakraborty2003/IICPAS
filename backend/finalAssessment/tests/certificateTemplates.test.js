const { getCertificateType } = require('../services/certificateTemplates');

test.each([
  ['Certified Corporate Accountant (CCA Level-I)', 'cca-level-1'],
  ['Certified Corporate Accountant (CCA Level-II)', 'cca-level-2'],
  ['Certified Corporate Accountant (CCA Level-I & II)', 'cca-level-1-and-2'],
  ['CCA Level 1 & 2', 'cca-level-1-and-2'],
  ['CCA L1 and L2', 'cca-level-1-and-2'],
  ['CCA Level One', 'cca-level-1'],
  ['Payroll and HR Certification Course', 'course'],
])('maps %s to the correct certificate artwork', (title, expected) => {
  expect(getCertificateType(title)).toBe(expected);
});
