'use client';
/**
 * Bank / MBA style online exam screen.
 * Route: /assessment/[courseId]/exam/[attemptId]
 *
 * - Countdown synced to server time; auto-submit at 00:00 (server also enforces).
 * - Palette with 5 statuses; Previous / Save & Next / Mark for Review & Next / Clear Response.
 * - Answer is SAVED only on "Save & Next" or "Mark for Review & Next" (exam convention).
 * - Correct answers are never in the browser before submission (server does not send them).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Swal from 'sweetalert2';
import { getAttempt, saveAnswer, markVisited, logEvent, submitAttempt, apiError } from '@/lib/finalAssessment/api';
import CountdownTimer from './CountdownTimer';
import QuestionPalette, { Legend, SectionSummary, countStatuses } from './QuestionPalette';
import useExamGuards, { enterFullscreen, exitFullscreen } from './useExamGuards';
import styles from './FinalAssessment.module.css';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function toArray(questions, responses) {
  const arr = questions.map((q) => ({ qIndex: q.qIndex, selectedKey: null, markedForReview: false, visited: false }));
  (responses || []).forEach((r) => {
    if (arr[r.qIndex]) arr[r.qIndex] = { ...arr[r.qIndex], ...r };
  });
  return arr;
}

export default function ExamPortal() {
  const { courseId, attemptId } = useParams();
  const router = useRouter();

  const [exam, setExam] = useState(null);
  const [responses, setResponses] = useState([]);
  const [current, setCurrent] = useState(0);
  const [draft, setDraft] = useState(null); // unsaved selection for the current question
  const [offset, setOffset] = useState(0);
  const [gate, setGate] = useState(true);
  const [section, setSection] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const responsesRef = useRef(responses);
  responsesRef.current = responses;

  const goResult = useCallback(() => router.replace(`/assessment/${courseId}/result/${attemptId}`), [router, courseId, attemptId]);

  /* ---------- load ---------- */
  useEffect(() => {
    let alive = true;
    const t0 = Date.now();
    getAttempt(attemptId)
      .then((a) => {
        if (!alive) return;
        if (a.status !== 'in_progress') return goResult();
        const rtt = Date.now() - t0;
        setOffset(new Date(a.serverNow).getTime() + rtt / 2 - Date.now());
        setExam(a);
        const arr = toArray(a.questions, a.responses);
        setResponses(arr);
        const firstOpen = arr.findIndex((r) => r.selectedKey === null);
        const start = firstOpen >= 0 ? firstOpen : 0;
        setCurrent(start);
        setDraft(arr[start].selectedKey);
        setGate(!!(a.proctoring && a.proctoring.requireFullscreenPrompt));
      })
      .catch((e) => alive && setError(apiError(e)));
    return () => {
      alive = false;
    };
  }, [attemptId, goResult]);

  /* ---------- submit ---------- */
  const doSubmit = useCallback(
    async (reason) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      Swal.fire({ title: reason === 'timer' ? 'Time is over' : 'Submitting...', text: 'Saving your answers and calculating the result.', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
      try {
        await submitAttempt(attemptId, { reason, responses: responsesRef.current });
      } catch (e) {
        const ae = apiError(e);
        if (ae.status === 0) {
          // offline: retry a few times; the server will auto-submit at expiry anyway
          for (let i = 0; i < 3; i += 1) {
            await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
            try {
              await submitAttempt(attemptId, { reason, responses: responsesRef.current });
              break;
            } catch (e2) {
              /* keep trying */
            }
          }
        }
      }
      Swal.close();
      await exitFullscreen();
      goResult();
    },
    [attemptId, goResult]
  );

  const handleTimeOver = useCallback(() => doSubmit('timer'), [doSubmit]);

  /* ---------- guards ---------- */
  useExamGuards({
    enabled: !!exam,
    policy: (exam && exam.proctoring) || {},
    onEvent: (type, meta) => logEvent(attemptId, type, meta).catch(() => {}),
    onTabSwitch: async () => {
      try {
        const r = await logEvent(attemptId, 'tab_switch');
        if (r.autoSubmitted) {
          await exitFullscreen();
          return goResult();
        }
        const limitTxt = r.limit ? ` The paper is submitted automatically after ${r.limit} switches.` : '';
        Swal.fire({ icon: 'warning', title: `Warning ${r.tabSwitchCount}`, text: `You left the exam window. This has been recorded.${limitTxt}`, confirmButtonColor: '#8b1e2d' });
      } catch (e) {
        /* ignore network errors here */
      }
    },
    onFullscreenExit: () => {
      if (exam && exam.proctoring && exam.proctoring.requireFullscreenPrompt && !submittingRef.current) setGate(true);
    },
  });

  /* ---------- navigation + saving ---------- */
  const goTo = useCallback(
    (i) => {
      if (!exam || i < 0 || i >= exam.questions.length) return;
      setCurrent(i);
      setDraft(responsesRef.current[i] ? responsesRef.current[i].selectedKey : null);
      if (!responsesRef.current[i].visited) {
        setResponses((prev) => prev.map((r, k) => (k === i ? { ...r, visited: true } : r)));
        markVisited(attemptId, i).catch(() => {});
      }
    },
    [exam, attemptId]
  );

  async function persist(i, selectedKey, markedForReview) {
    const before = responsesRef.current[i];
    setResponses((prev) => prev.map((r, k) => (k === i ? { ...r, selectedKey, markedForReview, visited: true } : r)));
    setSaving(true);
    try {
      await saveAnswer(attemptId, { qIndex: i, selectedKey, markedForReview, visited: true });
    } catch (e) {
      const ae = apiError(e);
      if (ae.code === 'TIME_OVER' || ae.code === 'ALREADY_SUBMITTED') {
        submittingRef.current = true;
        await exitFullscreen();
        await Swal.fire({ icon: 'info', title: 'Time is over', text: 'Your saved answers have been submitted.' });
        goResult();
        return false;
      }
      if (ae.status === 0) {
        // network blip: keep the local answer; it is re-sent with the final submit
        Swal.fire({ toast: true, position: 'top', timer: 2500, showConfirmButton: false, icon: 'warning', title: 'Connection slow. Answer kept and will be sent on submit.' });
      } else {
        setResponses((prev) => prev.map((r, k) => (k === i ? before : r)));
        Swal.fire({ icon: 'error', title: 'Not saved', text: ae.message });
        return false;
      }
    } finally {
      setSaving(false);
    }
    return true;
  }

  const next = () => goTo(Math.min(current + 1, exam.questions.length - 1));
  const onSaveNext = async () => {
    if (await persist(current, draft, false)) next();
  };
  const onMarkNext = async () => {
    if (await persist(current, draft, true)) next();
  };
  const onClear = async () => {
    setDraft(null);
    await persist(current, null, false);
  };

  async function onSubmitClick() {
    const all = exam.questions.map((q) => q.qIndex);
    const c = countStatuses(responses, all);
    const row = (label, n, color) => `<tr><td style="text-align:left;padding:6px 10px">${label}</td><td style="padding:6px 10px;font-weight:700;color:${color}">${n}</td></tr>`;
    const unsavedNote = draft !== responses[current].selectedKey ? '<p style="color:#8b1e2d;margin-top:10px">The option selected on the current question is NOT saved. Click Cancel and use Save &amp; Next to keep it.</p>' : '';
    const r = await Swal.fire({
      title: 'Submit the exam?',
      html: `<table style="margin:0 auto;border-collapse:collapse;font-size:15px">${row('Total questions', all.length, '#0b2a5b')}${row('Answered', c.answered, '#137a3e')}${row('Answered &amp; marked for review (evaluated)', c.answeredMarked, '#5b3cc4')}${row('Not answered', c.notAnswered, '#c62828')}${row('Marked for review (no answer)', c.marked, '#5b3cc4')}${row('Not visited', c.notVisited, '#5a6b85')}</table>${unsavedNote}<p style="margin-top:10px">You cannot change answers after submitting.</p>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, submit',
      cancelButtonText: 'Cancel, go back',
      confirmButtonColor: '#137a3e',
      cancelButtonColor: '#5a6b85',
      reverseButtons: true,
    });
    if (r.isConfirmed) doSubmit('manual');
  }

  const sections = useMemo(() => (exam ? [...new Set(exam.questions.map((q) => q.section).filter(Boolean))] : []), [exam]);

  /* ---------- render ---------- */
  if (error) {
    return (
      <div className={styles.root}>
        <div className={styles.page}>
          <div className={`${styles.alert} ${styles.alertError}`}>{error.status === 401 ? 'Please log in again.' : error.message}</div>
        </div>
      </div>
    );
  }
  if (!exam) return <div className={styles.root}><div className={styles.page}><p className={styles.muted}>Loading your paper...</p></div></div>;

  const q = exam.questions[current];
  const saved = responses[current] || {};
  const unsaved = draft !== (saved.selectedKey === undefined ? null : saved.selectedKey);
  const initials = (exam.candidateName || 'S').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const allCounts = countStatuses(responses, exam.questions.map((x) => x.qIndex));

  return (
    <div className={`${styles.root} ${styles.exam}`} onCopy={(e) => e.preventDefault()}>
      <div className={styles.examTop}>
        <div>
          <div className={styles.title}>{exam.courseTitle} &middot; Final Assessment</div>
          <div className={styles.sub}>
            {exam.levelLabel} &middot; {exam.questions.length} questions
          </div>
        </div>
        <CountdownTimer expiresAt={exam.expiresAt} serverOffsetMs={offset} onExpire={handleTimeOver} />
      </div>

      <div className={styles.examBody}>
        <section className={styles.qPane} aria-live="polite">
          <div className={styles.qHead}>
            <span>
              Question {current + 1} of {exam.questions.length}
            </span>
            <span className={styles.qSection}>{q.section}</span>
          </div>
          <div className={styles.qScroll}>
            <p className={styles.qText}>{q.text}</p>
            {q.options.map((o, i) => (
              <button type="button" key={o.key} className={`${styles.opt} ${draft === o.key ? styles.optSelected : ''}`} onClick={() => setDraft(o.key)} aria-pressed={draft === o.key}>
                <span className={styles.optLetter}>{LETTERS[i]}</span>
                <span>{o.text}</span>
              </button>
            ))}
            {unsaved ? <span className={styles.unsaved}>Not saved yet. Click Save &amp; Next to save this answer.</span> : null}
          </div>
          <div className={styles.qActions}>
            <button type="button" className={`${styles.btn} ${styles.btnPurple}`} onClick={onMarkNext} disabled={saving}>
              Mark for Review &amp; Next
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={onClear} disabled={saving}>
              Clear Response
            </button>
            <span className={styles.spacer} />
            <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={() => goTo(current - 1)} disabled={current === 0}>
              Previous
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnSuccess}`} onClick={onSaveNext} disabled={saving}>
              Save &amp; Next
            </button>
          </div>
        </section>

        <aside className={styles.side}>
          <div className={styles.candidate}>
            <div className={styles.avatar}>{initials}</div>
            <div>
              <div style={{ fontWeight: 700 }}>{exam.candidateName || 'Candidate'}</div>
              <div className={styles.muted} style={{ fontSize: 12 }}>
                Level {exam.level}
              </div>
            </div>
          </div>
          <Legend counts={allCounts} />
          {sections.length > 1 ? (
            <select className={styles.sectionSelect} value={section} onChange={(e) => setSection(e.target.value)} aria-label="Filter palette by section">
              <option value="">All sections</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : null}
          <QuestionPalette questions={exam.questions} responses={responses} current={current} onJump={goTo} sectionFilter={section} />
          <SectionSummary questions={exam.questions} responses={responses} />
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={onSubmitClick} style={{ width: '100%' }}>
            Submit Exam
          </button>
        </aside>
      </div>

      {gate ? (
        <div className={styles.gate} role="dialog" aria-modal="true">
          <div className={styles.gateBox}>
            <h2>Full-screen exam mode</h2>
            <p>The exam runs in full screen. Leaving full screen or switching tabs is recorded. The timer is already running on the server.</p>
            <div className={styles.row} style={{ marginTop: 16 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSuccess}`}
                onClick={async () => {
                  await enterFullscreen();
                  setGate(false);
                }}
              >
                Enter full screen and continue
              </button>
              <button type="button" className={`${styles.btn} ${styles.btnGhost}`} onClick={() => setGate(false)}>
                My device does not support full screen
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
