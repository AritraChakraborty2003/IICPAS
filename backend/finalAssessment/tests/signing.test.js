'use strict';
const { signCertificate, verifySignature, buildVerifyUrl, canonicalPayload } = require('../services/signing');

const SECRET = 'test-secret-test-secret-test-secret-1234';
const fields = { certNo: 'IICPA-VAT-2026-000123', studentId: 'stu1', courseId: 'course1', issuedAt: new Date('2026-12-10T10:00:00Z'), score: 87 };

describe('certificate signing', () => {
  test('valid signature verifies', () => {
    const s = signCertificate(fields, SECRET);
    expect(verifySignature(fields, s, SECRET)).toBe(true);
  });

  test('any changed field breaks the signature', () => {
    const s = signCertificate(fields, SECRET);
    expect(verifySignature({ ...fields, score: 97 }, s, SECRET)).toBe(false);
    expect(verifySignature({ ...fields, certNo: 'IICPA-VAT-2026-000124' }, s, SECRET)).toBe(false);
    expect(verifySignature({ ...fields, issuedAt: new Date('2026-12-11T10:00:00Z') }, s, SECRET)).toBe(false);
    expect(verifySignature(fields, s, `${SECRET}x`)).toBe(false);
  });

  test('tampered / empty signature fails without throwing', () => {
    const s = signCertificate(fields, SECRET);
    expect(verifySignature(fields, `${s.slice(0, -1)}A`, SECRET)).toBe(s.endsWith('A'));
    expect(verifySignature(fields, '', SECRET)).toBe(false);
    expect(verifySignature(fields, 'short', SECRET)).toBe(false);
  });

  test('short secret is refused', () => {
    expect(() => signCertificate(fields, 'short')).toThrow(/CERT_SIGNING_SECRET/);
  });

  test('canonical payload format is stable', () => {
    expect(canonicalPayload(fields)).toBe('IICPA-VAT-2026-000123|stu1|course1|2026-12-10T10:00:00.000Z|87');
  });

  test('verify URL carries only certNo + signature', () => {
    const url = buildVerifyUrl('https://www.iicpa.in/', '/verify', fields.certNo, 'abc_-');
    expect(url).toBe('https://www.iicpa.in/verify/IICPA-VAT-2026-000123?s=abc_-');
  });
});
