'use client';
/**
 * Optional stand-alone admin page body: all certificates with search and filters.
 * e.g. app/admin-dashboard/certificates/page.jsx -> export default function P(){ return <CertificatesAdminList/> }
 */
import { useEffect, useState } from 'react';
import { adminListCertificates, apiError } from '@/lib/finalAssessment/api';
import { CertificateCell } from './CertificateColumn';
import styles from './AdminCertificates.module.css';

export default function CertificatesAdminList({ courseId }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [emailStatus, setEmailStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, limit: 50 });
  const [err, setErr] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      adminListCertificates({ q: q || undefined, status: status || undefined, emailStatus: emailStatus || undefined, courseId, page })
        .then((d) => {
          setData(d);
          setErr(null);
        })
        .catch((e) => setErr(apiError(e).message));
    }, 250);
    return () => clearTimeout(t);
  }, [q, status, emailStatus, page, courseId, tick]);

  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <input className={styles.input} placeholder="Search name, email or certificate no." value={q} onChange={(e) => { setPage(1); setQ(e.target.value); }} />
        <select className={styles.select} value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
          <option value="">All statuses</option>
          <option value="valid">Valid</option>
          <option value="revoked">Revoked</option>
          <option value="superseded">Replaced</option>
        </select>
        <select className={styles.select} value={emailStatus} onChange={(e) => { setPage(1); setEmailStatus(e.target.value); }}>
          <option value="">Any email status</option>
          <option value="sent">Email sent</option>
          <option value="failed">Email failed</option>
          <option value="pending">Email pending</option>
        </select>
        <span>{data.total} certificate(s)</span>
      </div>
      {err ? <p style={{ color: '#c62828' }}>{err}</p> : null}
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Student</th>
            <th>Course</th>
            <th>Certificate</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((c) => (
            <tr key={c.certNo}>
              <td>
                <b>{c.studentName}</b>
                <div style={{ fontSize: 12, color: '#5a6b85' }}>{c.studentEmail}</div>
              </td>
              <td>{c.courseTitle}</td>
              <td>
                <CertificateCell certs={[c]} onChanged={() => setTick((t) => t + 1)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={styles.pager}>
        <button type="button" className={styles.btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button type="button" className={styles.btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
