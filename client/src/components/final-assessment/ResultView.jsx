'use client';
/** Result page: score, %, pass/fail, level, time taken, certificate, answer review. */
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Swal from 'sweetalert2';
import { getResult, downloadCertificate, apiError } from '@/lib/finalAssessment/api';
import { invalidateEligibility } from '@/lib/finalAssessment/useEligibility';
import styles from './FinalAssessment.module.css';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const mmss = (s) => (s == null ? '-' : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`);
const REASON = { manual: 'Submitted by you', timer: 'Auto-submitted when time ended', server_expiry: 'Auto-submitted by the server at time-out', tab_switch_limit: 'Auto-submitted: too many tab switches' };

export default function ResultView() {
  const { courseId, attemptId } = useParams();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [showReview, setShowReview] = useState(false);

  useEffect(() => {
    let tries = 0;
    let alive = true;
    const load = () =>
      getResult(attemptId)
        .then((d) => {
          if (!alive) return;
          setData(d);
          invalidateEligibility(courseId);
        })
        .catch((e) => {
          const ae = apiError(e);
          if (ae.code === 'SUBMITTING' && tries < 5) {
            tries += 1;
            setTimeout(load, 1500);
          } else if (ae.code === 'IN_PROGRESS') {
            router.replace(`/assessment/${courseId}/exam/${attemptId}`);
          } else if (alive) setErr(ae);
        });
    load();
    return () => {
      alive = false;
    };
  }, [attemptId, courseId, router]);

  if (err) return <div className={styles.root}><div className={styles.page}><div className={`${styles.alert} ${styles.alertError}`}>{err.message}</div></div></div>;
  if (!data) return <div className={styles.root}><div className={styles.page}><p className={styles.muted}>Calculating your result...</p></div></div>;

  const r = data.result || {};
  const cert = data.certificate;
  const nextLevel = (data.levels || []).find((l) => l.canStart && l.level > data.level);
  const retry = (data.levels || []).find((l) => l.level === data.level);

  async function download() {
    try {
      await downloadCertificate(cert.certNo);
    } catch (e) {
      Swal.fire({ icon: 'error', title: 'Download failed', text: apiError(e).message });
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.page}>
        <div className={styles.header}>
          <div className={styles.kicker}>Final Assessment Result</div>
          <h1>{data.courseTitle}</h1>
          <p>
            {data.levelLabel} &middot; Attempt {data.attemptNo} &middot; {REASON[data.submitReason] || 'Submitted'}
          </p>
        </div>

        <div className={styles.scoreGrid}>
          <div className={styles.stat}>
            <div className={`${styles.statValue} ${r.passed ? styles.pass : styles.fail}`}>{r.passed ? 'PASS' : 'NOT PASSED'}</div>
            <div className={styles.statLabel}>Pass mark {r.passPercent}%</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statValue}>{r.percent}%</div>
            <div className={styles.statLabel}>Percentage</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statValue}>
              {r.score} / {r.maxScore}
            </div>
            <div className={styles.statLabel}>Score</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statValue}>{r.correct}</div>
            <div className={styles.statLabel}>
              Correct &middot; {r.wrong} wrong &middot; {r.unanswered} blank
            </div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statValue} style={{ fontSize: 20 }}>{mmss(r.timeTakenSeconds)}</div>
            <div className={styles.statLabel}>Time taken</div>
          </div>
        </div>

        {r.passed && cert ? (
          <div className={styles.certBox}>
            <div className={styles.kicker} style={{ color: '#8a6d12' }}>Certificate issued</div>
            <h3 style={{ margin: '6px 0' }}>{cert.certNo}</h3>
            <p className={styles.muted} style={{ margin: 0 }}>
              {cert.levelName} &middot; issued {new Date(cert.issuedAt).toLocaleDateString('en-IN', { dateStyle: 'long' })} &middot; email:{' '}
              {cert.emailStatus === 'sent' ? 'sent to your registered email' : cert.emailStatus === 'failed' ? 'delivery failed, we will retry' : 'sending'}
            </p>
            {cert.note ? <p className={styles.muted}>{cert.note}</p> : null}
            <div className={styles.row} style={{ marginTop: 12 }}>
              <button type="button" className={`${styles.btn} ${styles.btnGold}`} onClick={download}>
                Download certificate (PDF)
              </button>
              <a className={`${styles.btn} ${styles.btnGhost}`} href={cert.verifyUrl} target="_blank" rel="noreferrer">
                Open verification page
              </a>
            </div>
          </div>
        ) : null}
        {r.passed && !cert ? <div className={`${styles.alert} ${styles.alertInfo}`}>Your certificate is being generated. Refresh this page in a minute.</div> : null}

        {!r.passed ? (
          <div className={`${styles.alert} ${styles.alertWarn}`}>
            {retry && retry.attemptsLeft > 0
              ? retry.cooldownUntil
                ? `You can try Level ${data.level} again after ${new Date(retry.cooldownUntil).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}. ${retry.attemptsLeft} attempt(s) left.`
                : `You have ${retry.attemptsLeft} attempt(s) left at this level. Revise the chapters below where you lost marks.`
              : 'No attempts left at this level. Please contact IICPA support.'}
          </div>
        ) : null}

        {r.byChapter ? (
          <div className={styles.card}>
            <b>Chapter-wise performance</b>
            <table className={styles.rules}>
              <tbody>
                {Object.entries(r.byChapter).map(([ch, v], i) => (
                  <tr key={ch}>
                    <td>{i + 1}</td>
                    <td>{ch}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {v.correct} / {v.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className={styles.row} style={{ marginTop: 16 }}>
          <Link className={`${styles.btn} ${styles.btnPrimary}`} href={`/assessment/${courseId}`}>
            {nextLevel ? `Try Level ${nextLevel.level}` : 'Back to Final Assessment'}
          </Link>
          {data.review ? (
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={() => setShowReview((v) => !v)}>
              {showReview ? 'Hide answer review' : 'Review answers'}
            </button>
          ) : null}
        </div>

        {showReview && data.review ? (
          <div className={styles.card}>
            {data.review.map((q) => (
              <div key={q.qIndex} className={styles.reviewItem}>
                <div className={styles.muted} style={{ fontSize: 12 }}>
                  Q{q.qIndex + 1} &middot; {q.section}
                </div>
                <div style={{ fontWeight: 600, margin: '4px 0 6px' }}>{q.text}</div>
                {q.options.map((o, i) => {
                  const isCorrect = o.key === q.correctKey;
                  const isMineWrong = o.key === q.selectedKey && !isCorrect;
                  return (
                    <div key={o.key} className={`${styles.reviewOpt} ${isCorrect ? styles.reviewCorrect : ''} ${isMineWrong ? styles.reviewWrong : ''}`}>
                      {LETTERS[i]}. {o.text}
                      {isCorrect ? '  (correct answer)' : ''}
                      {o.key === q.selectedKey ? '  (your answer)' : ''}
                    </div>
                  );
                })}
                {q.selectedKey === null ? <div className={styles.muted} style={{ fontSize: 13 }}>Not answered</div> : null}
                {q.explanation ? <div className={styles.muted} style={{ fontSize: 13, marginTop: 4 }}>Explanation: {q.explanation}</div> : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
