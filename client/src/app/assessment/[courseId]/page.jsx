/**
 * /assessment/[courseId]  -> level selection (exam lobby)
 * Server component wrapper; the UI is a client component that reads the
 * route params with useParams() (works on Next 13, 14 and 15).
 */
import { Suspense } from 'react';
import LevelSelect from '@/components/final-assessment/LevelSelect';

export const metadata = { title: 'Final Assessment | IICPA', robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <LevelSelect />
    </Suspense>
  );
}
