/* Final Assessment rule for the certificate QR: exam must be passed first. No database (in-memory stubs). */
process.env.CERT_SIGNING_SECRET = process.env.CERT_SIGNING_SECRET || 'test-secret-test-secret-test-secret-1234';
process.env.JWT_SECRET = 'jwt-test';

const mockDb = { completion: [], examCerts: [], attempts: [] };
const mockMatch = (q) => (r) => Object.entries(q).every(([k, v]) => {
  if (k === 'result.passed') return r.result && r.result.passed === v;
  if (v && typeof v === 'object' && '$ne' in v) return r[k] !== v.$ne;
  return r[k] === v;
});
const mockLean = (v) => ({ lean: async () => v, sort() { return this; }, select() { return this; } });

jest.mock('../models/CompletionCertificate', () => ({
  findOne: (q) => mockLean(mockDb.completion.find(mockMatch(q)) || null),
  create: async (row) => {
    const doc = { _id: String(mockDb.completion.length + 1), status: 'valid', ...row };
    mockDb.completion.push(doc);
    return { toObject: () => ({ ...doc }) };
  },
  updateOne: async () => ({ modifiedCount: 1 }),
}));
jest.mock('../models/Certificate', () => ({
  findOne: (q) => mockLean(mockDb.examCerts.find(mockMatch(q)) || null),
}));
jest.mock('../models/ExamAttempt', () => ({
  exists: async (q) => (mockDb.attempts.find(mockMatch(q)) ? { _id: 'a1' } : null),
}));
let mockSeq = 0;
jest.mock('../models/Counter', () => ({ next: async () => ++mockSeq }));
jest.mock('../services/completionService', () => ({
  checkCompletion: async () => ({ complete: true, course: { title: 'UAE VAT Certification Course' } }),
}));

const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config/finalAssessment.config');

config.getStudentProfile = async () => ({ name: 'Asha Verma' });
const { mountCertificateQr } = require('../routes');

const STUDENT = '64b000000000000000000001';
const COURSE = '6a3f7871aeca25bb17a4fd1e';
let server;
let base;
const auth = { Authorization: `Bearer ${jwt.sign({ id: STUDENT }, 'jwt-test')}`, 'Content-Type': 'application/json' };
const qr = () => fetch(`${base}/completion-qr`, { method: 'POST', headers: auth, body: JSON.stringify({ courseId: COURSE }) });

beforeAll((done) => {
  const app = express();
  mountCertificateQr(app);
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${server.address().port}/api/certificates`;
    done();
  });
});
afterAll((done) => { server.closeAllConnections(); server.close(() => done()); });
beforeEach(() => {
  mockDb.completion.length = 0;
  mockDb.examCerts.length = 0;
  mockDb.attempts.length = 0;
});

test('exam not passed: no QR, clear message, status says locked', async () => {
  const r = await qr();
  expect(r.status).toBe(403);
  expect((await r.json()).code).toBe('EXAM_NOT_PASSED');
  const s = await (await fetch(`${base}/unlock-status?courseIds=${COURSE}`, { headers: auth })).json();
  expect(s[COURSE]).toEqual({ unlocked: false, source: null, level: null, levelName: null });
});

test('exam passed: QR reuses the exam certificate number', async () => {
  mockDb.attempts.push({ studentId: STUDENT, courseId: COURSE, result: { passed: true } });
  mockDb.examCerts.push({
    certNo: 'IICPA-VAT-2026-000042', studentId: STUDENT, courseId: COURSE, status: 'valid',
    studentName: 'Asha Verma', issuedAt: new Date(), signature: 'sigsig', level: 2, levelName: 'Level 2 - Practitioner',
  });
  const r = await qr();
  expect(r.status).toBe(200);
  const j = await r.json();
  expect(j.certNo).toBe('IICPA-VAT-2026-000042');
  expect(j.verifyUrl).toContain('/verify/IICPA-VAT-2026-000042?s=sigsig');
  expect(j.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
  expect(mockDb.completion).toHaveLength(0); // no second number created
  const s = await (await fetch(`${base}/unlock-status?courseIds=${COURSE}`, { headers: auth })).json();
  expect(s[COURSE]).toEqual({ unlocked: true, source: 'exam', level: 2, levelName: 'Level 2' });
});

test('passed but certificate still being issued: 409, try again', async () => {
  mockDb.attempts.push({ studentId: STUDENT, courseId: COURSE, result: { passed: true } });
  const r = await qr();
  expect(r.status).toBe(409);
  expect((await r.json()).code).toBe('CERT_PENDING');
});

test('failed attempt only: still locked', async () => {
  mockDb.attempts.push({ studentId: STUDENT, courseId: COURSE, result: { passed: false } });
  expect((await qr()).status).toBe(403);
});

test('student who already had a QR certificate keeps it (no exam needed)', async () => {
  mockDb.completion.push({
    _id: 'c1', certNo: 'IICPA-VAT-2026-000007', studentId: STUDENT, courseId: COURSE, status: 'valid',
    studentName: 'Asha Verma', courseTitle: 'UAE VAT Certification Course', issuedAt: new Date(), signature: 'abc',
  });
  const r = await qr();
  expect(r.status).toBe(200);
  expect((await r.json()).certNo).toBe('IICPA-VAT-2026-000007');
  const s = await (await fetch(`${base}/unlock-status?courseIds=${COURSE}`, { headers: auth })).json();
  expect(s[COURSE]).toEqual({ unlocked: true, source: 'existing', level: null, levelName: null });
});

test('status endpoint needs login and ignores bad ids', async () => {
  expect((await fetch(`${base}/unlock-status?courseIds=${COURSE}`)).status).toBe(401);
  const s = await (await fetch(`${base}/unlock-status?courseIds=bad,${COURSE}`, { headers: auth })).json();
  expect(Object.keys(s)).toEqual([COURSE]);
});
