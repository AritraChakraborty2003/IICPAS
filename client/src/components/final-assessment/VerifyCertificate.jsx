'use client';
/**
 * PUBLIC certificate verification. Route: /verify/[certNo]?s=<signature>
 * Shows ONLY what the database says (the QR carries no editable data).
 * Optional: upload the PDF to check it is the unmodified original (SHA-256).
 */
import { useEffect, useState } from 'react';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { verifyCertificate, compareCertificateFile, apiError } from '@/lib/finalAssessment/api';
import styles from './FinalAssessment.module.css';

async function sha256Hex(file) {
  const buf = await file.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function VerifySearch() {
  const router = useRouter();
  const [no, setNo] = useState('');
  return (
    <div className={styles.root}>
      <div className={styles.page}>
        <div className={styles.header}>
          <div className={styles.kicker}>IICPA Private Limited Certificate Verification</div>
          <h1>Verify a certificate</h1>
          <p>Scan the QR code on the certificate, or type the certificate number.</p>
        </div>
        <form
          className={styles.card}
          onSubmit={(e) => {
            e.preventDefault();
            if (no.trim()) router.push(`/verify/${encodeURIComponent(no.trim().toUpperCase())}`);
          }}
        >
          <div className={styles.row}>
            <input className={styles.input} value={no} onChange={(e) => setNo(e.target.value)} placeholder="e.g. IICPA-VAT-2026-000123" aria-label="Certificate number" />
            <button className={`${styles.btn} ${styles.btnPrimary}`} type="submit">
              Verify
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function VerifyCertificate() {
  const { certNo } = useParams();
  const search = useSearchParams();
  const s = search.get('s') || '';
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [fileCheck, setFileCheck] = useState(null);

  useEffect(() => {
    verifyCertificate(decodeURIComponent(certNo), s)
      .then(setData)
      .catch((e) => setErr(apiError(e)));
  }, [certNo, s]);

  async function onFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setFileCheck({ busy: true });
    try {
      let match;
      if (window.crypto && window.crypto.subtle) {
        match = (await sha256Hex(f)) === data.pdfSha256; // computed locally: the file is not uploaded
      } else {
        match = (await compareCertificateFile(data.certNo, f)).match; // fallback: server computes the hash
      }
      setFileCheck({ match, name: f.name });
    } catch (ex) {
      setFileCheck({ error: apiError(ex).message });
    }
  }

  let badge = null;
  let headline = '';
  if (data && data.found) {
    if (data.signature === 'mismatch' || data.status === 'invalid_record') {
      badge = <span className={`${styles.verifyStatus} ${styles.vRevoked}`}>NOT GENUINE</span>;
      headline = data.signature === 'mismatch' ? 'The QR code / link has been altered. Do not trust this copy.' : 'This record failed the integrity check. Contact IICPA Private Limited.';
    } else if (data.status === 'revoked') {
      badge = <span className={`${styles.verifyStatus} ${styles.vRevoked}`}>REVOKED</span>;
      headline = 'This certificate was revoked by IICPA Private Limited.';
    } else if (data.status === 'superseded') {
      badge = <span className={`${styles.verifyStatus} ${styles.vWarn}`}>REPLACED</span>;
      headline = `This certificate was replaced by ${data.supersededBy}.`;
    } else {
      badge = <span className={`${styles.verifyStatus} ${styles.vValid}`}>VALID</span>;
      headline = data.signature === 'valid' ? 'Genuine certificate issued by IICPA Private Limited (QR signature verified).' : 'Certificate found in IICPA Private Limited records. Scan the QR code to also check its signature.';
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.page}>
        <div className={styles.header}>
          <div className={styles.kicker}>IICPA Private Limited Certificate Verification</div>
          <h1>{decodeURIComponent(certNo)}</h1>
          <p>Details below come directly from IICPA Private Limited records, not from the certificate file.</p>
        </div>

        {err ? <div className={`${styles.alert} ${styles.alertError}`}>{err.message}</div> : null}
        {!data && !err ? <p className={styles.muted}>Checking...</p> : null}
        {data && !data.found ? <div className={`${styles.alert} ${styles.alertError}`}>No certificate with this number exists in IICPA Private Limited records.</div> : null}

        {data && data.found ? (
          <div className={styles.card}>
            <div className={styles.row}>
              {badge}
              <span>{headline}</span>
            </div>
            <table className={styles.kv}>
              <tbody>
                <tr><td>Certificate No.</td><td><b>{data.certNo}</b></td></tr>
                <tr><td>Name</td><td><b>{data.studentName}</b></td></tr>
                <tr><td>{data.isPackage ? 'Programme' : 'Course'}</td><td>{data.courseTitle}</td></tr>
                {data.isPackage && data.coursesIncluded && data.coursesIncluded.length ? (
                  <tr><td>Courses included</td><td>{data.coursesIncluded.length} courses (course-wise record below)</td></tr>
                ) : null}
                {!data.isPackage && data.courseRecord && data.courseRecord.topics ? (
                  <tr>
                    <td>Course coverage</td>
                    <td>
                      {data.courseRecord.chapters} chapters, {data.courseRecord.topics} topics
                      {data.courseRecord.topicsCompleted != null ? ` \u2013 ${data.courseRecord.topicsCompleted} of ${data.courseRecord.topics} topics completed` : ''}
                    </td>
                  </tr>
                ) : null}
                {data.courseCategory ? <tr><td>Category</td><td>{data.courseCategory}</td></tr> : null}
                {data.courseLevel ? <tr><td>Course level</td><td>{data.courseLevel}</td></tr> : null}
                {data.levelsCleared && data.levelsCleared.length ? (
                  <tr>
                    <td>Exam levels cleared</td>
                    <td>
                      {data.levelsCleared.map((l) => (
                        <div key={l.level}>
                          <b>{`Level ${l.level}`}</b>
                          {l.score != null ? ` \u2013 ${l.score}%` : ''}
                          {l.passedAt ? ` (${new Date(l.passedAt).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' })})` : ''}
                        </div>
                      ))}
                    </td>
                  </tr>
                ) : data.kind === 'completion' ? (
                  <tr><td>Type</td><td>Course completion</td></tr>
                ) : null}
                <tr><td>Date of issue</td><td>{new Date(data.issuedAt).toLocaleDateString('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' })}</td></tr>
                <tr><td>Issued by</td><td>{data.issuer}</td></tr>
                {data.status === 'revoked' ? <tr><td>Revoked on</td><td>{data.revokedAt ? new Date(data.revokedAt).toLocaleDateString('en-IN', { dateStyle: 'long' }) : '-'} {data.revokeReason ? `(${data.revokeReason})` : ''}</td></tr> : null}
              </tbody>
            </table>

            {data.isPackage && Array.isArray(data.courseBreakdown) && data.courseBreakdown.length ? (
              <div style={{ marginTop: 18 }}>
                <b>Course-wise record</b>
                <p className={styles.muted} style={{ margin: '4px 0 8px' }}>
                  Every course in this programme, with the topics completed and the Final Assessment result of this certificate holder.
                </p>
                <div style={{ overflowX: 'auto' }}>
                  <table className={styles.kv} style={{ minWidth: 520 }}>
                    <tbody>
                      <tr style={{ fontWeight: 600, background: '#f2f6fb' }}>
                        <td style={{ width: 'auto', color: '#1f2a3d' }}>#</td>
                        <td style={{ color: '#1f2a3d' }}>Course</td>
                        <td style={{ color: '#1f2a3d' }}>Topics completed</td>
                        <td style={{ color: '#1f2a3d' }}>Final Assessment</td>
                      </tr>
                      {data.courseBreakdown.map((c, i) => (
                        <tr key={c.courseId || i}>
                          <td style={{ width: 'auto' }}>{i + 1}</td>
                          <td>
                            <b>{c.title}</b>
                            <div className={styles.muted} style={{ fontSize: 12 }}>
                              {[c.category, c.level, c.chapters ? `${c.chapters} chapters` : ''].filter(Boolean).join(' \u00b7 ')}
                            </div>
                          </td>
                          <td>{c.topicsCompleted != null ? `${c.topicsCompleted} / ${c.topics}` : `${c.topics} topics`}</td>
                          <td>
                            {c.exam && c.exam.passed ? (
                              <span style={{ color: '#11743b', fontWeight: 600 }}>
                                Passed {"\u2013"} Level {c.exam.level}{c.exam.score != null ? `, ${c.exam.score}%` : ''}
                              </span>
                            ) : c.exam ? (
                              <span className={styles.muted}>Not taken / not passed</span>
                            ) : (
                              <span className={styles.muted}>-</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {/* PDF fingerprint check switched off: students download the portal's own
                certificate design, which is a different file from the emailed exam PDF,
                so a file check would wrongly say NO MATCH. The QR + number are the proof. */}
            {data.pdfSha256 && process.env.NEXT_PUBLIC_FA_FILE_CHECK === 'true' ? (
            <div className={styles.card} style={{ background: '#f7f9fc' }}>
              <b>Check a PDF copy</b>
              <p className={styles.muted} style={{ margin: '4px 0 10px' }}>
                Select the certificate PDF you received. Its fingerprint is compared with the original issued by IICPA. Any edit (name, score, date) changes the fingerprint.
              </p>
              <input type="file" accept="application/pdf,.pdf" onChange={onFile} />
              {fileCheck && fileCheck.busy ? <p className={styles.muted}>Checking file...</p> : null}
              {fileCheck && fileCheck.match === true ? <div className={`${styles.alert} ${styles.alertOk}`}>MATCH: &quot;{fileCheck.name}&quot; is the original, unmodified certificate.</div> : null}
              {fileCheck && fileCheck.match === false ? <div className={`${styles.alert} ${styles.alertError}`}>NO MATCH: &quot;{fileCheck.name}&quot; is not the original file issued by IICPA (edited, re-saved or a different certificate). Trust only the details shown above.</div> : null}
              {fileCheck && fileCheck.error ? <div className={`${styles.alert} ${styles.alertError}`}>{fileCheck.error}</div> : null}
            </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
