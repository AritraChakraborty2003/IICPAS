/** /assessment/[courseId]/exam/[attemptId]  -> the exam portal (palette + timer) */
import { Suspense } from 'react';
import ExamPortal from '@/components/final-assessment/ExamPortal';

export const metadata = { title: 'Exam in progress | IICPA', robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ExamPortal />
    </Suspense>
  );
}
