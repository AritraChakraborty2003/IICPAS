/* One certificate per student per course: passing a higher level adds it to the same certificate. */
process.env.CERT_SIGNING_SECRET = process.env.CERT_SIGNING_SECRET || 'test-secret-test-secret-test-secret-1234';

const mockCerts = [];
jest.mock('../models/Certificate', () => {
  const find = (q) => mockCerts.find((c) => Object.entries(q).every(([k, v]) => c[k] === v)) || null;
  return {
    findOne: (q) => {
      const hit = find(q);
      const chain = { sort: () => chain, lean: async () => (hit ? { ...hit } : null), then: (r, j) => Promise.resolve(hit).then(r, j) };
      return chain;
    },
    updateOne: async (q, u) => {
      const c = mockCerts.find((x) => x._id === q._id);
      Object.assign(c, u.$set);
      return { modifiedCount: 1 };
    },
    findById: async (id) => mockCerts.find((x) => x._id === id),
  };
});
jest.mock('../services/mailer', () => ({ sendCertificateEmail: async () => {} }));

const svc = require('../services/certificateService');

const base = {
  _id: 'c1', certNo: 'IICPA-AAAF-2026-000001', studentId: 's1', courseId: 'k1', status: 'valid',
  level: 1, levelName: 'Level 1 - Foundation', score: 93, issuedAt: new Date('2026-12-10T10:00:00Z'), attemptId: 'a1', signature: 'sig',
};
const attempt = (id, level, percent) => ({ _id: id, studentId: 's1', courseId: 'k1', level, courseTitle: 'X', result: { passed: true, percent } });

beforeEach(() => {
  mockCerts.length = 0;
  mockCerts.push({ ...base });
});

test('passing Level 2 and Level 3 keeps the SAME certificate number and lists all levels', async () => {
  const c2 = await svc.issueForAttempt(attempt('a2', 2, 85.4));
  const c3 = await svc.issueForAttempt(attempt('a3', 3, 71));
  expect(c2.certNo).toBe('IICPA-AAAF-2026-000001');
  expect(c3.certNo).toBe('IICPA-AAAF-2026-000001');
  expect(mockCerts).toHaveLength(1);
  const c = mockCerts[0];
  expect(c.levelsCleared.map((l) => [l.level, l.score])).toEqual([[1, 93], [2, 85], [3, 71]]);
  expect(c.level).toBe(3);
  expect(c.levelName).toBe('Level 3');
  expect(c.score).toBe(93); // signed field unchanged -> the QR keeps verifying
  expect(c.signature).toBe('sig');
});

test('passing the same level again changes nothing', async () => {
  await svc.issueForAttempt(attempt('a2', 2, 80));
  await svc.issueForAttempt(attempt('a2b', 2, 99));
  expect(mockCerts[0].levelsCleared.filter((l) => l.level === 2)).toHaveLength(1);
  expect(mockCerts[0].levelsCleared.find((l) => l.level === 2).score).toBe(80);
});

test('verify lists the levels with plain names (no "Foundation")', async () => {
  await svc.issueForAttempt(attempt('a2', 2, 85));
  const v = await svc.verify('IICPA-AAAF-2026-000001', '');
  expect(v.levelsCleared.map((l) => l.levelName)).toEqual(['Level 1', 'Level 2']);
});
