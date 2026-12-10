'use client';
/**
 * Manage Students -> "Certificate" column.
 *
 * Usage inside your existing students table (one request per page of students):
 *
 *   import { useCertificatesForStudents, CertificateCell, CertificateFilter, filterByCertificate } from '@/components/admin/CertificateColumn';
 *
 *   const ids = students.map((s) => s._id);
 *   const { map, reload } = useCertificatesForStudents(ids);           // optional 2nd arg: courseId
 *   const [certFilter, setCertFilter] = useState('all');
 *   const visible = filterByCertificate(students, map, certFilter);    // 'all' | 'issued' | 'not_issued' | 'revoked'
 *
 *   <th>Certificate <CertificateFilter value={certFilter} onChange={setCertFilter} /></th>
 *   ...
 *   <td><CertificateCell certs={map[s._id]} onChanged={reload} /></td>
 *
 * NOTE: if your table is paginated on the server, the filter above only
 * filters the current page. For a server-side filter use
 * GET /api/admin/final-assessment/students-with-certificate?courseId= (returns
 * studentIds) and pass them to your students query as { _id: { $in / $nin } }.
 */
import { useCallback, useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import { adminCertificatesByStudents, adminResend, adminRevoke, adminReissue, downloadCertificate, apiError } from '@/lib/finalAssessment/api';
import styles from './AdminCertificates.module.css';

export function useCertificatesForStudents(studentIds, courseId) {
  const key = (studentIds || []).join(',');
  const [map, setMap] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const reload = useCallback(() => {
    if (!key) return Promise.resolve();
    setLoading(true);
    setError(null);
    const ids = key.split(',');
    const chunks = [];
    for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
    return Promise.all(chunks.map((chunk) => adminCertificatesByStudents(chunk, courseId)))
      .then((results) => setMap(Object.assign({}, ...results)))
      .catch((requestError) => {
        console.error('Failed to load student certificates:', requestError);
        setError(requestError);
      })
      .finally(() => setLoading(false));
  }, [key, courseId]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { map, loading, reload, error };
}

export function filterByCertificate(students, map, filter, idKey = '_id') {
  if (!filter || filter === 'all') return students;
  return students.filter((s) => {
    const list = map[String(s[idKey])] || [];
    const valid = list.some((c) => c.status === 'valid');
    if (filter === 'issued') return valid;
    if (filter === 'not_issued') return !valid;
    if (filter === 'revoked') return list.some((c) => c.status === 'revoked');
    return true;
  });
}

export function CertificateFilter({ value, onChange }) {
  return (
    <select className={styles.select} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Filter by certificate">
      <option value="all">All</option>
      <option value="issued">Issued</option>
      <option value="not_issued">Not issued</option>
      <option value="revoked">Revoked</option>
    </select>
  );
}

const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export function CertificateCell({ certs, onChanged }) {
  if (!certs || !certs.length) return <span className={`${styles.cell} ${styles.none}`}>Not issued</span>;
  return (
    <div className={styles.cell}>
      {certs.map((c) => (
        <CertRow key={c.certNo} c={c} onChanged={onChanged} />
      ))}
    </div>
  );
}

function CertRow({ c, onChanged }) {
  const act = async (fn, okMsg) => {
    try {
      await fn();
      Swal.fire({ toast: true, position: 'top-end', timer: 2500, showConfirmButton: false, icon: 'success', title: okMsg });
      if (onChanged) onChanged();
    } catch (e) {
      Swal.fire({ icon: 'error', title: 'Failed', text: apiError(e).message });
    }
  };
  const revoke = async () => {
    const r = await Swal.fire({ title: `Revoke ${c.certNo}?`, input: 'text', inputLabel: 'Reason (shown on the verification page)', inputValidator: (v) => (!v ? 'Reason is required' : null), showCancelButton: true, confirmButtonColor: '#8b1e2d', confirmButtonText: 'Revoke' });
    if (r.isConfirmed) act(() => adminRevoke(c.certNo, r.value), 'Certificate revoked');
  };
  const reissue = async () => {
    const r = await Swal.fire({
      title: `Reissue ${c.certNo}?`,
      html: 'A NEW certificate number and PDF are created and emailed. The old one shows as replaced.<br><br>',
      input: 'text',
      inputLabel: 'Corrected name (leave empty to use the profile name)',
      inputValue: c.studentName,
      showCancelButton: true,
      confirmButtonText: 'Reissue',
    });
    if (r.isConfirmed) act(() => adminReissue(c.certNo, { nameOverride: r.value || undefined, reason: 'Admin reissue' }), 'Certificate reissued');
  };
  return (
    <div style={{ marginBottom: 6 }}>
      <span className={c.status === 'valid' ? styles.issued : styles.revoked}>{{ valid: 'Issued', revoked: 'Revoked', superseded: 'Replaced' }[c.status] || c.status}</span> {fmt(c.issuedAt)}
      <div className={styles.certNo}>{c.certNo}</div>
      <div className={styles.mail}>
        L{c.level} &middot; {c.score}% &middot; email: <span className={c.email && c.email.status === 'failed' ? styles.mailFailed : ''}>{(c.email && c.email.status) || '-'}</span>
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.link} onClick={() => downloadCertificate(c.certNo, { asAdmin: true }).catch((e) => Swal.fire('Download failed', apiError(e).message, 'error'))}>
          PDF
        </button>
        <a className={styles.link} href={c.verifyUrl} target="_blank" rel="noreferrer">
          Verify
        </a>
        {c.status === 'valid' ? (
          <>
            <button type="button" className={styles.link} onClick={() => act(() => adminResend(c.certNo), 'Email queued')}>
              Resend email
            </button>
            <button type="button" className={styles.link} onClick={reissue}>
              Reissue
            </button>
            <button type="button" className={`${styles.link} ${styles.danger}`} onClick={revoke}>
              Revoke
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

export default CertificateCell;
