'use client';
/**
 * <FinalAssessmentButton courseId="..." variant="sidebar" | "topbar" />
 *
 * Renders NOTHING until the student has completed the whole course (the
 * server decides, see config.isCourseComplete). Then shows a maroon
 * "Final Assessment" button that pulses gently once.
 *
 * Where to place it (course player /digital-hub/demo/<courseId>/<chapterId>):
 *   - sidebar: right after the "Case Studies" and "Assignments" items
 *   - topbar:  next to the language / chapter dropdowns
 */
import Link from 'next/link';
import { useEligibility } from '@/lib/finalAssessment/useEligibility';
import styles from './FinalAssessment.module.css';

function ExamIcon() {
  return (
    <svg className={styles.faBtnIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </svg>
  );
}

export default function FinalAssessmentButton({ courseId, variant = 'sidebar', className = '', label = 'Final Assessment' }) {
  const { loading, data } = useEligibility(courseId);
  if (loading || !data || !data.eligible) return null;

  const hasCert = !!data.certificate;
  const cls = [styles.faBtn, variant === 'topbar' ? styles.faBtnTopbar : styles.faBtnSidebar, className].join(' ');
  return (
    <Link
      href={`/assessment/${courseId}`}
      // New tab: the course page (e.g. the last assignment) stays where it was
      target="_blank"
      rel="noopener"
      className={cls}
      title={hasCert ? `Certificate issued (${data.certificate.certNo}). You can attempt a higher level.` : 'All topics completed. Take the Final Assessment to earn your certificate.'}
      data-testid={`final-assessment-btn-${variant}`}
    >
      <ExamIcon />
      <span>{label}</span>
      {hasCert && variant === 'sidebar' ? <span className={styles.faBadge}>Certified</span> : null}
    </Link>
  );
}
