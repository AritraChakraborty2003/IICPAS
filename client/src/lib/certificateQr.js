/**
 * Adds the signed verification QR to the selected existing certificate artwork.
 * Only the printed static QR is replaced; no other design elements are added.
 *
 * Use inside the existing canvas function, after the name/course/signatures are
 * drawn and BEFORE canvas.toDataURL(...):
 *
 *   import { drawVerificationQr } from '@/lib/certificateQr';
 *   await drawVerificationQr(ctx, { courseId, studentName, courseTitle });
 *
 * If the server cannot issue the QR, the certificate still downloads with the
 * template's original QR, so students are never blocked from downloading.
 */

const QR_BOX_BY_TYPE = {
  course: { x: 1526, y: 76, size: 117 },
  "cca-level-1": { x: 1512, y: 125, size: 117 },
  "cca-level-2": { x: 1444, y: 110, size: 142 },
  "cca-level-1-and-2": { x: 1444, y: 110, size: 142 },
};

// The live site sets the API address WITHOUT "/api" (e.g. https://api.iicpa.in),
// local setups often WITH it. Always end in exactly one "/api", like lib/apiBase.js.
const withApi = (raw) => {
  const b = String(raw || '').trim().replace(/\/+$/, '');
  return /\/api$/i.test(b) ? b : `${b}/api`;
};
const API_BASE = withApi(
  process.env.NEXT_PUBLIC_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_BASE ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api.iicpa.in'
);
const API = API_BASE.replace(/\/+$/, '');
const STUDENT_TOKEN_KEYS = ['token', 'studentToken', 'authToken', 'userToken'];

function studentToken() {
  if (typeof window === 'undefined') return '';
  for (const k of STUDENT_TOKEN_KEYS) {
    const v = window.localStorage.getItem(k);
    if (v) return v.replace(/^"|"$/g, '');
  }
  return '';
}

/** POST /certificates/completion-qr -> { certNo, verifyUrl, qrDataUrl }. */
export async function fetchCertificateQr({ courseId, groupPackageId, studentName, courseTitle }) {
  const token = studentToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}/certificates/completion-qr`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ courseId, groupPackageId, studentName, courseTitle }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const error = new Error(data && data.message ? data.message : `Certificate verification QR request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/** Draws QR + certificate number. Returns the QR info (or null if it kept the template QR). */
export async function drawVerificationQr(ctx, {
  courseId,
  groupPackageId,
  studentName,
  courseTitle,
  certificateType = "course",
}) {
  // Never block a certificate download because of the QR: if the server cannot
  // issue it (not reachable, or its completion rule disagrees), keep the
  // template's original QR and log the reason for the developer.
  let qr;
  let img;
  try {
    qr = await fetchCertificateQr({ courseId, groupPackageId, studentName, courseTitle });
    if (!qr || !qr.qrDataUrl) throw new Error('The certificate verification QR was not returned by the server.');
    img = await loadImage(qr.qrDataUrl);
  } catch (err) {
    // A refusal (e.g. Final Assessment not passed) must block the download;
    // only outages fall back to the template's original QR.
    if (err && (err.status === 403 || err.status === 409)) throw err;
    console.warn('[certificate QR] kept the template QR:', err && err.message ? err.message : err);
    return null;
  }
  const box = QR_BOX_BY_TYPE[certificateType] || QR_BOX_BY_TYPE.course;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(box.x, box.y, box.size, box.size);
  ctx.imageSmoothingEnabled = false; // keep QR modules crisp
  ctx.drawImage(img, box.x, box.y, box.size, box.size);
  ctx.imageSmoothingEnabled = true;
  ctx.restore();
  return qr;
}
