# Automated acceptance tests

From Git Bash at the repository root:

```bash
npm run test:acceptance
```

Install dependencies with `npm ci` on a fresh checkout. Docker Desktop must be
running, and Chrome or Edge must be installed. The runner detects the browser on
Windows, macOS and Linux; `GARAGE_TEST_BROWSER` can specify an executable if needed.
No development-account sign-in, existing Expo server or real `.env.local` is required.

## What the command does

1. Checks the local project/database identity and browser availability.
2. Starts this repository's local database container, creating it if absent, and
   applies pending local migrations. It never resets an existing database, uses
   `--linked`, or stops unrelated containers. Your local database stays available
   after the run. The first setup may download the required container images.
3. Exports an isolated web build with `.env` loading disabled, fixed synthetic
   backend configuration, separate temporary caches and an explicit configuration
   assertion. It preserves the normal development build/cache and server.
4. Runs formatting, lint, strict TypeScript and the complete automated app suite.
5. Runs the local PostgreSQL regression/RLS suite and the Work Plan/maintenance and
   Knowledge review and AI budget concurrency checks. SQL fixtures are transactional; concurrency
   scripts remove their disposable fixtures.
6. Exports the iOS Hermes bundle. This checks bundling, not a signed native build.
7. Starts a temporary loopback-only web server and a fresh headless browser profile.
   At 390px width it checks Reference navigation, URL validation/open intent, retained
   save identity/notes/Vehicle on retry, edit/archive/restore, Task context and Inbox
   Research context. It also checks S13/M50 independence, FR-S exclusion, evidence
   versus applicability, sources, conflicts and the Known Issue disclaimer. The expanded workflow checks sourced Work Plan suggestions, Later/Not relevant feedback, explicit acceptance with unchanged retry payloads, retained Task provenance, and source-template selection with an idempotent routine save.
8. Saves a summary, per-step logs and screenshots, then closes its server/browser and
   removes its temporary browser profile. Failures return a nonzero exit code;
   remaining steps are marked skipped rather than passed.

The Phase 6 browser flow also covers AI mode save/retry, rules with zero provider
calls, an explicit request with an Off fallback, retained Inbox text, and local
owner-checklist persistence/correction. AI calls are synthetic; no paid provider
is contacted. In the app, **More > Test the app** holds the consolidated manual
checklist. Browser tests leave physical iPhone acceptance pending.

The voice/source extension adds explicit stored-source excerpts, transcript failure
and retry, retained original audio, revision-safe editing and an unchanged-payload
lost-response save retry. It also creates a short synthetic WebM/Opus recording
inside the browser and inspects it with the server media parser. This uses no
microphone, garage audio or paid provider. The database suite separately verifies
curator-only unverified drafts, source/evidence guards, ownership, pagination and
late transcription results losing to manual edits or removed notes. Budget concurrency now competes
an Inbox text request against an audio request using the shared project cap.

The browser uses synthetic responses, not real garage accounts or automotive
claims. External browser network requests are blocked. Opening a saved URL is
checked as an attempted action without navigating to an external website. Actual
database behavior and cross-user isolation are verified separately against local
PostgreSQL. These are complementary checks, not a claim of a live authenticated
browser-to-Supabase integration test.

## Results

- `.expo/acceptance/report.md` — short pass/fail summary and device checks pending.
- `.expo/acceptance/report.json` — step status, timing, errors and browser coverage.
- `.expo/acceptance/*.log` — live command logs, including failures.
- `.expo/acceptance/reference-success.png`, `knowledge-success.png` — browser evidence.
- `.expo/acceptance/knowledge-work-success.png`, `knowledge-source-success.png`,
  `maintenance-template-success.png` - source-backed work and template flow.
- `.expo/acceptance/voice-transcript-success.png`, `source-assistance-success.png` -
  editable transcript and explicit saved-source excerpt flows.
- `.expo/acceptance/browser-failure.png` and `browser-failure.json` — saved when a
  browser check fails.

Reports update during the run. A failed prerequisite or timeout cannot produce a
passing report. The entire `.expo` directory is ignored by Git; no report/profile
or test credential belongs in a commit.

Metro excludes the generated export/cache directories from its file watcher, so
writing test artifacts does not trigger rebuild loops or Windows watcher errors.
The existing development server can remain running during acceptance checks.

Verified locally on 2026-12-22: the complete command passed with 224 app tests,
969 database assertions, both concurrency checks, both exports and the browser
workflow. A separate fresh local database also passed all 969 assertions before
its disposable container/volume were removed. No database was reset.

## CI

The `acceptance` job in `.github/workflows/ci.yml` runs the same command on pushes
to `main` and pull requests, using an isolated GitHub-hosted local database with no
Supabase credentials. It uploads only reports/logs/screenshots as `acceptance-results`
for seven days, including on failure. Generated app bundles, browser profiles and
environment files are excluded. This workflow configuration takes effect once the
changes are committed/pushed; a hosted CI run is not claimed by a local run.

The Phase 3-5 checkpoint is pushed in [draft PR #10](https://github.com/BreadBytesBytes/project-car-garage/pull/10),
and its [hosted CI run](https://github.com/BreadBytesBytes/project-car-garage/actions/runs/51189063057) passed.
The Phase 6 gateway checkpoint passed 239 app tests, 1,007 SQL assertions, three
concurrency checks, web/iOS exports and the browser flow. Its
[hosted CI run](https://github.com/BreadBytesBytes/project-car-garage/actions/runs/51192949204) passed.
The voice/source extension passes 263 app tests and 1,074 SQL assertions across 38
files. The complete local acceptance run also passed all three concurrency checks,
web/iOS exports and the expanded browser flow; a final local SQL run includes the
two additional removed-note lifecycle assertions added during review. See
[the batch verification](PHASE_6_VOICE_SOURCES.md) for development and pending checks.

The pinned Ubuntu image includes Chrome/Chromium/Edge, and the upload action uses
its documented artifact settings. See the [runner image inventory](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
and [upload-artifact documentation](https://github.com/actions/upload-artifact).

## What still needs a device

Physical iPhone keyboard/insets, camera/microphone capture/playback, VoiceOver and
larger text still need hands-on acceptance. Real notification delivery/taps and
native calendar permissions/create/update also need the iPhone build; the existing
mocked adapter tests and Hermes export do not establish OS behavior. The report
keeps these checks pending. Curated automotive source/factual review remains the
separate Knowledge content task.
