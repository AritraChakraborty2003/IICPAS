# IICPA Final Assessment + Tamper-proof Certificate: Developer Pack

This pack adds three things to the IICPA learning portal (www.iicpa.in):

1. **A Final Assessment button.** It appears only after a student has completed the whole course. It shows in two places: the course player sidebar and the top bar.
2. **An online MCQ exam portal**, laid out like a bank or MBA online exam. Each attempt has 30 questions and 30 minutes, and the student picks Level 1, 2 or 3. The timer, the scoring and the attempt limits all run on the server.
3. **An automatic certificate when the student passes.** The data is printed onto IICPA's **existing** certificate template. Each certificate gets a unique number, a QR code with an HMAC signature, a watermark, micro-text and a SHA-256 fingerprint. It is emailed to the student. There is a public verification page, and admins can revoke, reissue and resend certificates from Manage Students.

Everything that depends on your project's internals is in **one file**: `backend/config/finalAssessment.config.js`. Search it for `TODO(dev)`.

---

## 0. What is in the pack

```
dev_final_assessment/
  README_DEVELOPER.md            <- this file
  .env.example                   <- every environment variable, with comments
  backend/                       -> copy as  <your-backend>/finalAssessment/
    config/finalAssessment.config.js   THE ONE FILE TO EDIT (models, completion rule, layout, rules)
    models/        ExamAttempt, Certificate, CertificateFile, Counter, QuestionMeta, FaCourseProgress (test only)
    services/      examService (start/save/submit/timer), questionPicker, scoring, difficultyHeuristic,
                   bankService, completionService, marksHook (recordAssessmentMarks),
                   signing (HMAC + verify URL), certificatePdf (pdf-lib overlay), certificateStorage,
                   certificateService (issue/verify/revoke/reissue), mailer (nodemailer + retries)
    controllers/   examController, certificateController, adminCertificateController
    routes/        index.js (mountFinalAssessment), finalAssessment.routes, certificate.routes, adminFinalAssessment.routes
    middleware/    faAuth.js (plug in YOUR auth here), rateLimit.js
    scripts/       tagDifficulty.js, calibrateCertificate.js, seedTestStudent.js, retryFailedEmails.js, devServer.js
    tests/         Jest unit tests (picker, scoring, signing, heuristic): no database needed
    assets/        put the existing certificate template here (placeholder_template.pdf is for testing only)
    package.snippet.json, jest.config.js, .env.example
  frontend/                      -> merge into your Next.js app (App Router)
    app/assessment/[courseId]/page.jsx                       level selection (exam lobby)
    app/assessment/[courseId]/exam/[attemptId]/page.jsx      exam portal
    app/assessment/[courseId]/result/[attemptId]/page.jsx    result + certificate
    app/verify/page.jsx, app/verify/[certNo]/page.jsx        PUBLIC verification
    components/final-assessment/   FinalAssessmentButton, LevelSelect, ExamPortal, QuestionPalette,
                                   CountdownTimer, useExamGuards, ResultView, VerifyCertificate, CSS module
    components/admin/              CertificateColumn (cell + filter + hook), CertificatesAdminList
    lib/finalAssessment/           api.js (axios endpoints), useEligibility.js
    content/final_assessment_topic.html   landing content for "Final Assessment -> MCQ test & Certification"
    package.snippet.json, .env.local.example
```

New MongoDB collections. All are prefixed `fa_`, and none of your existing collections is changed:
`fa_exam_attempts`, `fa_certificates`, `fa_certificate_files`, `fa_counters`, `fa_question_meta`, and `fa_course_progress_test` (local testing only).

---

## 1. Prerequisites

| Item | Version |
|---|---|
| Node.js | 18 or newer (uses the built-in `fetch`). Tested on Node 22. |
| Backend | Express 4/5 + Mongoose 6/7/8 (tested with 8) |
| Frontend | Next.js 13.4+ App Router, React 18/19, axios, sweetalert2 (already in your app) |
| MongoDB | 4.4+ (uses partial unique indexes) |
| SMTP account | Any SMTP provider (Zoho, Google Workspace, SES, Brevo...) |
| The existing certificate template | As a **PDF** (best) or a high-resolution PNG/JPG, with the name/date/number areas left blank |

---

## 2. Install packages (exact commands)

Backend (run in your backend folder):

```bash
npm install pdf-lib@^1.17.1 @pdf-lib/fontkit@^1.1.1 qrcode@^1.5.4 nodemailer@^6.9.16
npm install --save-dev jest@^29.7.0      # only for the unit tests
# already in most Express apps; install only if missing:
npm install jsonwebtoken dotenv
```

Frontend: **nothing new**. The pack uses `axios`, `sweetalert2` and `next`, which your app already has.

---

## 3. Copy the files

### 3.1 Backend

Copy the whole `backend/` folder into your backend root and rename it `finalAssessment/`. Keeping the folder together means none of the internal `require()` paths change.

```
<your-backend>/
  models/            (yours, untouched)
  routes/            (yours, untouched)
  finalAssessment/   <- the contents of backend/ from this pack
  server.js / app.js
```

* **If your backend uses `src/`**, put it in `src/finalAssessment/`.
* **If your backend is ESM (`"type": "module"`)**, rename the pack's `.js` files to `.cjs` and import them with `createRequire`, or keep the folder CommonJS by adding a `finalAssessment/package.json` containing `{ "type": "commonjs" }`. The second option is simpler.
* **If you use TypeScript**, keep these files as `.js` and set `allowJs: true`. They are plain CommonJS.

### 3.2 Frontend (Next.js App Router)

Merge `frontend/` into your Next.js project root (or into `src/` if your `app/` folder is inside `src/`):

| Pack path | Your project |
|---|---|
| `frontend/app/assessment/...` | `app/assessment/...` (or `src/app/assessment/...`) |
| `frontend/app/verify/...` | `app/verify/...` |
| `frontend/components/final-assessment/` | `components/final-assessment/` |
| `frontend/components/admin/CertificateColumn.jsx`, `CertificatesAdminList.jsx`, `AdminCertificates.module.css` | `components/admin/` |
| `frontend/lib/finalAssessment/` | `lib/finalAssessment/` |

* Imports use the `@/` alias (the create-next-app default). **If `@/...` does not resolve**, add a `jsconfig.json`/`tsconfig.json` entry: `"paths": { "@/*": ["./*"] }` (or `["./src/*"]`).
* **If `/assessment` or `/verify` already exist** as routes, rename the folders (for example `app/final-assessment/`). Then update the links in `FinalAssessmentButton.jsx`, `LevelSelect.jsx`, `ExamPortal.jsx`, `ResultView.jsx`, `config.certificate.verifyPath` and the topic HTML.
* **If your project uses the Pages Router** for the course player, the components still work. Create `pages/assessment/[courseId].jsx` and the other pages, and render the same components inside them. `useParams` from `next/navigation` works in the Pages Router on Next 13.4 and later.
* `.env.local`: `NEXT_PUBLIC_API_BASE_URL=https://api.iicpa.in/api`

---

## 4. Configure (the one file + `.env`)

1. Copy the variables you need from `.env.example` into the backend `.env`. **Generate the signing secret once and never change it.** Changing it later makes every QR code already issued show "NOT GENUINE".
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
   Paths in `.env` (such as `CERT_TEMPLATE_PATH`) are relative to the folder where you start Node. Use absolute paths on the server.
2. Open `finalAssessment/config/finalAssessment.config.js` and work through every `TODO(dev)`:

| Setting | What to put there |
|---|---|
| `course.modelName` / `loadCourse()` | Your Course model name (observed shape `{title, chapters[{title, topics[{_id,title,publishStatus}]}]}`). Change the `.select()` if your field names differ. |
| `course.requiredTopicPublishStatus` | The exact value of a published topic (for example `'published'`). |
| `course.excludeChapterTitlePatterns` | Chapters that are not examined and not needed for completion (the Final Assessment chapter itself). |
| `course.certificateCodeByCourseId` | Short code per course, used in the certificate number (`VAT` -> `IICPA-VAT-2026-000123`). |
| `student.modelName`, `nameFields`, `emailField` / `getStudentProfile()` | Your student model and fields. |
| `getCompletedTopicIds()` | **Important.** Read the student's completed topics from YOUR progress model. |
| `getCaseStudyAndAssignmentStatus()` | Your case-study and assignment submission counts. Returning zeros means "not tracked". |
| `isCourseComplete()` | The completion rule. The default is all topics, all case studies and all assignments. |
| `bank.source` | `'http'` (default) reads `GET /api/ai-course/mcq-bank/:topicId?questions=1`. `'mongo'` reads your bank collection directly, which is faster; set `FA_BANK_MODEL` and the field names. |
| `exam.levels[].mix` | Difficulty mix per level (fractions). Defaults: L1 70/0/30, L2 40/30/30, L3 20/40/40 (easy/medium/hard). |
| `exam.maxAttemptsPerLevel`, `cooldownMinutesAfterFail`, `passPercent` | The attempt rules. |
| `exam.proctoring.autoSubmitAfterTabSwitches` | `null` means warn and log only. A number (for example 5) auto-submits the paper. |
| `certificate.layout` | Field positions on the template (see section 8). |
| `certificate.policy` | `'upgrade'`: passing a higher level issues a new certificate. `'first'`: the first pass only. |
| `onAttemptRecorded()` | Link to your existing marks/assessment model (called by `recordAssessmentMarks`). |
| `instituteName` | The exact legal name to print and show on the verify page. |

3. **Auth.** Open `finalAssessment/middleware/faAuth.js`. The best option is to replace the exports with your own middlewares, as shown in the comment at the top of that file. Each handler only needs `req.faUserId` (student) or `req.faAdminId` (admin). The default verifies a Bearer JWT using `JWT_SECRET`, reading the id from the `id`/`_id`/`userId`/`sub` claims and the admin role from `role`.

---

## 5. Register the routes in Express

In `server.js` / `app.js`, **after** `mongoose.connect(...)`, after your models are required, and after `app.use(cors(...))` and `app.use(express.json())`:

```js
// make sure your own models are registered first (they usually are, via your routes)
require('./models/Course');   // TODO: your real paths
require('./models/User');
require('./models/Progress');

const { mountFinalAssessment } = require('./finalAssessment/routes');
mountFinalAssessment(app);          // basePath defaults to '/api'
```

This mounts the following routes:

| Method + path | Who | Purpose |
|---|---|---|
| `GET  /api/final-assessment/:courseId/eligibility` | student | Show the button? Levels, attempts left, cooldown, certificate |
| `POST /api/final-assessment/:courseId/start` `{level}` | student | Creates (or resumes) an attempt. Returns questions with no answers |
| `GET  /api/final-assessment/attempts/:attemptId` | student | Resume after a refresh |
| `PUT  /api/final-assessment/attempts/:attemptId/answer` `{qIndex, selectedKey, markedForReview}` | student | Save one answer. **409 TIME_OVER** after expiry plus grace |
| `POST /api/final-assessment/attempts/:attemptId/visit` `{qIndex}` | student | Palette "visited" status |
| `POST /api/final-assessment/attempts/:attemptId/events` `{type}` | student | Tab switch, copy, right-click and full-screen logs |
| `POST /api/final-assessment/attempts/:attemptId/submit` `{reason, responses?}` | student | Score it, record marks, issue the certificate if passed |
| `GET  /api/final-assessment/attempts/:attemptId/result` | student | Result, certificate and answer review |
| `GET  /api/certificates/verify/:certNo?s=` | **public** | Verification data, read from the DB |
| `POST /api/certificates/verify/:certNo/file` (raw PDF) | **public** | Fingerprint check, used when the browser cannot hash the file |
| `GET  /api/certificates/mine` | student | My certificates |
| `GET  /api/certificates/:certNo/download` | owner or admin | PDF |
| `GET  /api/admin/final-assessment/certificates?q=&status=&emailStatus=&courseId=&page=` | admin | List |
| `GET  /api/admin/final-assessment/certificates/by-students?ids=a,b,c` | admin | Data for the Manage Students column |
| `GET  /api/admin/final-assessment/students-with-certificate?courseId=` | admin | Ids for a server-side Issued/Not-issued filter |
| `POST /api/admin/final-assessment/certificates/:certNo/revoke` `{reason}` | admin | Revoke |
| `POST /api/admin/final-assessment/certificates/:certNo/reissue` `{nameOverride?, reason?}` | admin | New number and PDF; the old one becomes "superseded" |
| `POST /api/admin/final-assessment/certificates/:certNo/resend` | admin | Email again |
| `GET  /api/admin/final-assessment/attempts?studentId=&courseId=` | admin | Attempts with proctor logs |
| `PATCH /api/admin/final-assessment/questions/:questionId/meta` `{difficulty?, excluded?, topicId?}` | admin | Fix a tag or exclude a faulty question |

`mountFinalAssessment` refuses to start if `CERT_SIGNING_SECRET` is missing, so the app cannot silently issue unsigned certificates. It also starts a 60-second sweeper that auto-submits abandoned attempts once their time is over.

**Indexes.** Mongoose creates them automatically when `autoIndex` is on. If you turn `autoIndex` off in production, run this once:
```bash
node -e "require('dotenv').config();const m=require('mongoose');m.connect(process.env.MONGODB_URI).then(async()=>{for(const f of ['ExamAttempt','Certificate','CertificateFile','QuestionMeta'])await require('./finalAssessment/models/'+f).syncIndexes();console.log('ok');process.exit(0)})"
```

---

## 6. Add the pages and components in Next.js

### 6.1 Buttons in the course player (`/digital-hub/demo/<courseId>/<chapterId>`)

Open the course player component that renders the left sidebar (Topics, then "Case Studies", then "Assignments") and the top bar (progress %, language "English" dropdown, chapter dropdown, Tour, Points):

```jsx
import FinalAssessmentButton from '@/components/final-assessment/FinalAssessmentButton';
import { useParams } from 'next/navigation';
const { courseId } = useParams();          // or however the player already gets it

// Sidebar: directly AFTER the "Assignments" item
<FinalAssessmentButton courseId={courseId} variant="sidebar" />

// Top bar: right after the language + chapter dropdowns (before Tour / Points)
<FinalAssessmentButton courseId={courseId} variant="topbar" />
```

The button renders **nothing** until the server says the course is complete. Both buttons share one request. To make the button appear **the moment** the last topic is completed (without a reload), add this line wherever your player marks a topic complete:

```js
window.dispatchEvent(new CustomEvent('iicpa:progress-updated', { detail: { courseId } }));
```

### 6.2 Student token

In `lib/finalAssessment/api.js`, put the localStorage key your **student** login uses first in `STUDENT_TOKEN_KEYS`. The admin side reads `adminToken`. If you already have an axios instance with interceptors, import it there instead.

### 6.3 Public verify page

`/verify/[certNo]` must be reachable **without login**. If you have a `middleware.js` that redirects unauthenticated users, exclude it:

```js
export const config = { matcher: ['/((?!verify|_next|favicon.ico).*)'] };   // adapt to your matcher
```

### 6.4 Admin: Manage Students, "Certificate" column

In your Manage Students table component:

```jsx
import { useState } from 'react';
import { useCertificatesForStudents, CertificateCell, CertificateFilter, filterByCertificate } from '@/components/admin/CertificateColumn';

const { map, reload } = useCertificatesForStudents(students.map((s) => s._id));
const [certFilter, setCertFilter] = useState('all');
const rows = filterByCertificate(students, map, certFilter);

// header
<th>Certificate <CertificateFilter value={certFilter} onChange={setCertFilter} /></th>
// row
<td><CertificateCell certs={map[s._id]} onChanged={reload} /></td>
```

The cell shows **Issued** with the date, certificate number, level and score, and the email status. It also has PDF, Verify, Resend email, Reissue and Revoke actions. Otherwise it shows **Not issued**. If your table is paginated on the server, use `GET /api/admin/final-assessment/students-with-certificate` to filter in your students query. An optional full list page is in `components/admin/CertificatesAdminList.jsx`. For example, create `app/admin-dashboard/certificates/page.jsx` that renders `<CertificatesAdminList />`.

### 6.5 Final Assessment topic content

Paste `frontend/content/final_assessment_topic.html` into the existing topic **Final Assessment -> MCQ test & Certification** (in HTML mode), and publish only after the client has reviewed it. Its "Go to Final Assessment" link points to the UAE VAT course id `6a3f7871aeca25bb17a4fd1e`; change it for other courses. If you change the exam rules in the config, update the numbers in this HTML too.

---

## 7. Difficulty tagging migration (one time per course)

The tags go into `fa_question_meta`. **Your bank documents are never modified.** Untagged questions are tagged on the fly by the same heuristic, so the exam works even before you run the migration. The migration lets you review the tags and fix them.

```bash
cd <your-backend>
# 1) DRY RUN (default): writes nothing, prints distribution + warnings + a CSV report
node finalAssessment/scripts/tagDifficulty.js --course 6a3f7871aeca25bb17a4fd1e
# 2) open difficulty_report_<courseId>.csv, check the "reasons" column; fix rules if needed
# 3) APPLY
node finalAssessment/scripts/tagDifficulty.js --course 6a3f7871aeca25bb17a4fd1e --apply
```

* **The heuristic is transparent** (`services/difficultyHeuristic.js`). It raises difficulty for computation wording, amounts or percentages to combine, numeric options, date and deadline calculation, "which is NOT/EXCEPT", applied scenarios, multi-step conditions, all/none/both options, and long stems or options. It lowers difficulty for pure definition or recall stems and short stems. Score 0 or below is easy, 1 to 3 is medium, 4 or above is hard. Each question's reasons are listed in the CSV.
* **The warnings tell you if a level cannot be served fresh twice in a row.** For example: "Level 3 needs 12 hard per attempt; only 15 hard exist".
* **The CSV column `answer_ok = NO`** lists questions whose `answer` text matches no option. They are skipped in exams, so fix them in the bank.
* **Optional LLM tagging (costs money)**: set `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_MODEL`, default `claude-haiku-5-5`), then try a small batch first: `--llm --limit 40`. It sends 20 questions per request. **Without `--llm`, no API is ever called.**
* Re-running keeps existing tags. Use `--retag` to refresh heuristic and LLM tags. Manual admin tags (`PATCH .../questions/:id/meta`) are never overwritten.

---

## 8. Certificate template calibration

1. The four approved templates are bundled as 1755 × 1241 images in `finalAssessment/assets`: `cca-level-1-certificate.jpg`, `cca-level-2-certificate.jpg`, `cca-level-1-and-2-certificate.jpg`, and `course-completion-certificate.jpg`. The first three are selected by CCA course title; all other courses use the general template. A purchased package containing both CCA levels uses the cumulative design in the browser certificate view.
2. Run:
   ```bash
   node finalAssessment/scripts/calibrateCertificate.js --out ./calibration
   # options: --template <path|url>   --name "Very Long Student Name For Testing"   --grid-on-sample
   ```
   * **`calibration_grid.pdf`** is your template with a percentage grid (x across, y down, from the top-left). It has a red dot and label for each configured field.
   * **`sample_certificate.pdf`** previews the active template with its configured name, course, and QR overlays.
3. Read the positions off the grid and edit `certificate.layout` in the config. 43% down becomes `y: 0.43`. `align: 'center'` centres the text on `x`. `maxWidth` auto-shrinks long names. Re-run until the sample looks right, then show a PNG of it to the client (`pdftoppm -png -r 110 sample_certificate.pdf preview`).
4. **The template design itself is never changed.** For these official templates, only the student name, the general course name, and the QR replacing the preprinted QR are overlaid. Decorative marks, dates, scores, and extra captions remain disabled.
5. Names in non-Latin scripts need a Unicode TTF. Set `CERT_NAME_FONT_PATH` (for example Noto Serif Bold) and `@pdf-lib/fontkit` is used automatically. With the built-in fonts, accents are stripped and unsupported characters become `?`.
6. To override a course's inferred artwork, populate `certificate.templatePathByCourseId` and (when needed) `certificate.layoutByCourseId` with its confirmed template path and field positions. The student certificate screen follows the same title-based CCA mapping; a course's `certificateImage` can explicitly override its individual artwork.

**What makes it tamper-evident:**
* **The QR code holds only the verification URL**: `https://www.iicpa.in/verify/<certNo>?s=<signature>`. The signature is `HMAC-SHA256(CERT_SIGNING_SECRET, "certNo|studentId|courseId|issuedAtISO|score")`.
* **The verify page always shows the database record.** It never shows what is printed on the paper.
* **The SHA-256 of the exact PDF bytes is stored**, so the verify page can say whether an uploaded PDF is the untouched original. The hash is computed in the visitor's browser, so the file is not uploaded.
* **Only the signed QR and stored record are used for verification.** The approved artwork is not decorated with extra security marks.
* **The DB record is re-checked against its own stored signature.** An edited DB row shows "NOT GENUINE".

---

## 9. Test locally

### 9.1 Unit tests (no database)
```bash
npx jest --config finalAssessment/jest.config.js
```
Expected: 6 suites and 33 tests passing (certificate template selection, picker behavior, scoring, signing/tampering, completion QR, and difficulty heuristics).

### 9.2 End-to-end on an empty local MongoDB (demo course)
Put these in `finalAssessment/.env` (the scripts read `finalAssessment/.env` first, then your main backend `.env`; copy from `.env.example`):
```
MONGODB_URI=mongodb://127.0.0.1:27017/iicpa_fa_dev
JWT_SECRET=local-dev-secret
CERT_SIGNING_SECRET=<generated as in section 4>
CERT_TEMPLATE_PATH=./finalAssessment/assets/course-completion-certificate.jpg
FA_COMPLETION_SOURCE=fallback
FA_USE_DEV_MODELS=true
FA_BANK_SOURCE=mongo
FA_BANK_MODEL=FaDemoBank
MAIL_DISABLED=true            # or real SMTP to receive the email
PORT=4100
```
```bash
node finalAssessment/scripts/seedTestStudent.js --demo     # prints STUDENT_TOKEN and ADMIN_TOKEN
node finalAssessment/scripts/devServer.js                  # http://localhost:4100/api
```
To test against a **staging copy** of the real database, use `--course <realCourseId>` instead of `--demo`, and keep `FA_COMPLETION_SOURCE=fallback`. Never seed production: the script refuses to run when `NODE_ENV=production`.

### 9.3 cURL walk-through
```bash
API=http://localhost:4100/api; C=000000000000000000fa0001     # demo course id
T="Authorization: Bearer $STUDENT_TOKEN"; A="Authorization: Bearer $ADMIN_TOKEN"

curl -s -H "$T" $API/final-assessment/$C/eligibility | jq
curl -s -H "$T" -H "Content-Type: application/json" -d '{"level":1}' $API/final-assessment/$C/start | tee start.json | jq '.attempt | {attemptId, expiresAt, q0: .questions[0]}'
ID=$(jq -r .attempt.attemptId start.json)
# confirm NO answers are sent to the browser:
grep -c correctKey start.json            # must print 0
# answer question 0 with option key 2, mark question 1 for review
curl -s -X PUT -H "$T" -H "Content-Type: application/json" -d '{"qIndex":0,"selectedKey":2}' $API/final-assessment/attempts/$ID/answer
curl -s -X PUT -H "$T" -H "Content-Type: application/json" -d '{"qIndex":1,"selectedKey":null,"markedForReview":true}' $API/final-assessment/attempts/$ID/answer
curl -s -H "$T" -H "Content-Type: application/json" -d '{"type":"tab_switch"}' $API/final-assessment/attempts/$ID/events
curl -s -X POST -H "$T" -H "Content-Type: application/json" -d '{"reason":"manual"}' $API/final-assessment/attempts/$ID/submit | jq '.result, .certificate'
```
To test a **pass and a certificate quickly**, temporarily set `FA_PASS_PERCENT=0` in `.env`, restart, and run a new attempt. Then:
```bash
CERT=IICPA-XXX-2026-000001                              # from the submit/result response
curl -s "$API/certificates/verify/$CERT" | jq           # signature: "not_provided"
curl -s "$API/certificates/verify/$CERT?s=<s-from-verifyUrl>" | jq   # signature: "valid"
curl -s "$API/certificates/verify/$CERT?s=AAAA" | jq    # signature: "mismatch"
curl -s -H "$T" -o cert.pdf $API/certificates/$CERT/download
curl -s -X POST -H "Content-Type: application/pdf" --data-binary @cert.pdf $API/certificates/verify/$CERT/file   # {"match":true}
curl -s -H "$A" "$API/admin/final-assessment/certificates?q=Test" | jq '.items[0]'
curl -s -X POST -H "$A" $API/admin/final-assessment/certificates/$CERT/resend
curl -s -X POST -H "$A" -H "Content-Type: application/json" -d '{"reason":"QA test"}' $API/admin/final-assessment/certificates/$CERT/revoke
```
**Timer enforcement test:** set `FA_DURATION_MINUTES=1` and `FA_GRACE_SECONDS=0`, start an attempt, wait 70 seconds, then PUT an answer. You should get `409 {"code":"TIME_OVER"}`, and the attempt shows `submitReason: "server_expiry"`.

Postman: import the cURL lines (Import, then Raw text). They convert one to one.

### 9.4 Frontend locally
Set `NEXT_PUBLIC_API_BASE_URL=http://localhost:4100/api` in `.env.local`. In the browser console, run `localStorage.setItem('token', '<STUDENT_TOKEN>')` (use your real key name). Then open `http://localhost:3000/assessment/000000000000000000fa0001`.

### 9.5 Email
Set real SMTP values and `MAIL_DISABLED=false`. Each send is logged in `fa_certificates.email.deliveries`. Failed sends are retried in-process after 30 s, 2 min and 10 min. Add the cron job below so retries also survive restarts:
```
*/15 * * * * cd /path/to/backend && node finalAssessment/scripts/retryFailedEmails.js >> logs/cert-mail.log 2>&1
```
Set SPF/DKIM for the `MAIL_FROM` domain, or the emails will land in spam.

---

## 10. Deploy with git

```bash
git checkout main && git pull
git checkout -b feature/final-assessment-certificates
# copy files, edit config/.env (do NOT commit .env), run tests
npx jest --config finalAssessment/jest.config.js
git add finalAssessment/ app/assessment app/verify components/final-assessment components/admin/CertificateColumn.jsx \
        components/admin/CertificatesAdminList.jsx components/admin/AdminCertificates.module.css lib/finalAssessment
git commit -m "Final Assessment exam + signed, verifiable certificates"
git push -u origin feature/final-assessment-certificates
# open a Pull Request -> review -> deploy the branch to STAGING -> run the QA checklist (section 12)
# after client sign-off: merge the PR into main (squash merge), tag the release
git checkout main && git pull && git tag fa-v1.0.0 && git push --tags
```
**Order of deployment:**
1. **Backend first.** Add the env vars on the server, including `CERT_SIGNING_SECRET` and the SMTP settings. Upload the template. Restart (pm2 or your process manager). Check `GET /api/certificates/verify/TEST-000000` returns `{"found":false}`.
2. **Run the difficulty migration**: dry run, then `--apply`.
3. **Deploy the frontend.**
4. **Paste the topic HTML.**
5. **Add the cron job.**

Keep `.env`, `storage/` and `calibration/` out of git. Add them to `.gitignore`.

## 11. Rollback

* **Frontend:** revert the merge commit (`git revert -m 1 <merge-sha>`) and redeploy. The buttons disappear; the student pages are gone.
* **Backend:** remove the `mountFinalAssessment(app)` line (or revert) and restart. Nothing else in your app depends on it.
* **Data:** your existing collections were never modified. The new `fa_*` collections can stay; they are harmless. Keep `fa_certificates` and `fa_certificate_files` if any real certificates were issued, so verification works again after a re-deploy. To remove test data: `node finalAssessment/scripts/seedTestStudent.js --cleanup`.
* **Emergency stop for new exams only:** set `FA_COMPLETION_SOURCE=custom` with a rule that returns `complete:false`, or put a feature flag check in `isCourseComplete`. Verification keeps working.

---

## 12. QA checklist (for the client)

Use a test student on **staging**. For each item, mark it pass or fail, and note the screen if it fails.

**Button and eligibility**
1. With one topic not completed, no Final Assessment button is shown in the sidebar or the top bar.
2. After completing the last topic (and the case studies and assignments, if tracked), the maroon button appears below Case Studies and Assignments, and in the top bar next to the language and chapter selectors. It pulses once.
3. Opening `/assessment/<courseId>` directly before completion shows "Not unlocked yet".

**Exam portal**
4. Level 1, 2 and 3 are shown with their mix, the attempts left and the rules. Start needs the "I have read" tick.
5. The full-screen prompt appears. The countdown starts at 30:00. It turns gold at 5:00 and red at 1:00.
6. The palette shows 30 numbers. The colours change correctly: not visited, not answered, answered, marked, and answered and marked.
7. Save & Next saves. Selecting an option and jumping away without saving does **not** save it (the yellow "Not saved yet" note shows).
8. Clear Response removes the answer. Previous works. Any question can be opened from the palette.
9. The section summary counts match the palette.
10. Right-click, copy and text selection are blocked. Switching tabs shows a warning with a count, and the admin attempt log shows the events.
11. Refreshing the page or closing and reopening the tab resumes the same paper. The time keeps running.
12. Submit shows a confirmation with counts. After submitting, the back button cannot reopen the paper.
13. Leave an attempt running until 00:00. It auto-submits and the result says "Auto-submitted".
14. Two attempts in a row have different questions (or very few repeats), from all chapters, with options in a different order.
15. Opening the browser developer tools Network tab during the exam shows that no response contains the correct answers.

**Result and certificate**
16. The result shows the score, the percentage, PASS or NOT PASSED (pass mark 60%), the level and the time taken. The review shows correct answers only after submission.
17. A fail starts the cooldown, and attempts left goes down by one. After 3 attempts, that level is blocked.
18. A pass shows the certificate number, a Download button and the verify link. The email arrives with the PDF attached.
19. The PDF uses the existing template unchanged, with the name, course, level and score, date, number, QR code, initials seal, faint diagonal "IICPA • VERIFIED • number" watermark and micro-text line (zoom in at the bottom).
20. Scanning the QR code with a phone opens www.iicpa.in/verify/... and shows **VALID** with the DB data.

**Tampering tests**
21. Edit the PDF (change the name or score in any PDF editor) and save. Upload it on the verify page: it must say **NO MATCH**. The page still shows the true DB data.
22. Change one character of the `?s=` value in the verify URL: it must say **NOT GENUINE** (signature mismatch).
23. Change the certificate number in the URL to a non-existent one: it must say **not found**.
24. Make a new QR code with a different `?s=` value: it must say **NOT GENUINE**.
25. Upload the original, untouched PDF: it must say **MATCH**.

**Admin**
26. Manage Students has a Certificate column showing Issued (with the date, number, PDF and Verify) or Not issued. The filter works.
27. Resend email delivers again, and the email status updates.
28. Revoke (with a reason) makes the verify page show **REVOKED** with the reason. The student can no longer download it.
29. Reissue with a corrected name creates a new number. The old number shows **REPLACED** on the verify page.

---

## 13. Decisions the developer or client must make

1. **The completion rule.** Exactly which progress fields mean "topic completed", and whether case studies and assignments are tracked and required. Wire this in `getCompletedTopicIds` and `getCaseStudyAndAssignmentStatus`.
2. **The template file.** Supply the blank master (PDF preferred). Decide whether it already has signatures printed, or whether signature images and names should be overlaid.
3. **The difficulty mix for Level 2.** The default is 40/30/30. The client also mentioned 50/50 easy/hard as an option. Also confirm the attempts per level (default 3), the cooldown (default 60 min), and whether tab switching should auto-submit (default: warn and log only).
4. **The certificate policy.** Should a higher level replace the existing certificate (`upgrade`, the default), or should only the first pass ever count?
5. **The certificate number format and course codes.** The default is `IICPA-<CODE>-<YEAR>-<6 digits>`, with VAT pre-mapped. Add codes for the other courses.
6. **PDF storage.** MongoDB (the default, simple and backed up with the DB), disk, or the CDN (add a branch in `certificateStorage.js`).
7. **SMTP provider and sender address**, with SPF and DKIM set up.
8. **Whether students may see the answer review** after submitting (`showAnswerReviewAfterSubmit`, default on). Turn it off if the bank is small and repeats are likely.
9. **The legal institute name** printed and shown on the verify page (`instituteName`).

## 14. Notes and limits

* **Browser anti-cheat is a deterrent, not a guarantee.** A browser cannot stop photos of the screen or a second device. Everything that decides marks (the timer, the answers and the scoring) is on the server. Proctor events are logged for review.
* **The verify page and the QR code depend on `CERT_SIGNING_SECRET`.** Store it in your secrets manager, never in git, and never rotate it without a migration plan.
* **Re-saving or "printing to PDF" changes the fingerprint.** The verify page then says NO MATCH. This is expected; the DB data shown is still the truth.
* **The HTTP bank source calls your own API** once per topic per 10 minutes (cached). For large courses, `FA_BANK_SOURCE=mongo` is faster.
