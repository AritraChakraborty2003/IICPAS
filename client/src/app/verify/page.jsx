/** PUBLIC: /verify  -> type a certificate number */
import { VerifySearch } from '@/components/final-assessment/VerifyCertificate';

export const metadata = { title: 'Verify an IICPA Certificate', description: 'Check that an IICPA certificate is genuine.' };

export default function Page() {
  return <VerifySearch />;
}
