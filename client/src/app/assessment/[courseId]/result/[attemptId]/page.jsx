/** /assessment/[courseId]/result/[attemptId]  -> result + certificate */
import { Suspense } from 'react';
import ResultView from '@/components/final-assessment/ResultView';

export const metadata = { title: 'Final Assessment Result | IICPA', robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ResultView />
    </Suspense>
  );
}
