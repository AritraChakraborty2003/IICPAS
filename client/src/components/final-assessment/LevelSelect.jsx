'use client';
/**
 * Exam lobby: course pre-selected, student picks Level 1 / 2 / 3, reads the
 * rules, confirms, starts. Route: /assessment/[courseId]
 */
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Swal from 'sweetalert2';
import { getEligibility, startAttempt, apiError } from '@/lib/finalAssessment/api';
import { invalidateEligibility } from '@/lib/finalAssessment/useEligibility';
import styles from './FinalAssessment.module.css';

const LEVEL_TEXT = {
  1: 'Core concepts and everyday practice. Best first attempt.',
  2: 'Balanced paper: concepts plus applied, practical questions.',
  3: 'Advanced: more calculations, deadlines and scenario questions. Tough but fair.',
};

const when = (d) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export default function LevelSelect() {
  const { courseId } = useParams();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [level, setLevel] = useState(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getEligibility(courseId)
      .then((d) => {
        setData(d);
        const first = (d.levels || []).find((l) => l.canStart);
        if (first) setLevel(first.level);
      })
      .catch((e) => setErr(apiError(e)));
  }, [courseId]);

  async function start() {
    if (!level || !agree) return;
    const ok = await Swal.fire({
      title: `Start Level ${level}?`,
      html: `${data.rules.questions} questions, ${data.rules.durationMinutes} minutes.<br>The timer starts now and does not pause.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Start the exam',
      confirmButtonColor: '#137a3e',
    });
    if (!ok.isConfirmed) return;
    setBusy(true);
    try {
      const r = await startAttempt(courseId, level);
      invalidateEligibility(courseId);
      router.push(`/assessment/${courseId}/exam/${r.attempt.attemptId}`);
    } catch (e) {
      const ae = apiError(e);
      setBusy(false);
      if (ae.code === 'ACTIVE_ATTEMPT' && ae.data && ae.data.attemptId) {
        const go = await Swal.fire({ title: 'Exam already running', text: ae.message, icon: 'info', confirmButtonText: 'Resume it' });
        if (go.isConfirmed) router.push(`/assessment/${courseId}/exam/${ae.data.attemptId}`);
        return;
      }
      Swal.fire({ title: 'Cannot start', text: ae.message, icon: 'error' });
    }
  }

  if (err) {
    return (
      <div className={styles.root}>
        <div className={styles.page}>
          <div className={`${styles.alert} ${styles.alertError}`}>{err.status === 401 ? 'Please log in to take the Final Assessment.' : err.message}</div>
        </div>
      </div>
    );
  }
  if (!data) return <div className={styles.root}><div className={styles.page}><p className={styles.muted}>Loading...</p></div></div>;

  return (
    <div className={styles.root}>
      <div className={styles.page}>
        <div className={styles.header}>
          <div className={styles.kicker}>Final Assessment</div>
          <h1>{data.courseTitle}</h1>
          <p>
            {data.rules.questions} questions &middot; {data.rules.durationMinutes} minutes &middot; pass mark {data.rules.passPercent}% &middot; certificate with QR verification
          </p>
        </div>

        {!data.eligible ? (
          <div className={`${styles.alert} ${styles.alertWarn}`}>
            <b>Not unlocked yet.</b> Complete the whole course first ({data.completionPercent || 0}% done).
            {data.missing && data.missing.length ? <div>Pending: {data.missing.join(', ')}</div> : null}
          </div>
        ) : (
          <>
            {data.activeAttempt ? (
              <div className={`${styles.alert} ${styles.alertInfo}`}>
                A Level {data.activeAttempt.level} attempt is running.{' '}
                <Link href={`/assessment/${courseId}/exam/${data.activeAttempt.attemptId}`}>
                  <b>Resume now</b>
                </Link>{' '}
                (the timer has not stopped).
              </div>
            ) : null}
            {data.certificate ? (
              <div className={`${styles.alert} ${styles.alertOk}`}>
                Certificate issued: <b>{data.certificate.certNo}</b> ({data.certificate.levelName}, {data.certificate.score}%).{' '}
                <a href={data.certificate.verifyUrl} target="_blank" rel="noreferrer">
                  Verify
                </a>
                . Passing a higher level issues an upgraded certificate.
              </div>
            ) : null}

            <div className={styles.levels}>
              {data.levels.map((l) => {
                return (
                  <button
                    type="button"
                    key={l.level}
                    className={`${styles.level} ${level === l.level ? styles.levelSelected : ''}`}
                    disabled={!l.canStart}
                    onClick={() => setLevel(l.level)}
                    aria-pressed={level === l.level}
                  >
                    <div className={styles.levelTitle}>{l.label}</div>
                    <div className={styles.muted} style={{ fontSize: 13, marginTop: 4 }}>{LEVEL_TEXT[l.level]}</div>
                    <div>
                      <span className={styles.chip}>
                        Attempts left: {l.attemptsLeft} of {l.maxAttempts}
                      </span>
                      {l.bestPercent !== null ? <span className={styles.chip}>Best: {l.bestPercent}%</span> : null}
                      {l.passed ? <span className={`${styles.chip} ${styles.chipOk}`}>Passed</span> : null}
                      {l.blockedReason === 'cooldown' ? <span className={`${styles.chip} ${styles.chipWarn}`}>Next try after {when(l.cooldownUntil)}</span> : null}
                      {l.blockedReason === 'no_attempts_left' ? <span className={`${styles.chip} ${styles.chipWarn}`}>No attempts left</span> : null}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className={styles.card}>
              <b>Before you start</b>
              <table className={styles.rules}>
                <tbody>
                  <tr><td>1</td><td>{data.rules.questions} questions, {data.rules.durationMinutes} minutes. The clock runs on the server and does not pause if you close the tab.</td></tr>
                  <tr><td>2</td><td>At 00:00 the paper is submitted automatically with the answers you have saved.</td></tr>
                  <tr><td>3</td><td>An answer is saved only when you click <b>Save &amp; Next</b> or <b>Mark for Review &amp; Next</b>.</td></tr>
                  <tr><td>4</td><td>You can move to any question from the palette and change answers until you submit.</td></tr>
                  <tr><td>5</td><td>Pass mark: {data.rules.passPercent}%. {data.rules.negativeMarkPerWrong ? `Each wrong answer deducts ${data.rules.negativeMarkPerWrong} mark.` : 'No negative marking.'}</td></tr>
                  <tr><td>6</td><td>Stay on this tab in full screen. Tab switches, copy and right-click attempts are recorded.</td></tr>
                  <tr><td>7</td><td>On passing, your certificate (with a QR code for verification) is generated at once and emailed to you.</td></tr>
                </tbody>
              </table>
              <label className={styles.row} style={{ marginTop: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>I have read the instructions and I am ready.</span>
              </label>
              <div className={styles.row} style={{ marginTop: 14 }}>
                <Link href="/" className={`${styles.btn} ${styles.btnGhost}`} onClick={(e) => { e.preventDefault(); router.back(); }}>
                  Back to course
                </Link>
                <span className={styles.spacer} />
                <button type="button" className={`${styles.btn} ${styles.btnSuccess}`} disabled={!level || !agree || busy} onClick={start}>
                  {busy ? 'Preparing your paper...' : `Start Level ${level || ''}`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
