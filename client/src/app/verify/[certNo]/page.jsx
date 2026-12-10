/**
 * PUBLIC: /verify/[certNo]?s=<signature>   (the URL inside every certificate QR code)
 * Make sure this route is NOT behind your login middleware (middleware.js matcher).
 */
import { Suspense } from 'react';
import VerifyCertificate from '@/components/final-assessment/VerifyCertificate';

export const metadata = { title: 'Certificate Verification | IICPA Private Limited', robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <VerifyCertificate />
    </Suspense>
  );
}
