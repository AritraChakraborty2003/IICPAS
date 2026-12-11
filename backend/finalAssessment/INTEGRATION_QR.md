# Verified QR on the existing IICPA certificate (QR-only)

The live certificate stays exactly as it is: `/single-certificate.jpg` (1755 x 1241 canvas), name, course, signatures, jsPDF A4 landscape.
The only change is that the template's static QR in the top-right corner is replaced by the student's own signed QR, with the certificate number under it.
That QR opens `https://www.iicpa.in/verify/<certNo>?s=<HMAC>`, and the page shows the record from the database.

## 1. Backend (Express)
1. Copy `finalAssessment/` into the backend root.
2. Install the packages: `npm i qrcode@^1.5.4 pdf-lib@^1.17.1 @pdf-lib/fontkit@^1.1.1 nodemailer@^6.9.16`. Only `qrcode` is used at runtime in QR-only mode. The others are needed because the pack's shared files require them.
3. `.env`. Generate the secret once and never change it:
   ```
   CERT_SIGNING_SECRET=<node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))">
   SITE_BASE_URL=https://www.iicpa.in
   FA_QR_REQUIRE_COMPLETION=false   # the portal already locks the certificate until the course is complete.
                                    # Set it to true once getCompletedTopicIds() in the config reads your progress model.
   ```
4. In `server.js`, after `mongoose.connect`, `cors` and `express.json`:
   ```js
   const { mountCertificateQr } = require('./finalAssessment/routes');
   mountCertificateQr(app);
   ```
5. In `finalAssessment/middleware/faAuth.js`, plug in your own student auth middleware so that `req.faUserId` is set. See the comment at the top of that file.
6. Optional, for a correct printed name: wire `student.modelName` and `getStudentProfile()` in `finalAssessment/config/finalAssessment.config.js`. Until then, the name the page sends is used.

## 2. Frontend (Next.js)
1. Copy `frontend/lib/certificateQr.js` to `lib/certificateQr.js`, and put your student token key first in `STUDENT_TOKEN_KEYS`.
2. Open the file that contains `"Generating certificate PDF..."`. That is the canvas function that draws `/single-certificate.jpg`. Add the import and **one line**, after the signatures are drawn and **before** `canvas.toDataURL(...)`:
   ```js
   import { drawVerificationQr } from '@/lib/certificateQr';
   // ...existing drawing: template, "This is to certify that", name, course, signatures...
   await drawVerificationQr(ctx, { courseId, studentName: name, courseTitle });
   ```
   The drawing function must be `async`. In the live build it already runs inside an async handler. If the API fails, the certificate still downloads with the old static QR.
3. Public verify page: copy `frontend/app/verify/` and `frontend/components/final-assessment/VerifyCertificate.jsx` with `FinalAssessment.module.css`, plus `frontend/lib/finalAssessment/api.js`. If `middleware.js` redirects logged-out users, exclude `/verify` from it.
4. `.env.local`: `NEXT_PUBLIC_API_BASE_URL=http://localhost:<backend-port>/api` for local work, `https://api.iicpa.in/api` in production.

## 3. API
| Method | Path | Who | Returns |
|---|---|---|---|
| POST | `/api/certificates/completion-qr` `{courseId, studentName, courseTitle}` | student | `{certNo, verifyUrl, qrDataUrl}`. The same number is returned on every download. |
| GET | `/api/certificates/verify/:certNo?s=` | public | Data from the database, `signature: valid / mismatch / not_provided`, `status: valid / revoked / invalid_record` |
| POST | `/api/admin/final-assessment/certificates/:certNo/revoke` `{reason}` | admin | Revokes the certificate. The verify page shows REVOKED. |

The data goes into a new collection, `fa_completion_certificates`. No existing collection is touched.
Number format: `IICPA-<CODE>-<YEAR>-<6 digits>`. Add a short code for each course in `certificateCodeByCourseId`. Courses without one get a code made from the initials of the title.

## 4. Test locally
```
npx jest --config finalAssessment/jest.config.js           # 29 tests, 5 of them for the QR
curl -s -X POST -H "Authorization: Bearer $STUDENT_TOKEN" -H "Content-Type: application/json" \
  -d '{"courseId":"6a3f7871aeca25bb17a4fd1e","studentName":"Test Student","courseTitle":"UAE VAT Certification Course"}' \
  http://localhost:<port>/api/certificates/completion-qr | jq '{certNo, verifyUrl}'
curl -s "http://localhost:<port>/api/certificates/verify/<certNo>?s=<s>" | jq     # signature: "valid"
```
Then download a certificate from the course page. Its top-right QR should show the new number, and scanning it should open `/verify/<certNo>`, which says VALID.
Change one character of `?s=` in the URL and the page should say NOT GENUINE.

## 5. Pull request
```
git checkout -b feature/certificate-verified-qr
git add finalAssessment lib/certificateQr.js app/verify components/final-assessment/VerifyCertificate.jsx components/final-assessment/FinalAssessment.module.css lib/finalAssessment <the edited certificate file> server.js
git commit -m "Signed verification QR on course certificates + public verify page"
git push -u origin feature/certificate-verified-qr
```
Do not commit `.env`.
