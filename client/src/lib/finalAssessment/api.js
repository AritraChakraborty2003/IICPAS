/**
 * Final Assessment API client (axios).
 * TODO(dev): if your project already has an axios instance with the student
 * token interceptor (e.g. lib/axios.js), import that instead and delete
 * createClient() below. Only the endpoint functions matter.
 */
import axios from 'axios';

// The live site sets the API address WITHOUT "/api" (e.g. https://api.iicpa.in),
// local setups often WITH it. Always end in exactly one "/api", like lib/apiBase.js.
const withApi = (raw) => {
  const b = String(raw || '').trim().replace(/\/+$/, '');
  return /\/api$/i.test(b) ? b : `${b}/api`;
};
export const API_BASE = withApi(
  process.env.NEXT_PUBLIC_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_BASE ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api.iicpa.in'
);

// TODO(dev): put the localStorage key your student login uses FIRST in this list.
const STUDENT_TOKEN_KEYS = ['token', 'studentToken', 'userToken', 'authToken', 'accessToken'];
const ADMIN_TOKEN_KEYS = ['adminToken'];

function readToken(keys) {
  if (typeof window === 'undefined') return null;
  for (const k of keys) {
    const v = window.localStorage.getItem(k);
    if (v) return v.replace(/^"|"$/g, '');
  }
  return null;
}

function createClient(keys) {
  const c = axios.create({ baseURL: API_BASE, timeout: 20000, withCredentials: true });
  c.interceptors.request.use((cfg) => {
    const t = readToken(keys);
    if (t) cfg.headers.Authorization = `Bearer ${t}`;
    return cfg;
  });
  return c;
}

const student = createClient(STUDENT_TOKEN_KEYS);
const admin = createClient(ADMIN_TOKEN_KEYS);
const publicClient = axios.create({ baseURL: API_BASE, timeout: 20000 });

/** Normalises axios errors into { status, code, message, data }. */
export function apiError(e) {
  const r = e && e.response;
  return {
    status: r ? r.status : 0,
    code: (r && r.data && r.data.code) || (r ? 'HTTP_' + r.status : 'NETWORK'),
    message: (r && r.data && r.data.message) || (r ? 'Request failed' : 'Network problem. Check your internet connection.'),
    data: r ? r.data : null,
  };
}

/* ---------- student ---------- */
export const getEligibility = (courseId) => student.get(`/final-assessment/${courseId}/eligibility`).then((r) => r.data);
export const startAttempt = (courseId, level) => student.post(`/final-assessment/${courseId}/start`, { level }).then((r) => r.data);
export const getAttempt = (attemptId) => student.get(`/final-assessment/attempts/${attemptId}`).then((r) => r.data);
export const saveAnswer = (attemptId, body) => student.put(`/final-assessment/attempts/${attemptId}/answer`, body).then((r) => r.data);
export const markVisited = (attemptId, qIndex) => student.post(`/final-assessment/attempts/${attemptId}/visit`, { qIndex }).then((r) => r.data);
export const logEvent = (attemptId, type, meta) => student.post(`/final-assessment/attempts/${attemptId}/events`, { type, meta }).then((r) => r.data);
export const submitAttempt = (attemptId, body) => student.post(`/final-assessment/attempts/${attemptId}/submit`, body).then((r) => r.data);
export const getResult = (attemptId) => student.get(`/final-assessment/attempts/${attemptId}/result`).then((r) => r.data);
export const myCertificates = () => student.get('/certificates/mine').then((r) => r.data);

/** Downloads a PDF with the auth header and saves it (works for student and admin). */
export async function downloadCertificate(certNo, { asAdmin = false } = {}) {
  const c = asAdmin ? admin : student;
  const url = asAdmin ? `/admin/final-assessment/certificates/${encodeURIComponent(certNo)}/download` : `/certificates/${encodeURIComponent(certNo)}/download`;
  const res = await c.get(url, { responseType: 'blob' });
  const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `${certNo}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
}

/* ---------- public ---------- */
export const verifyCertificate = (certNo, s) =>
  publicClient.get(`/certificates/verify/${encodeURIComponent(certNo)}`, { params: s ? { s } : {} }).then((r) => r.data);
export const compareCertificateFile = (certNo, file) =>
  publicClient.post(`/certificates/verify/${encodeURIComponent(certNo)}/file`, file, { headers: { 'Content-Type': 'application/pdf' } }).then((r) => r.data);

/* ---------- admin ---------- */
export const adminListCertificates = (params) => admin.get('/admin/final-assessment/certificates', { params }).then((r) => r.data);
export const adminCertificatesByStudents = (ids, courseId) =>
  admin.get('/admin/final-assessment/certificates/by-students', { params: { ids: ids.join(','), courseId } }).then((r) => r.data);
export const adminRevoke = (certNo, reason) => admin.post(`/admin/final-assessment/certificates/${encodeURIComponent(certNo)}/revoke`, { reason }).then((r) => r.data);
export const adminReissue = (certNo, body) => admin.post(`/admin/final-assessment/certificates/${encodeURIComponent(certNo)}/reissue`, body).then((r) => r.data);
export const adminResend = (certNo) => admin.post(`/admin/final-assessment/certificates/${encodeURIComponent(certNo)}/resend`).then((r) => r.data);
