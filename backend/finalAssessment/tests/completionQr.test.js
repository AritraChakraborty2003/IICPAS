/* Completion-certificate QR: issue, reuse, verify, tamper, revoke. No database (in-memory stub). */
process.env.CERT_SIGNING_SECRET = process.env.CERT_SIGNING_SECRET || 'test-secret-test-secret-test-secret-1234';

const mockRows = [];
const mockMatch = (q) => (r) => Object.entries(q).every(([k, v]) => r[k] === v);
jest.mock('../models/CompletionCertificate', () => ({
  findOne: (q) => ({ lean: async () => mockRows.find(mockMatch(q)) || null }),
  create: async (row) => {
    if (mockRows.some((r) => r.studentId === row.studentId && r.courseId === row.courseId)) throw Object.assign(new Error('dup'), { code: 11000 });
    const doc = { _id: String(mockRows.length + 1), status: 'valid', verifyCount: 0, ...row };
    mockRows.push(doc);
    return { toObject: () => ({ ...doc }) };
  },
  updateOne: async (q, u) => {
    const r = mockRows.find(mockMatch(Object.fromEntries(Object.entries(q).filter(([k]) => k !== '_id'))));
    if (!r) return { modifiedCount: 0 };
    Object.assign(r, u.$set || {});
    if (u.$inc) r.verifyCount += u.$inc.verifyCount;
    return { modifiedCount: 1 };
  },
}));
let mockSeq = 0;
jest.mock('../models/Counter', () => ({ next: async () => ++mockSeq }));

const svc = require('../services/completionQrService');

const COURSE = '6a3f7871aeca25bb17a4fd1e';
const base = { studentId: 'stu1', courseId: COURSE, studentName: 'Asha Verma', courseTitle: 'UAE VAT Certification Course' };

test('issues a signed number and a QR image', async () => {
  const r = await svc.issueOrGet(base);
  expect(r.certNo).toMatch(/^IICPA-VAT-\d{4}-000001$/);
  expect(r.verifyUrl).toMatch(/^https:\/\/www\.iicpa\.in\/verify\/IICPA-VAT-\d{4}-000001\?s=[\w-]{43}$/);
  expect(r.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
});

test('re-download reuses the same number', async () => {
  const a = await svc.issueOrGet(base);
  const b = await svc.issueOrGet({ ...base, studentName: 'Someone Else' });
  expect(b.certNo).toBe(a.certNo);
  expect(b.studentName).toBe('Asha Verma');
  expect(mockRows).toHaveLength(1);
});

test('verify: valid, mismatch, not provided, not found', async () => {
  const { certNo, verifyUrl } = await svc.issueOrGet(base);
  const s = new URL(verifyUrl).searchParams.get('s');
  expect((await svc.verify(certNo, s)).signature).toBe('valid');
  expect((await svc.verify(certNo, s.slice(0, -1) + (s.endsWith('A') ? 'B' : 'A'))).signature).toBe('mismatch');
  const v = await svc.verify(certNo, '');
  expect(v).toMatchObject({ found: true, kind: 'completion', signature: 'not_provided', status: 'valid', studentName: 'Asha Verma' });
  expect(await svc.verify('IICPA-VAT-2026-999999', s)).toEqual({ found: false });
});

test('an edited DB row is reported as invalid_record', async () => {
  const { certNo } = await svc.issueOrGet(base);
  mockRows[0].courseId = '000000000000000000000000';
  expect((await svc.verify(certNo, '')).status).toBe('invalid_record');
  mockRows[0].courseId = COURSE;
});

test('revoke: verify shows revoked and no new QR is served', async () => {
  const { certNo } = await svc.issueOrGet(base);
  expect(await svc.revoke(certNo, 'QA test')).toEqual({ revoked: true });
  expect(await svc.verify(certNo, '')).toMatchObject({ status: 'revoked', revokeReason: 'QA test' });
  await expect(svc.issueOrGet(base)).rejects.toMatchObject({ status: 410, code: 'REVOKED' });
});
