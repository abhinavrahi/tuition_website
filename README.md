# Rahi Tuition Classes - Student Performance Tracker

A responsive portal for Snehlata Rahi's tuition classes in Nagpur. Teacher, student and parent accounts have different permissions enforced by the server. All included student profiles, scores, attendance and work are fictional.

## Run locally

Install Node.js **22.13 or newer** (Node 24 LTS recommended), open a terminal in this folder, then run:

```sh
npm start
```

Open **http://127.0.0.1:3000**. No package download is needed for local SQLite mode. Keep the terminal open. Press Ctrl+C to stop.

| Demo role | Login | Password |
| --- | --- | --- |
| Teacher | teacher@rahi.demo | Teach@Rahi2026 |
| Student (Aarav) | aarav@rahi.demo | Learn@Rahi2026 |
| Parent (Aarav) | aarav.parent@rahi.demo | Parent@Rahi2026 |

The sign-in page also has one-click demo buttons. Other fictional students use their first name, e.g. `ananya@rahi.demo`, with the same student password. Their parents use `ananya.parent@rahi.demo` and the parent password. Demo passwords are for fictional data only.

Data is stored in `data/rahi.sqlite`, and persists after browser refresh and server restart. It is shared between accounts using the same server. This is a web application: opening `public/index.html` directly will not run the backend.

## Features

- **Teacher:** search/filter students; add and edit profiles; create separate student and parent accounts; reset passwords; update subject progress and goals; record present/absent/late attendance; assign homework to everyone or one learner; read and review submissions; schedule/edit tests; publish marks and feedback; write/edit remarks; create multiple-choice practice questions and answer explanations; inspect every student's practice attempt; export progress as CSV; delete records with confirmation.
- **Student:** see only their profile, progress, attendance, assigned homework, results, and remarks; submit and edit homework until reviewed; attempt practice questions once and then see the answer and explanation; change password; export their own progress.
- **Parent:** a separate read-only account linked to one child; view that child's records, submissions, feedback and completed practice explanations; change their own account password and export only their child's progress.
- Desktop sidebar and mobile menu, responsive cards/tables, charts from stored results, empty states, form validation, dialogs and feedback toasts. Updates refresh on focus and every 30 seconds while the page is visible and no form is being edited.

Progress percentages represent the teacher's subject mastery assessment. Test percentages are computed from marks. Attendance includes present and late days divided by all recorded days; no unrecorded days are counted. Homework uses typed text rather than file uploads. Practice questions have one scored attempt, so an existing question cannot be edited once attempted; create a new question to preserve history.

## Suggested walkthrough

1. Enter the teacher demo. Open Students > Aarav > Update progress. Set a subject score and goal.
2. Mark attendance or add a remark from the profile. Assign homework and schedule a test from their respective pages.
3. Sign out and use the student demo. Submit homework and answer a practice question. Answers unlock after submission.
4. Sign out and use the teacher demo. Review the submission, publish a test result, and view practice attempts.
5. Use the parent demo. Verify the same child's feedback and results are visible, with no buttons to alter school records.
6. Add a new student as the teacher. Use distinct real login emails (no email is sent). Share the temporary passwords privately. New accounts must change their password at first login. If a password is forgotten, the teacher sets a new temporary password from that student's profile.

## Security and storage

- Passwords use salted Node `scrypt`; passwords and hash values never appear in API responses.
- Random session tokens are stored as SHA-256 digests in the database. Cookies are HttpOnly, SameSite=Lax, and Secure in production. Sessions expire after eight hours. Logout invalidates the server session.
- Server-side role and linked-student checks apply to reads, writes, CSV exports, homework, and practice attempts. A submitted student ID cannot override the signed-in student's identity.
- Same-origin checks and CSRF tokens protect mutations. Login throttling is persisted. User input is validated and rendered as escaped text; queries use bound parameters. Password changes invalidate other sessions; teacher resets invalidate all sessions for that account.
- Only the teacher can create or reset accounts. There is no public registration or automatic email recovery.
- Keep the `data` directory private. For a local backup, stop the server and copy the whole `data` directory together, including any SQLite WAL files. The source ZIP excludes the database and all sessions.
- This is a course project, not an independently audited school-management service. Before using actual student information, review the owner's workflow, configure private production accounts and persistent storage, and verify deployment with fictional records first.

## Tests

```sh
npm test
```

Five integration suites use an isolated temporary SQLite database. They cover authentication, CSRF and origin checks, role/data isolation, targeted assignments, submissions/review, test mark validation, attendance/date validation, quiz scoring and answer release, account creation, required password changes, session invalidation, reset/deletion and login throttling.

Chrome checks were also run at 1440px desktop, 768px tablet, and 390px / 320px mobile widths. All pages opened without JavaScript exceptions or page overflow; progress editing, homework creation/deletion, quiz feedback, parent read-only controls and mobile navigation worked. Local SQLite mode was tested on Node 26.7.0. The PostgreSQL hosting path has not been exercised against a live database.

## Publish later: GitHub repository + Render web service + PostgreSQL

The requester chose **build and test locally first**. No GitHub repository or public deployment has been created. The project PDF is a draft until its real live URL, repository URL and roll number are added.

GitHub Pages serves static sites; this portal also needs a running API and persistent database for genuine password authentication. Use GitHub to share the source and a Node web service such as Render for the complete application. Render's free web filesystem is ephemeral, so production mode **requires PostgreSQL** and refuses to run on local SQLite.

1. Create a GitHub repository, upload this folder's source (including dotfiles, excluding `data`, `.env`, caches and `node_modules`), and copy its URL. GitHub authentication was not available in this workspace.
2. Create an external persistent PostgreSQL database, for example Neon. Copy its connection string with TLS enabled. Check the provider's current free plan limits.
3. In Render, create a Web Service from that GitHub repository. Runtime: Node 24; build: `npm install --omit=dev`; start: `npm start`; health path: `/api/health`. The included `render.yaml` defines these settings. A PostgreSQL package (`pg`) is installed during the hosting build. Local use does not need it.
4. Set `NODE_ENV=production`, `DEMO_MODE=false`, `DATABASE_URL` to the PostgreSQL connection string, `TEACHER_EMAIL` to the teacher's private login, `TEACHER_PASSWORD` to a unique password of at least 12 characters, and `TEACHER_NAME=Snehlata Rahi`. Use the provider's secret environment settings, never source code. The server uses the hosting provider's `PORT` and binds to `0.0.0.0` in production.
5. Deploy. On an empty database, the app creates its tables and initial teacher account, with **no fictional students or demo logins**. Initialization variables only create the first teacher; change an existing teacher's password through Account settings. Keep owner recovery credentials in a password manager.
6. Open the returned HTTPS URL. Create fictional student/parent accounts first; verify private access from separate browsers, save records, restart the service and confirm persistence. Free services can sleep and have cold starts.
7. Put the actual HTTPS live URL and GitHub repository URL into the **same PDF write-up**, add your roll number, and name that final file `YourRollNo_WD_FinalProject.pdf`. Review every link before the one permitted submission.

Package downloads were unavailable from this workstation's network, so a PostgreSQL dependency lockfile was not generated. The dependency is pinned directly in `package.json`; run `npm install` and commit its generated lockfile when publishing. Production database connectivity and hosting remain unverified.

Official references: [GitHub Pages](https://pages.github.com/), [Render Node hosting](https://render.com/docs/deploy-node-express-app), [Render free-service storage limits](https://render.com/docs/free), [Neon connection setup](https://neon.com/docs/connect/connect-from-any-app), [Node SQLite](https://nodejs.org/api/sqlite.html).

## Project structure

```text
public/index.html   Entry page
public/styles.css   Responsive visual design and print styles
public/app.js       Role-aware interface, forms, charts and interactions
server.mjs          HTTP server, authentication, authorization and API
db.mjs              SQLite / PostgreSQL database adapter and schema
seed.mjs            Fictional local demonstration dataset
tests/api.test.mjs  Integration tests
render.yaml        Later deployment configuration
.env.example       Production setting names (not active credentials)
```

## Business discovery and AI use

The requester supplied the business name, Nagpur location, teacher name and permission confirmation. An independent owner interview was not conducted. The selected features and visual direction are proposed from the request; student details, curriculum and schedules are fictional. No logo was supplied or created: the business name is plain text. Confirm actual subjects, batches, contact details and owner feedback before publishing.

AI assisted requirements planning, UI/code generation, sample content, wireframes, documentation and test development. Thoughtful decisions included real server authentication, private linked accounts, no fabricated business testimonials or interview, no invented logo, persistent storage, and explicit publishing status.
