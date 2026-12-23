# Project Car Garage — V1 Implementation Backlog

Derived from `FUNCTIONAL_SPEC_V1.md`. This file defines the recommended build order. Requirement IDs and acceptance criteria remain authoritative in the functional spec.

## Backlog rules

- Build phases in order unless a dependency explicitly requires otherwise.
- Do not implement Future Ideas as part of V1.
- `Must` requirements define the V1 acceptance boundary.
- Prefer vertical slices that can be demonstrated on a physical phone.
- Add tests as each capability is built.
- Prioritize usability alongside feature work: run P4-04A after maintenance completion and before Events; reuse its shared UI patterns in later slices. Phase 7 remains the final accessibility and usability regression pass.
- AI/transcription are Phase 6; the application must already be useful before they are enabled.
- When a task materially changes an ADR or spec behavior, stop and record the proposed change before implementing it.
- Follow the owner-testing cadence below: implement and verify a complete approved batch before requesting hands-on acceptance; individual tasks do not require owner acknowledgement.

## Active delivery batch - Phase 6 voice and source assistance

**Owner direction (2026-12-23):** continue Phase 6 development without per-task approval/testing handoffs. Implement P6-03..06 as one connected batch, extend the in-app owner checklist, validate the zero-AI product and push the completed changes. Development authorization continues to exclude database resets and production modifications.

This slice adds explicit transcription of uploaded voice notes with retained audio, editable/retry-safe transcripts, owner-scoped voice browsing, source summaries as exact selected excerpts from retrieved text, optional administrative unverified Knowledge drafts, and optional less-obvious connections between existing Tasks after deterministic suggestions. Each operation has a disabled-by-default server policy and shares the existing monthly project budget. No provider credentials or paid calls are required to develop or validate the core flows. Source text must already be saved; no URL fetching, crawling or automatic transcription is introduced.

Implementation and automated validation are complete on `phase6/voice-and-sources`, based on the pushed gateway checkpoint `6935d20` ([draft PR #11](https://github.com/BreadBytesBytes/project-car-garage/pull/11)). The batch passes 263 app tests, 1,074 SQL assertions locally and in development, all three concurrency checks, web/iOS exports and the expanded mobile-width browser workflow. Both additive migrations and the updated gateway are deployed to development. Both earlier checkpoint PRs passed hosted CI. Live provider configuration and physical iPhone acceptance remain pending independently. See [the combined voice/source guide](PHASE_6_VOICE_SOURCES.md).

## Previous delivery batch - Phase 6 gateway and app validation

**Owner direction (2026-12-22):** proceed to Phase 6, consolidate testing/validation for when the owner can test in the app, and push the existing changes to GitHub. Phase 4/5 physical acceptance remains pending independently and does not block this batch. No database resets or production changes are authorized.

The first Phase 6 vertical slice covers P6-01, P6-02 and P6-07 together: server-enforced optional AI with a shared monthly estimate cap, rule-first advisory Inbox classification, Off/On-demand settings and an owner-only local validation checklist. Continue to P6-03..06 in the next slice; do not represent transcription or full Phase 6 acceptance as implemented by the gateway foundation. Provider credentials/model pricing and real iPhone acceptance remain separate external checks.

**Git checkpoint:** the Phase 3-5 work is committed as `ddc7afb` and pushed to `phase5/knowledge-references`, with [draft PR #10](https://github.com/BreadBytesBytes/project-car-garage/pull/10). Phase 6 development uses `phase6/optional-ai`. No merge to main is implied.

**Verified:** the first slice passes formatting/lint/strict types, 239 app tests, 1,007 local SQL assertions, all three concurrency checks, web/iOS Hermes exports and the expanded 390px browser flow. Both additive migrations and the authenticated Edge Function are deployed to development. All 1,007 development assertions were validated: the final 33 required a fresh temporary login after a connection authentication failure. The project policy stays disabled/unconfigured with a $5 USD monthly estimate cap; no paid provider calls were made. Physical owner checks remain pending. See [Phase 6 delivery and validation](PHASE_6_ACCEPTANCE.md).

## Previous delivery batch - Curated Knowledge and source-backed work

**Owner direction (2026-12-22):** finish P5-05..07 as one coherent batch with source-backed content, deterministic work suggestions, usability review and automated verification. Phase 6 and Future Ideas remain outside scope; no per-task owner acknowledgements are needed.

**Implementation verified:** seven traceable claims, two manual Street/Track Day templates, source-backed existing-Task suggestions, contextual feedback, transactional acceptance/history snapshots, retry-safe routine creation and cleaner Work Plan controls. The full local command passes 224 app tests and 969 SQL assertions, both concurrency checks, web/iOS Hermes exports and the expanded 390px browser flow. All 969 assertions also pass in a clean disposable database and linked development. Disposable resources are cleaned up. The new read endpoints reject anonymous requests. No reset or production mutation was performed.

**Content approved (2026-12-22):** the owner accepted the seven summaries with "I think it looks good." Guarded administrative review/publication is complete on development: 7 claims, 8 sources and 2 eligible manual templates; 5 High and 2 Moderate evidence labels. The post-publication full development suite passes all 969 assertions across 35 files. Applicability still governs what appears for each Vehicle. Physical iPhone/OS acceptance remains pending. See [the approved summaries and consolidated checklist](PHASE_5_ACCEPTANCE.md). Existing uncommitted work is preserved; no commit/push or hosted CI run is claimed.

## Previous delivery batch - Knowledge and private References foundation

**Owner direction (2026-12-22):** continue development in a coherent batch while
the consolidated Phase 4 physical-device checks remain pending.

Build P5-01 through P5-04 together: a separate curated Knowledge dataset and
restricted review/version/publish path; owner-private References with Inbox,
Vehicle and Task context; deterministic current-configuration applicability; and
source/evidence/applicability UI with explicit Known Issue and conflict notices.
Use existing shared controls and one clear save action. Validate ownership,
retry/failure behavior, publication restrictions and S13/M50 versus FR-S matching.
Apply tested migrations only to the already authorized linked development project,
without resets or production changes. Provide one integrated owner test guide.

P5-05's researched automotive seed content, P5-06 recommendations and P5-07's full
Phase 5 acceptance follow in the next batch. Do not invent published technical
claims to populate this batch. Phase 6 AI and Future Ideas remain outside scope.
P4-08/09 OS checks and P4-10 physical acceptance remain pending independently.

**Complete (2026-12-22):** P5-01..04 are implemented and deployed to the linked
development project. All 206 app tests pass; all 918 database assertions pass locally
and on development. The isolated browser and concurrent curation checks pass.
Reference context deletion preserves content across hosted cascade ordering and
validates its foreign keys at the transaction boundary. No reset, production
mutation, new dependency, automotive seed publication or physical acceptance is claimed.
See `docs/KNOWLEDGE_REFERENCES.md` for the combined walkthrough and contract.

**Automation follow-up (owner request, 2026-12-22):** `npm run test:acceptance`
passes the full local workflow: formatting/lint/types, 211 app tests, 918 database
assertions, both concurrency checks, isolated web/iOS exports and the 390px
References/Knowledge browser walkthrough including Task and Inbox context. Fresh
local-database creation/migration and all 918 assertions were also verified in a
separate disposable project, then its container/volume were removed. Generated
folders are excluded from Metro watching, and the normal local server remains
available on port 8082. CI is configured for PRs/main with report artifacts; no
hosted run or physical iPhone acceptance is claimed. No linked database, production
data or new dependencies were involved in this automation. See `docs/AUTOMATED_TESTS.md`.

## Previous delivery batch — Phase 4 Event workflow

**Owner direction (2026-12-21):** build larger, testable chunks and reduce the repeated
clicks/acknowledgements needed to supervise development or use the app. This changes
delivery cadence, not V1 scope or the requirement for explicit meaningful user actions.

**Current state (2026-12-21):** P4-01..06 and P4-04A are implemented. P4-07..09
are implemented, deployed to development and verified locally and on development.
P4-08/09 physical OS integration acceptance remains pending. P4-10 integration review
and the consolidated walkthrough are prepared; physical-device acceptance remains pending.
All existing uncommitted work is preserved. See `docs/PHASE_4_ACCEPTANCE.md`.

**Baseline recheck (2026-12-21):** `npm run check` passes all 178 app tests,
formatting and strict typechecking. Lint reports no errors and three warnings:
the intentional preparation retry dependency and duplicate Task type imports in
the domain entry point. The last database evidence remains 804 local assertions
and the linked-development runs recorded under P4-06; no database, browser or
physical-device verification was repeated during this planning review. No app
features, database schema or remote data changed in this review.

| Order | Work within this batch                                                         | Owner-visible result                                                                         |
| ----- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| 1     | Recheck the existing baseline and preserve its local work.                     | A stable starting point without losing existing changes.                                     |
| 2     | P4-07: Event Day, contextual capture and transactional Event completion/usage. | Prepare → use the Event checklist → record observations → complete → see maintenance update. |
| 3     | P4-08: notification presets, contextual permission and deep links.             | Reminders open the relevant record; denial leaves core workflows usable.                     |
| 4     | P4-09: user-triggered calendar actions for Events and dated Work Plans.        | Add/update calendar entries deliberately, with graceful permission handling.                 |
| 5     | P4-10: integration, interaction-friction review and acceptance preparation.    | One coherent build and one consolidated owner test session.                                  |

Apply the existing shared UI patterns during implementation. The friction review
covers Event preparation/day and the connected capture/planner/completion paths:

- Checklist status can be changed/undone from the list without opening a full editor
  for each ordinary toggle; title/timing editing remains available separately.
- An ordinary save has one clear action and passive feedback, without a second
  success acknowledgement. Failures retain entries and display an actionable error.
- Carry confirmed Vehicle/Event/Work context forward instead of making the owner
  repeatedly choose it. Keep optional detail collapsed and omit repeated empty panels.
- Task selection and Event-blocker selection are explicit user actions; selecting a
  blocker is itself its confirmation, without an additional acknowledgement dialog.
- Keep controlled deletion, history-changing completion, and contextual OS permission
  decisions deliberate. Fewer clicks must not auto-create records or infer facts.

**Execution:** proceed between P4-07, P4-08 and P4-09 without per-task "continue"
requests or device acceptance gates. Keep focused task-level changes, tests and review.
If an external/device prerequisite blocks one integration, finish independent work
and report that limitation together at handoff; never label a blocked integration done.
Existing development-project authorization does not permit a reset or production changes.

**Handoff:** run applicable formatting/lint/typecheck/tests, database ownership/retry
checks and browser/integration checks, then provide one walkthrough covering Event
creation/preparation, Event Day capture, completion/maintenance, reminders/deep links
and calendar actions. Consolidate the outstanding keyboard, physical media, permissions,
VoiceOver/larger-text and usability checks into that session. Keep P4-10 physical
acceptance pending until device results are recorded.

**Boundary:** the next owner checkpoint is this Phase 4 batch handoff. Phase 5
Knowledge, Phase 6 AI/transcription and Future Ideas are outside this batch.

## Status vocabulary

Use one of: `TODO`, `IN PROGRESS`, `BLOCKED`, `DONE`, `DESCOPED`.

---

# Phase 0 — Foundation

**Goal:** A secure, testable Expo/Supabase repository with authentication, navigation shell, migrations, RLS, CI, and developer controls. Do not implement Garage features beyond the minimum needed to prove the foundation.

### P0-01 — Initialize monorepo and tooling

- **Status:** DONE
- **Depends on:** none
- **Related:** ADR-001..004, ADR-020, ADR-024; NFR-009..010
- **Work:**
  - Initialize Git repository/project workspace.
  - Create `apps/mobile`, `packages/domain`, `packages/database`, `packages/recommendation-engine`, `packages/knowledge`, `packages/ai`, `packages/ui`, `packages/shared`, `supabase/migrations`, `supabase/functions`.
  - Initialize Expo + React Native + TypeScript + Expo Router in `apps/mobile`.
  - Configure package manager/workspaces and shared TypeScript config.
  - Add `.gitignore`, `.env.example`, formatting/lint config.
- **Tests/checks:** clean install; Expo boots; typecheck/lint commands run.
- **Done when:** a fresh clone can install dependencies and start the mobile/web shell from documented commands.

### P0-02 — Establish CI quality gates

- **Status:** DONE
- **Depends on:** P0-01
- **Related:** NFR-003, NFR-009; Section 17
- **Work:** add CI workflow for install, format check, lint, typecheck, unit tests; no deployment required yet.
- **Tests/checks:** intentionally fail one check locally to verify the script exits non-zero; then restore green state.
- **Done when:** pull requests can be automatically checked for baseline code quality.

### P0-03 — Create Supabase development project and project configuration

- **Status:** DONE
- **Depends on:** P0-01
- **Related:** ADR-003; Section 18
- **Work:** create free Supabase project; add project-scoped Supabase CLI dependency; initialize `supabase/`; document environment variables; do not commit secrets.
- **Tests/checks:** CLI can connect/link to development project; generated config is committed where safe.
- **Done when:** migrations can be applied predictably from the repository.

### P0-04 — Implement authentication foundation

- **Status:** DONE
- **Depends on:** P0-03
- **FR/AC:** FR-ACC-001, FR-ACC-002, FR-ACC-003, FR-ACC-008; AC-001
- **Work:** email/password signup/sign-in/sign-out; authenticated route boundary; create default `My Garage` on account setup.
- **Tests/checks:** auth service unit/integration tests; unauthenticated user cannot access authenticated screens.
- **Done when:** a new account reaches authenticated app shell and owns one default Garage.

### P0-04A — Complete account recovery and credential management

- **Status:** DONE
- **Depends on:** P0-04
- **FR/AC:** FR-ACC-002; FR-SET-001; Security 14.1
- **Work:** password-reset request and native return link; set a recovered password; resend signup confirmation; authenticated email/password updates; neutral signed-out responses that do not reveal whether an account exists.
- **Tests/checks:** auth service and recovery-link parser tests; protected account route; manual email delivery and native deep-link checks on a physical device.
- **Done when:** a user can recover a known-email account and manage credentials without exposing account existence or putting privileged credentials in the client.

### P0-05 — Create first database migration set and ownership model

- **Status:** DONE
- **Depends on:** P0-03
- **FR/AC:** FR-ACC-001..007; Security 14.1
- **Work:** create initial profile/garage ownership tables and common timestamps/UUID conventions; define archive/delete patterns.
- **Tests/checks:** migration applies from empty DB; down/reset path documented if used.
- **Done when:** ownership foundation exists before feature tables are added.

### P0-06 — Implement Row Level Security baseline and isolation tests

- **Status:** DONE
- **Depends on:** P0-05
- **FR/AC:** FR-SET-009; AC-012; NFR-008
- **Work:** enable RLS on exposed user-owned tables; policies based on authenticated ownership; create repeatable cross-user isolation tests.
- **Tests/checks:** User A cannot select/update/delete User B rows using client credentials.
- **Done when:** AC-012 is automated for current tables and pattern is documented for future tables.

### P0-07 — Build five-tab navigation shell + More + Quick Add placeholder

- **Status:** DONE
- **Depends on:** P0-01, P0-04
- **FR/AC:** FR-NAV-001, FR-NAV-002, FR-NAV-006, FR-NAV-008
- **Related:** ADR-024
- **Work:** bottom navigation: Garage, Work, Events, Parts, More; persistent Quick Add affordance; native back hierarchy; empty-state placeholders. Use gluestack-ui as the component foundation and keep shared product components and design tokens in `packages/ui`.
- **Tests/checks:** route tests/smoke navigation on physical device or emulator.
- **Done when:** all primary destinations exist without feature implementation.
- **Follow-up:** TODO — add a visible in-screen Back/Close button to the Quick Add placeholder; retain native header navigation.

### P0-08 — Add feature flag and developer/debug foundation

- **Status:** DONE
- **Depends on:** P0-04
- **FR/AC:** FR-SET-010
- **Work:** simple typed feature-flag service/config; private developer screen; flags for AI, native share, knowledge, debug scoring.
- **Tests/checks:** flag change can hide/show an experimental route or placeholder without code deletion.
- **Done when:** experimental features can be disabled safely.

### P0-09 — Create shared domain/service conventions

- **Status:** DONE
- **Depends on:** P0-01
- **Related:** Appendix B; NFR-009
- **Work:** define service result/error conventions, validation approach, domain types, repository/query boundary, UTC/timezone conventions.
- **Tests/checks:** representative domain type/validator tests.
- **Done when:** Phase 1 can implement features without putting domain logic inside screens.

### P0-10 — Foundation review checkpoint

- **Status:** DONE
- **Depends on:** P0-01..09
- **Related:** Phase 0 exit
- **Work:** run full checks; review secrets/RLS/navigation/dependency setup; update README setup commands.
- **Done when:** Codex `/review` or equivalent review finds no unresolved high-priority foundation issues and Phase 1 may begin.

---

# Phase 1 — Garage Core

**Goal:** Complete **AC-001** as the first vertical slice, then make Garage Home and Vehicle Overview useful with real persisted data.

### P1-01 — Vehicle schema and VehicleService

- **Status:** DONE
- **Depends on:** Phase 0
- **FR/AC:** FR-VEH-001..011; AC-001, AC-008
- **Work:** migrations/types/services for vehicles, mileage history, components, modifications, usage profiles; RLS policies.
- **Tests:** CRUD ownership; component swaps; mileage history append behavior.

### P1-02 — Manual vehicle onboarding vertical slice

- **Status:** DONE
- **Depends on:** P1-01
- **FR/AC:** FR-VEH-001..009; AC-001
- **Work:** manual year/make/model; stock/modified/swapped progressive disclosure; mileage; usage; optional modifications; skip advanced fields.
- **Tests:** user can add simple stock car in minimal flow; swapped path stores independent engine/chassis.
- **Done when:** **AC-001 passes on a physical phone.**

### P1-03 — VIN-assisted onboarding

- **Status:** DONE
- **Depends on:** P1-02
- **FR/AC:** FR-VEH-001, FR-VEH-002; ADR-006
- **Work:** vPIC adapter; VIN decode error/fallback handling; decoded identity flows into same confirmation screen as manual entry.
- **Tests:** mocked success/failure/partial VIN responses; manual edit always available.

### P1-04 — Vehicle configuration editor

- **Status:** DONE
- **Depends on:** P1-01, P1-02
- **FR/AC:** FR-VEH-003..008; AC-008
- **Work:** edit chassis/engine/transmission, original/swapped/unknown history, modifications, usage; preserve history fields.
- **Tests:** S13 + M50 configuration survives reload and remains distinct from VIN/original identity.

### P1-05 — Mileage update/history

- **Status:** DONE
- **Depends on:** P1-01
- **FR/AC:** FR-VEH-006
- **Work:** simple mileage update action; timestamped history; validation for obvious bad values while permitting corrections through controlled operation.
- **Tests:** updates append history; current mileage reflects latest accepted record.

### P1-06 — Initial maintenance-baseline data model placeholder

- **Status:** DONE
- **Depends on:** P1-01
- **FR/AC:** FR-VEH-009, FR-VEH-010
- **Work:** capture known/unknown/needs-attention/not-applicable baseline statuses without full recurring maintenance engine yet.
- **Tests:** unknown never auto-maps to overdue.

### P1-07 — Garage Home

- **Status:** DONE
- **Depends on:** P1-01
- **FR/AC:** FR-HOME-001..004
- **Work:** vehicle-centric cards, sorting scaffold by attention, event/parts counters as zero/placeholder until later phases, optional photo/nickname.
- **Tests:** multiple vehicles render in stable order; no health percentage exists.

### P1-08 — Vehicle Overview

- **Status:** DONE
- **Depends on:** P1-07
- **FR/AC:** FR-HOME-005..008
- **Work:** scrollable sections: Needs Attention, Current Work, Parts Ready, Upcoming Event, Maintenance, Recent History, configuration summary, Plan My Next Work Session placeholder.
- **Tests:** sections handle empty states and vehicle context correctly.

### P1-09 — Archive/delete vehicle flows

- **Status:** DONE
- **Depends on:** P1-01, P1-07
- **FR/AC:** FR-ACC-006, FR-ACC-007
- **Work:** archive removes from active default view while preserving data; delete uses controlled confirmation/service operation.
- **Tests:** archived vehicle remains retrievable; direct raw delete is not exposed through UI.

### P1-10 — Phase 1 acceptance/review

- **Status:** DONE
- **Depends on:** P1-01..09
- **Work:** execute AC-001; physical mobile test; verify RLS for vehicle tables; run review.

---

# Phase 2 — Capture & Work

**Goal:** Make the app useful during real garage work: quick capture, Issues, Tasks, deterministic readiness, Work Plans, Work Mode, photos, and voice recording.

### P2-01 — Inbox schema and InboxService

- **Status:** DONE
- **Depends on:** Phase 1
- **FR/AC:** FR-INBOX-001..010; AC-002, AC-014
- **Work:** raw capture, context IDs, saved URL, attachments, classification metadata, processed/dismissed state; RLS.
- **Tests:** original raw capture persists after processing.

### P2-02 — Quick Add text + contextual capture

- **Status:** DONE
- **Depends on:** P2-01
- **FR/AC:** FR-INBOX-001..004, FR-INBOX-007
- **Work:** global Quick Add, inherited Vehicle/Event/Work context, immediate save, simple offline local queue path.
- **Tests:** capture from Garage and Vehicle contexts.

### P2-03 — Quick Add URL capture / private reference input

- **Status:** DONE
- **Depends on:** P2-01
- **FR/AC:** FR-INBOX-003, FR-INBOX-010; AC-014
- **Work:** paste URL, optional note, context, destination suggestion later; no metadata scraper required.
- **Tests:** valid/invalid URL handling; URL reopens.

### P2-04 — Media attachments: photos and voice recording

- **Status:** DONE
- **Depends on:** P2-01
- **FR/AC:** FR-INBOX-003; FR-SET-006; AC-010 partial
- **Work:** contextual permission requests; local-first attachment record; Expo audio recording/playback; photo capture/picker; pending upload state.
- **Tests:** recording works with AI disabled; offline local attachment survives app restart.

### P2-05 — Garage Inbox review and manual classification

- **Status:** DONE
- **Depends on:** P2-01..04
- **FR/AC:** FR-INBOX-005..009; AC-002
- **Work:** destinations Issue, Task, Part, Research, Note; advisory suggested type placeholder; process/dismiss; no Inbox Zero nagging.
- **Tests:** convert raw offline capture into Issue without losing source capture.

### P2-06 — Issue model and flows

- **Status:** DONE
- **Depends on:** P2-05
- **FR/AC:** FR-WORK-001..004; FR-HIST-007
- **Work:** Issue statuses; monitoring; notes/attachments; create Task from Issue; resolve/dismiss; no automatic diagnosis.
- **Tests:** one Issue → multiple Tasks; Task completion does not auto-resolve Issue.

### P2-07 — Task model, blockers, priorities, relations

- **Status:** DONE
- **Depends on:** P2-06
- **FR/AC:** FR-WORK-005..011
- **Work:** states/priorities; blockers; task relations; required/optional part relationship placeholder; tools/supplies list; duration bucket.
- **Tests:** dependency and blocker transitions; priority vocabulary.

### P2-08 — Deterministic Task readiness engine

- **Status:** DONE
- **Depends on:** P2-07
- **FR/AC:** FR-WORK-006; ADR-014
- **Work:** infer Ready/Blocked from known dependencies and required Part states; no AI.
- **Tests:** ordered required Part blocks; owned required Part can unblock when other blockers clear.

### P2-09 — Work Plan model and planner basics

- **Status:** DONE
- **Depends on:** P2-07
- **FR/AC:** FR-PLAN-001..006
- **Work:** create from Task/manual/Vehicle; sequence Tasks; optional date/time bucket; readiness; checklist steps distinct from Tasks.
- **Tests:** ordering/dependency consistency; descriptive readiness only.

### P2-10 — Deterministic recommendation engine v1

- **Status:** DONE
- **Depends on:** P2-07, P2-09
- **FR/AC:** FR-PLAN-003; Section 9; AC-003 foundation
- **Work:** configurable scoring for same access area, due maintenance placeholder, owned related Part placeholder, task relation, severity, event relevance; feedback table; top-three cap; reason strings.
- **Tests:** scoring deterministic; rejected suggestion suppressed in same context; AI never called.

### P2-11 — Work Mode

- **Status:** DONE
- **Depends on:** P2-09
- **FR/AC:** FR-PLAN-007..009
- **Work:** simplified large controls; Start; current Task/checklist; notes/photos/voice; Found Something; blocked/partial completion.
- **Tests:** Found Something inherits Work Plan context; incomplete Task can remain after finishing session.

### P2-12 — Phase 2 acceptance/review

- **Status:** DONE
- **Depends on:** P2-01..11
- **Work:** execute AC-002 and partial AC-003/004/010; garage-session physical-device test; offline capture test.
- **Automated evidence (2026-10-12):** 83 app checks and 330 linked pgTAP checks pass; web export succeeds; the linked database has no pending migrations. Deterministic recommendation/readiness and no-AI media checks pass.
- **Manual evidence (2026-10-12):** AC-002 passes on web: the exact required text saves offline, syncs after reconnect, converts to an Issue, and remains preserved as the source capture.
- **Physical-device evidence (2026-10-12):** Work Mode passes on iPhone with checklist interaction, note/photo/voice capture and playback, Found Something context, and partial completion that keeps unfinished work open.
- **Scoped deferrals:** full AC-003/004 awaits Parts integration in P3-04; AC-010 transcription awaits P6-03. Phase 2 covers their deterministic readiness/recommendation and no-AI recording foundations only.

---

# Phase 3 — Parts & History

**Goal:** Complete the Parts lifecycle, saved offers, transactional Work completion, historical records, attachments, and deterministic search.

### P3-01 — Part / VehiclePart schema and lifecycle

- **Status:** DONE
- **Depends on:** Phase 2
- **FR/AC:** FR-PART-001..006; AC-004
- **Work:** Part identity + vehicle-specific state; Wanted/Researching/Ordered/Owned/Installed and optional terminal states; fitment scope/status; task relations; RLS.
- **Tests:** lifecycle transition tests; part may exist without Task.
- **Evidence (2026-10-13):** PartService checks pass; 37 linked Parts lifecycle/RLS checks and the full 367-check database suite pass; the linked migration and database lint are clean apart from two pre-existing unused-variable warnings.

### P3-02 — Parts screens and Ready-to-Install UX

- **Status:** DONE
- **Depends on:** P3-01
- **FR/AC:** FR-PART-003..006
- **Work:** global and vehicle Parts views grouped by state; fast add; Ready to Install prominence.
- **Tests:** filters/status counts and context.
- **Evidence (2026-10-13):** Parts list, fast-add, detail, fitment and Task-association flows pass focused coverage; the full 89-test app suite, formatting, lint, strict typecheck and production web export pass.

### P3-03 — Manual retailer offers and delivered cost

- **Status:** DONE
- **Depends on:** P3-01
- **FR/AC:** FR-PART-007..011; AC-014
- **Work:** saved product URL, retailer/seller, item/shipping/tax/fees, destination region, delivery estimate; compute known delivered total; no retailer API dependency.
- **Tests:** partial cost data handled without false total; shopping location stores only minimal location.
- **Evidence (2026-10-13):** Manual offers, reopenable URLs, honest partial/complete delivered-cost labels, minimal saved destination, explicit purchase recording and owner isolation pass the full 94-test app suite and linked 393-assertion pgTAP suite; formatting, lint, strict typecheck, migration dry-run, database lint and production web export pass. Database lint retains only two pre-existing unused-variable warnings outside P3-03.
- **Deferred UX follow-up (not V1):** URL/order-assisted Part intake and broader minimum-typing prefill are recorded in `FUTURE_IDEAS.md`; extracted values must remain editable and must never invent fitment, compatibility, cost, or safety-critical data.

### P3-04 — Integrate Parts with Task readiness and recommendations

- **Status:** DONE
- **Depends on:** P3-01, P2-08, P2-10
- **FR/AC:** FR-WORK-006, FR-PLAN-003, FR-PART-012; AC-003, AC-004
- **Work:** owned required Parts contribute readiness; owned related Parts contribute recommendation score/reason.
- **Tests:** **AC-003** wheel studs/lug nuts case without AI; **AC-004** ordered→owned readiness case.
- **Evidence (2026-10-13):** Confirmed Part names/states now explain Task readiness; ordered required Parts block, received/Owned Parts promote eligible Tasks to Ready, and Owned related Parts add the deterministic human-readable recommendation reason. The wheel-stud/lug-nut/brake-inspection and ordered→Owned acceptance scenarios pass the full 96-test app suite and linked 416-assertion pgTAP suite; formatting, lint, strict typecheck, migration dry-run, database lint and production web export pass. Database lint retains only two pre-existing unused-variable warnings outside P3-04.

### P3-05 — WorkRecord/Attachment/Note persistence

- **Status:** DONE
- **Depends on:** P2-11
- **FR/AC:** FR-HIST-001..006
- **Work:** historical records; generic attachments; notes and audio linkage; preserve installed/removed history.
- **Tests:** attachment ownership/RLS; historical state not overwritten by current configuration edits.
- **Evidence (2026-10-13):** Added owner-scoped Work Records with immutable Task/Part snapshots, generic attachment targets, text/audio Notes, and append-only Vehicle Part lifecycle events. Linked pgTAP proves cross-user isolation, controlled writes, preserved snapshots across configuration edits, ordered Ownedâ†’Installedâ†’Removed history, and safe permanent Vehicle deletion. Formatting, lint, strict typecheck, all 100 app tests, all 449 linked database assertions, migration dry-run, database lint, and production web export pass; database lint retains only two pre-existing unused-variable warnings outside P3-05.

### P3-06 — Transactional `completeWorkPlan`

- **Status:** DONE
- **Depends on:** P3-01, P3-05, P2-09
- **FR/AC:** FR-PLAN-010, FR-WORK-012, FR-PART-012; AC-005
- **Work:** server-side business operation updates selected Tasks, installed Parts, Work Records, mileage, applicable maintenance hooks/event readiness hooks; partial completion supported.
- **Tests:** integration test rollback on failure; idempotency/retry strategy; **AC-005**.
- **Evidence (2026-10-13):** Work Mode now explicitly selects completed Tasks and installed Owned Parts, with optional mileage, duration, and notes. One owner-scoped, advisory-locked database operation creates immutable Work Record snapshots, attaches session notes/media, updates mileage, completes only selected Tasks, installs selected Parts, refreshes current dependency readiness, and closes the Work Plan without resolving Issues; retries return the original record without duplicates and invalid input rolls back. No Maintenance/Event entities exist yet, so there are no applicable Phase 4 recalculation hooks. Formatting, lint, strict typecheck, all 101 app tests, all 469 linked database assertions, migration dry-run, database lint, and production web export pass; database lint retains only two pre-existing unused-variable warnings outside P3-06.

### P3-07 — Vehicle History timeline

- **Status:** DONE
- **Depends on:** P3-05, P3-06
- **FR/AC:** FR-HIST-001..010
- **Work:** meaningful timeline; filters; Work/Issue/Part/config changes; no low-value audit noise; correction operation.
- **Tests:** timeline order; correction preserves valid relationships.
- **Evidence (2026-10-14):** Owner-scoped meaningful timeline, type filters, configuration snapshots, Work Record media detail and audited descriptive corrections pass the app/database suites. The user reported the mobile walkthrough looked good and explicitly confirmed the shared keyboard-scrolling fix on iPhone. Detailed scope and verification are recorded in `PHASE_3_ACCEPTANCE.md`.

### P3-08 — Deterministic global search v1

- **Status:** DONE
- **Depends on:** P3-05
- **FR/AC:** FR-NAV-003, FR-NAV-004, FR-HIST-008; AC-013
- **Work:** PostgreSQL search over available Vehicles/Issues/Tasks/Work Plans/Parts/part numbers/records/notes/URLs; vehicle-scoped search.
- **Tests:** **AC-013** for currently implemented entity types.
- **Evidence (2026-10-14):** RLS-protected PostgreSQL full-text/literal search covers existing Vehicles, Issues, Tasks, Work Plans, Parts/part numbers, Work Records and historical snapshots, configuration history, notes/available transcripts, and saved URLs. Vehicle scope, garage broadening, deterministic ordering, result limits, processed capture reopening, and owner isolation pass locally and on the linked development project. Future-entity coverage remains scoped to its own phases.

### P3-09 — Phase 3 acceptance/review

- **Status:** DONE
- **Depends on:** P3-01..08
- **Work:** run AC-003, AC-004, AC-005, AC-010 partial, AC-013 partial, AC-014; security/retry review.
- **Evidence (2026-10-14):** Scoped acceptance and focused review are recorded in `PHASE_3_ACCEPTANCE.md`. Fixed delayed Work Mode media linking/Issue conversion, voice retry/replay, competing Work Plan completions for one Vehicle, and controlled Vehicle deletion with Work Plan/Issue relationships. Formatting, lint, strict typecheck, 114 app tests, 548 local and linked pgTAP assertions, a real local two-session completion check, repair backfill checks, targeted secret scan, and production web export pass. Application database lint retains two pre-existing unused-variable warnings. Phase 4 Maintenance/Event hooks and Phase 6 new transcription are explicit deferrals; physical Android and adverse-device/network cases remain for the later acceptance pass.

---

# Phase 4 — Maintenance & Events

**Goal:** Make maintenance and event preparation interact with Work and Parts deterministically.

### P4-01 — Maintenance rule/instance schema and calculation engine

- **Status:** DONE
- **Depends on:** Phase 3
- **FR/AC:** FR-MAINT-001..012
- **Work:** origin/source/version; mileage/time/event/manual/combined triggers; component scope; unknown/current/due states; deterministic calculator.
- **Tests:** interval boundaries; combined trigger; unknown ≠ overdue.
- **Evidence:** versioned origin/source/schedule snapshots; owner-isolated rules and instances; transactional rule creation; deterministic mileage/time/completed-Event/manual/combined calculation and current-component applicability. All 131 app tests and 585 database assertions pass locally and against linked development; formatting/lint/typecheck/web export pass. Migration applied to linked development without reset. See `docs/MAINTENANCE_ENGINE.md` for semantics and the P4-02/P4-03/P4-04/P4-07 integration boundaries.

### P4-02 — Maintenance baseline and previous-service flow

- **Status:** DONE
- **Depends on:** P4-01, P1-06
- **FR/AC:** FR-MAINT-003..004
- **Work:** upgrade Phase 1 baseline into real rules/instances; record previous service; personalized interval override preserving source recommendation.
- **Tests:** baseline recalculation.
- **Evidence:** Vehicle baseline forms; existing classifications backfilled into linked manual routines without invented intervals; timezone-correct partial previous-service entry; explicit unknown/attention/not-applicable behavior; transactional pending-instance replacement with stale-edit rejection; interval overrides and source-schedule restoration preserving provenance. All 140 app tests pass; all 629 database assertions pass locally and against linked development; formatting/lint/typecheck/web export pass. Development migration applied without reset. Physical iPhone smoke steps are in `docs/MAINTENANCE_ENGINE.md` and remain to be confirmed on device.

### P4-03 — Maintenance UI + Why view + inspection outcomes

- **Status:** DONE
- **Depends on:** P4-01
- **FR/AC:** FR-MAINT-009..011
- **Work:** due/upcoming/current/unknown presentation; Why source/schedule/last completion; Good/Monitor/Needs Attention inspection results.
- **Tests:** source displayed; Needs Attention can offer Issue creation without auto-diagnosis.
- **Evidence:** Vehicle Maintenance status groups and explicit upcoming view window; per-item Why source/version/original schedule/last service/applicability/reasons; distinct manual Service/Inspection creation; immutable owner-isolated Good/Monitor/Needs Attention observations; retained retry IDs and stale-edit protection; editable owner-checked Issue prefill only creates on explicit Create Issue. Observations do not complete maintenance or reset intervals (P4-04). All 146 app tests and formatting/lint/typecheck/web export pass; all 653 database assertions pass locally and against linked development. Development migration applied without reset. See `docs/MAINTENANCE_ENGINE.md` for the pending physical-device smoke test.

### P4-04 — Complete Maintenance → WorkRecord → next instance

- **Status:** DONE
- **Depends on:** P4-01, P3-05
- **FR/AC:** FR-MAINT-010
- **Work:** server-side completion; WorkRecord; next instance calculation; Parts/consumables attachment.
- **Tests:** repeated interval generation.
- **Evidence:** owner-checked transactional completion creates one standalone Work Record and next pending instance with confirmed UTC/date/mileage/unit anchors; selected Owned Parts become Installed with lifecycle/history links; consumables remain ordinary work notes. Fresh inspection outcomes preserve Needs Attention for explicit Issue review without creating/resolving Issues. Exact retry payloads survive audited Work Record corrections; stale instances, components, mileage/units, cross-Vehicle Parts, and cross-operation request reuse are rejected. Historical schedule/source snapshots remain visible. All 150 app tests pass; all 704 database assertions pass locally and against linked development. Formatting/lint/typecheck/web export and iOS bundle checks pass. Two-session local completion/retry checks pass. Migration applied to development without reset; no new database lint warnings. See `docs/MAINTENANCE_ENGINE.md` for contracts and pending P4-04 iPhone smoke steps. Next: P4-04A usability checkpoint before Events.

### P4-04A — Core mobile usability and action hierarchy

- **Status:** DONE
- **Depends on:** P4-03, P4-04
- **FR/AC:** FR-HOME-001, FR-HOME-005..008; FR-INBOX-002..004; FR-NAV-006, FR-NAV-008..009; NFR-001, NFR-007
- **Priority / order:** complete immediately after P4-04, before P4-05. Owner iPhone feedback on 2026-10-15: screens feel crowded with empty sections, and Save is difficult to distinguish from other actions using the same color.
- **Work:**
  - Review Garage/Vehicle Overview, Maintenance/baseline/completion, Quick Add, and Issue/Task/Part/Work Plan forms on iPhone with both sparse and populated data.
  - Establish consistent primary Save/Create/Complete, secondary navigation/edit, selection, and destructive action treatments in the existing gluestack-based `packages/ui` components/tokens. Use labels, placement, and visual weight as well as color; make the primary action easy to find and reach with the keyboard open.
  - Reduce repeated empty cards, placeholder counters, and always-visible optional detail. Keep the spec-required Vehicle Overview sections discoverable, with compact empty summaries and a useful next action; keep unknown facts and source/Why details available.
  - Simplify common capture/edit paths with progressive disclosure and existing confirmed context. Preserve explicit save/completion/Issue creation, validation, draft retention, and native Back/Cancel behavior.
- **Tests/checks:** focused screen tests for changed action/empty-state behavior; format/lint/typecheck/tests; physical iPhone walkthrough of capture → save, inspection → review Issue, and maintenance completion, including long forms, keyboard visibility, contrast, labels, and touch targets.
- **Done when:** primary actions are clearly distinct and reachable; sparse screens have useful next steps without repeated empty panels; common flows are easy to follow on iPhone; regression checks pass and device evidence is recorded. New feature screens reuse these patterns; P7-05 verifies accessibility and usability across the finished app.
- **Evidence:** shared gluestack Button tones distinguish primary, secondary, selection and destructive actions; controlled disclosures retain optional form fields, reveal them on validation errors and dismiss the keyboard before collapsing a focused field. Core creation/maintenance forms, Quick Add, Vehicle Overview/settings, Garage cards, media controls and Work Record correction adopt these patterns. Required summaries, Vehicle Parts access and explicit save/delete/Issue review behavior remain. All 158 tests, formatting, lint, strict typechecking and web export pass; iOS manifest/bundle return HTTP 200. Owner accepted the improvement (“Looks better, continue.”) on 2026-10-15, clearing this checkpoint for Events. The full VoiceOver/larger-text device matrix remains unconfirmed for P7-05; no broader device evidence is implied. See `docs/CORE_UI_USABILITY.md`.

### P4-05 — Event schema + EventTemplate system

- **Status:** DONE
- **Depends on:** Phase 3, P4-04A (usability checkpoint)
- **FR/AC:** FR-EVT-001..006; AC-006
- **Work:** event types, venue, URL, status, templates/checklist, phased target buckets, blocker confirmation.
- **Tests:** Event URL preserved; late-created event collapses phases appropriately.
- **Evidence (2026-10-15):** owned Events and versioned template snapshots, editable phased checklists, saved URLs, reversible cancellation and explicit Event-specific Task blocker confirmation. Events/Vehicle creation and Garage upcoming summaries use the shared mobile UI patterns; retries retain IDs/inputs and stale edits are rejected. Task/Inbox Event context is owner/Vehicle validated; controlled Vehicle deletion preserves capture content. All 163 app tests and 770 database assertions pass locally and against linked development; formatting/lint/typecheck, web export and iOS bundle checks pass. Migration applied to development without reset. Physical iPhone checks remain pending in `docs/EVENTS_FOUNDATION.md`. Combined preparation is P4-06; completion/usage is P4-07; calendar acceptance for AC-006 remains P4-09.

- **Create/date usability follow-up:** owner reported an apparently inactive Create Event action and requested calendar selection. Creation now shows specific validation/save errors beside its action, scrolls feedback into view, and handles request-ID failures visibly. Creation and editing share a date-only calendar picker. All 167 app tests pass; an isolated Edge walkthrough validates desktop/mobile navigation, picker selection, visible errors and safe retry with mocked responses. No database change. See `docs/EVENTS_FOUNDATION.md` for local web/iPhone testing.

### P4-06 — Event preparation engine

- **Status:** DONE
- **Depends on:** P4-01, P4-05, P2-10, P3-04
- **FR/AC:** FR-EVT-003..007
- **Work:** combine template, maintenance, open Issues/Tasks, Parts, blockers; no AI; Plan Remaining Prep passes Event context to planner.
- **Tests:** user-confirmed blocker behavior; completed recent maintenance is not redundantly required.
- **Evidence (2026-10-15):** deterministic preparation combines the existing checklist, current due maintenance/reasons/source, open observations/Tasks and owned/ordered Parts without duplicating source records or inferring blockers. Unknown history remains unknown; completed/current maintenance is excluded and completed confirmed Tasks clear the unresolved count. Collapsed review groups omit empty/zero summaries. Plan Remaining Prep inherits the owned Event/Vehicle, requires explicit Task selection and transactionally persists the Event link; ordinary creation remains compatible. Existing recommendations/feedback use Event-specific relevance with a historical Vehicle-scope guard; Work Mode Quick Add retains Event context. All 178 app tests and 804 local database assertions pass; linked development passed its full 800-assertion suite, then all 100 affected Event/template/planner assertions after the final private clock guard. Formatting/lint/typecheck, web export and iOS bundle checks pass. The isolated Edge walkthrough covers review, planning, persisted links, Quick Add context and blocker recalculation. Development migrations applied without reset or production changes. Physical iPhone acceptance remains pending; Work Plan creation retains its existing uncertain-response retry limitation. See `docs/EVENT_PREPARATION.md`. Next: P4-07.

### P4-07 — Event Day and event completion

- **Status:** DONE — implementation and development validation complete; physical acceptance tracked in P4-10
- **Depends on:** P4-05
- **FR/AC:** FR-EVT-009..011; AC-007
- **Work:** simplified checklist with direct reversible status toggles; Quick Add context; text/voice/photo observations; usage record on completion. Reuse confirmed context and keep one clear completion action with retained failure inputs.
- **Tests:** completion increments event count and can trigger maintenance due; **AC-007**.
- **Evidence (2026-12-21):** direct reversible checklist updates, contextual text/photo/voice capture review, transactional/idempotent usage and preserved historical URLs. Only actual completed motorsport participation feeds maintenance; no mileage or Task completion is invented. Owner isolation/retry assertions and AC-007 service/domain test pass. Migration applied to linked development; all 863 database assertions pass there, including all 38 completion assertions. See the consolidated evidence and pending device checks in `docs/PHASE_4_ACCEPTANCE.md`.

### P4-08 — Notifications and deep links

- **Status:** IN PROGRESS — implementation and development validation complete; physical notification delivery/tap acceptance pending
- **Depends on:** P4-01, P4-05
- **FR/AC:** FR-SET-002; FR-NAV-005; External Integrations 13.4
- **Work:** contextual permission; presets; maintenance/event/work reminders; taps open target route.
- **Tests:** permission denied gracefully; deep-link route test.
- **Evidence (2026-12-21):** owner-scoped presets/category settings, explicit per-device local opt-in, deterministic bounded reminders and owner-validated record routes. Duplicate refreshes serialize; changes cancel/reschedule, failed source reads retain reminders, Off/disable/sign-out clear owned schedules. Migration applied to linked development; all 21 account-timezone/ownership/preferences assertions pass there within the full 863-assertion suite. Anonymous Data API calls correctly return 401/42501. Native OS delivery/tap acceptance remains pending.

### P4-09 — Device calendar actions

- **Status:** IN PROGRESS — implementation and automated/browser checks complete; physical native acceptance pending
- **Depends on:** P4-05, P2-09
- **FR/AC:** FR-EVT-008; AC-006
- **Work:** user-triggered Add to Calendar for Event and dated Work Plan; contextual calendar permission.
- **Tests:** denied permission; successful create/update behavior as supported.
- **Evidence (2026-12-21):** Events and dated Work Plans expose explicit calendar actions. iOS returned IDs persist per owner/device for later explicit updates; denied/canceled/missing/uncertain saves retain garage data. Android form results without IDs report opened, with no false save/update claim. Web exports all-day ICS with stable UID and retained URL; an actual browser download passes. Expo SDK 57 calendar requires a native development build, not Expo Go; no physical/calendar build acceptance is claimed.

### P4-10 — Phase 4 acceptance/review

- **Status:** IN PROGRESS — automated integration and development validation complete; physical acceptance pending
- **Depends on:** P4-01..09, including P4-04A
- **Work:** execute AC-006 and AC-007; test notification fatigue basics; review/fix interaction friction across the connected Event/capture/planner/completion paths; prepare one consolidated owner walkthrough including physical Event Day and OS integration checks. Automated verification runs throughout P4-07..09; physical acceptance is recorded here rather than requested after every task.
- **Evidence (2026-12-21):** 195 app tests and 863 local database assertions pass, along with formatting, lint, strict typechecks, web export and iOS Hermes bundle export. The isolated mobile-width Edge walkthrough covers preparation/planning, direct Event Day toggles, inherited capture context, one completion action, saved notes, post-Event checklist, preferences and actual ICS download. After restoration, the linked development project became ACTIVE_HEALTHY; preview confirmed only the two new migrations, both applied successfully, and all 863 database assertions across 31 files passed. Anonymous notification RPC requests are rejected correctly. Local and linked development SQL lint have no new function issues; the same three pre-existing warnings remain. One owner checklist and recorded deployment commands are in `docs/PHASE_4_ACCEPTANCE.md`. No reset, production changes, physical acceptance or merge/commit is claimed.

---

# Phase 5 — Knowledge & Sources

**Goal:** Add a narrow, curated, source-backed knowledge system that can apply independently to chassis/engine/modifications and surface contextually.

### P5-01 — Knowledge schema and admin/seed path

- **Status:** DONE
- **Depends on:** Phase 4
- **FR/AC:** FR-KNOW-001..012; AC-009
- **Work:** KnowledgeSource, KnowledgeClaim, claim-source relations, applicability, evidence label, review/version/retire status; separate product dataset from user garage data.
- **Tests:** user cannot promote private reference into published knowledge through normal client path.
- **Evidence (2026-12-22):** separate Product Knowledge tables, authenticated published/retired reads and restricted service-role/admin curation. Draft → Review → Published → version/retire path enforces sources, applicability, review notes and authoritative support for High/safety-critical content. Published content/provenance is immutable; new versions reset review. Contradictory citations are retained, AI is not an evidence-source type, and concurrent metadata edits serialize against review. SQL/client privilege and local concurrent-session checks pass. No automotive claims are seeded. See `docs/KNOWLEDGE_REFERENCES.md`.

### P5-02 — Private References / Research integration

- **Status:** DONE
- **Depends on:** P2-03, P5-01
- **FR/AC:** FR-KNOW-009, FR-INBOX-010; AC-014
- **Work:** save forum/product/video/technical URLs privately; attach to vehicle/task/research; reopen originals.
- **Tests:** private by RLS; URLs survive history/context changes.
- **Evidence (2026-12-22):** private Reference create/search/detail/edit/archive/restore, inherited Vehicle/Task/Inbox context, retained URLs and original capture links. Inbox Research saves and marks its source processed atomically; legacy Research captures are retained. Stable IDs preserve unchanged retries and revisions reject stale edits. RLS/RPC tests reject cross-owner linkage/access. Hosted cascade-order regression is fixed with commit-checked context foreign keys; Vehicle/Task deletion clears links and preserves content, with explicit end-of-transaction integrity assertions. Browser flow and all local/development tests pass.

### P5-03 — Applicability resolver

- **Status:** DONE
- **Depends on:** P5-01, P1-04
- **FR/AC:** FR-KNOW-006; FR-MAINT-008; AC-008
- **Work:** exact/likely/related applicability across platform/chassis/engine/transmission/modification/usage.
- **Tests:** S13/M50 receives M50 claim independently of S13 claim; stock FR-S does not receive M50 claim.
- **Evidence (2026-12-22):** deterministic grouped conditions across recorded platform/current chassis/engine/transmission, installed modifications and usage. Conditions within a group are AND; groups are alternatives, with declared Exact/Likely/Related specificity separate from evidence. Required unknowns, old components and planned modifications do not match; no VIN inference or fuzzy-family guessing. AC-008 domain and mobile-width browser checks pass for S13/M50 independence and FR-S exclusion.

### P5-04 — Knowledge UI and evidence presentation

- **Status:** DONE — implementation/automated acceptance complete; physical review remains P5-07
- **Depends on:** P5-01, P5-03
- **FR/AC:** FR-KNOW-002..008; AC-009
- **Work:** evidence label; applicability; original sources; Known Issue disclaimer; conflicting evidence presentation; contextual references.
- **Tests:** **AC-009**; AI is not listed as evidence.
- **Evidence (2026-12-22):** core Knowledge navigation replaces the experimental placeholder; searchable catalogue and claim detail show shared readable evidence/applicability labels, supporting/contradictory original sources, review/version/retirement state and explicit Known Issue/safety notices. Vehicle configuration and Task research expose contextual entry points. Empty states explain the next action without fabricated claims. AC-009 screen/browser checks, all 206 app tests, 918 local and development database assertions, web export and iOS Hermes export pass. New endpoints reject anonymous Data API requests. Existing three database lint warnings remain; no new function issues. Physical checks and P5-05..07 remain pending; one consolidated walkthrough is in `docs/KNOWLEDGE_REFERENCES.md`.

### P5-05 — Seed curated V1 dataset

- **Status:** DONE - owner-approved claims published to development; physical acceptance remains P5-07
- **Depends on:** P5-01
- **Related:** Appendix C
- **Work:** small traceable dataset for 2013 FR-S/BRZ/FA20; Street + Track Day templates; Autocross template; S13/M50 applicability test content; wheel/hub/brakes, suspension/alignment, fluids relationships.
- **Tests:** every published claim has source and applicability; community claims labeled appropriately.
- **Evidence (2026-12-22):** Seven claims were prepared as Unverified Drafts with eight traceable sources, grouped applicability and source/reuse notes, then published after the owner approved their content and evidence labels. Both manual Street/Track Day templates are active on development; current components and recorded usage are checked before selection and again before Save. Template versions inherit into draft claim versions. The existing Autocross checklist is reused unchanged. Source verification does not fabricate the required human review. See `docs/PHASE_5_ACCEPTANCE.md` for the concrete content review.

- **Publication (2026-12-22):** owner approval is recorded in the seven claim reviews. Exact catalogue/provenance checks preceded one atomic development publication; 7 reviewed claims and 2 template records are active. No operational work or schedule was auto-created.

### P5-06 — Knowledge-aware deterministic recommendations

- **Status:** DONE - implementation/automated acceptance; approved catalogue active on development
- **Depends on:** P5-03, P2-10
- **FR/AC:** Section 9; FR-KNOW-011
- **Work:** knowledge can contribute a reason/candidate but never auto-create Task/Maintenance; source link preserved.
- **Tests:** recommendation requires user action to become stateful work.
- **Evidence (2026-12-22):** Curated work-area relationships enrich existing Task candidates through the established deterministic engine. Confirmed work always ranks above Knowledge-only candidates, weights are configurable, and the three-suggestion cap is preserved. Retired/unverified/mismatched claims are filtered, feedback is owner/context scoped, and explicit acceptance snapshots citations transactionally with plan membership. Task details and completed Work Records retain claim versions and original URLs. Completed plans reject new work, and exact retries cannot rewrite accepted source sets. No Task/routine/Event blocker is auto-created and no LLM is called. SQL/RLS and browser checks pass.

### P5-07 — Phase 5 acceptance/review

- **Status:** IN PROGRESS - source approval/publication and automated review complete; physical evidence pending
- **Depends on:** P5-01..06
- **Work:** execute AC-008 and AC-009; source/licensing review of seed data.
- **Evidence (2026-12-22):** The full local acceptance command passes 224 app tests, formatting/lint/types, 969 SQL assertions across 35 files, both concurrency checks, web/iOS Hermes exports and the expanded 390px browser workflow. A separate fresh database passes all 969 assertions and is cleaned up. The six migrations are applied to linked development, where all 969 assertions pass; anonymous new read endpoints are denied. Work Plan optional pickers are collapsed, empty suggestion panels omitted, and secondary controls use secondary tones. Routine creation retries use a stable request ID and preserve one instance; changed payloads report a reload conflict. Physical/VoiceOver/OS acceptance remains pending; owner-approved seed publication is complete; no signed native build, commit/push or hosted CI run is claimed.

---

# Phase 6 — Optional AI & Transcription

**Goal:** Add low-frequency AI enhancements only after the zero-AI product is already working.

### P6-01 — AI Gateway and server-side budget policy

- **Status:** IMPLEMENTED and automated validation passed; live provider configuration pending
- **Depends on:** Phase 5
- **FR/AC:** FR-SET-003..005; Section 10; AC-011
- **Work:** provider interface; permitted-operation registry; model/input/output limits; cache hook; usage/cost table; monthly cap; graceful fallback.
- **Tests:** disabled mode; exhausted budget; provider error; no expensive silent fallback; **AC-011**.
- **Delivery:** authenticated Edge Function, provider interface, classification-only operation registry, fixed configured model, UTF-8/output caps, owner-scoped stable cache, token/cost ledger and serialized project-wide reservations. Unknown charges retain their reserve; no automatic provider retry/fallback. No client secret or paid default model.

### P6-02 — Rule-first Inbox classification + optional AI fallback

- **Status:** IMPLEMENTED and automated validation passed; live provider check pending
- **Depends on:** P6-01, P2-05
- **FR/AC:** FR-INBOX-006
- **Work:** deterministic keyword/heuristic classifier; low-confidence optional AI structured output; advisory only.
- **Tests:** obvious inputs never call AI; ambiguous output validated before display.
- **Delivery:** intent rules run with zero network/model calls. Ambiguous captures offer an explicit text-sharing action with advisory, schema-checked results. No destination, diagnosis, Task or other garage state is changed by a suggestion.

### P6-03 — On-demand transcription

- **Status:** IMPLEMENTED and automated validation passed; live provider/iPhone acceptance pending
- **Depends on:** P6-01, P2-04
- **FR/AC:** FR-SET-006..008; AC-010
- **Work:** TranscriptionProvider abstraction; explicit Transcribe action; editable transcript; original audio retained; retry/failure behavior.
- **Tests:** **AC-010** end-to-end; audio remains playable if transcription fails.
- **Delivery:** More > Voice notes and shared saved-attachment playback expose explicit transcription and revision-guarded editing. Audio remains authoritative. Server-fetched M4A/AAC, WebM/Opus and PCM WAV are inspected within byte/duration limits; text/audio requests share serialized budget reservations. Failed requests retain uncertain charges; manual edits win over late machine results. No automatic transcription or dedicated transcript search is added.

### P6-04 — On-demand source summarization

- **Status:** IMPLEMENTED and automated validation passed; live provider acceptance pending
- **Depends on:** P6-01, P5-04
- **FR/AC:** Section 10.3; FR-KNOW-005
- **Work:** retrieved sources only; cache stable summary; label AI-assisted; sources remain primary/evidence independent.
- **Tests:** no source = no unsupported technical summary; summary never changes evidence label by itself.
- **Delivery:** opt-in source-excerpt summaries on References and non-safety-critical published Knowledge. Only exact text and IDs from retrieved, bounded source context are accepted; links and existing evidence remain primary. Bare URLs and missing source text return a fallback. Safety-critical subjects retain the original authoritative instructions. No linked page is fetched automatically.

### P6-05 — Optional candidate Knowledge Claim extraction

- **Status:** IMPLEMENTED and automated validation passed; curator/provider configuration pending
- **Depends on:** P6-01, P5-01
- **FR/AC:** Section 10.3; Knowledge lifecycle
- **Work:** structured draft candidate only; admin review required; no auto-publish.
- **Tests:** extracted claim status is Draft and has source linkage.
- **Delivery:** an explicit authenticated curator operation and development-only helper select one exact excerpt from administrator-supplied source text. The existing Knowledge lifecycle receives an unverified safety-conservative Draft with a context citation; no applicability, review or supporting evidence is invented. Only trusted app metadata grants curator access. Reviewed/removed cached candidates are not silently recreated. There is no autonomous ingestion pipeline or normal-owner curation UI.

### P6-06 — Optional less-obvious related-work reasoning

- **Status:** IMPLEMENTED and automated validation passed; live provider acceptance pending
- **Depends on:** P6-01, P2-10
- **FR/AC:** Section 10.3
- **Work:** only after deterministic candidates; bounded context; advisory; label reason source; no silent state mutation.
- **Tests:** AI disabled path identical to deterministic product; accepted suggestion still requires user action.
- **Delivery:** an optional collapsed Work Plan section compares at most three planned Tasks and five remaining existing candidates. The existing deterministic rules run first and their confirmed suggestions are excluded. Up to three AI-assisted connections require exact saved quotes and valid IDs. Add existing Task/Later/Not relevant remain explicit, use the existing service/transaction paths and store ordinary feedback. AI changes no readiness, due date, maintenance, blocker or Task lifecycle by itself.

### P6-07 — AI settings/usage/debug UI

- **Status:** IMPLEMENTED and automated validation passed; owner acceptance pending
- **Depends on:** P6-01
- **FR/AC:** FR-SET-003..005, FR-SET-010
- **Work:** Off/On-demand/Enhanced if enabled; usage estimate; private budget/debug controls.
- **Tests:** toggles enforced server-side, not merely hidden client UI.
- **Delivery:** More > Optional AI saves Off/On-demand on the server, shows project cap/remaining and own reserved/estimated usage, and retains failed selections. The old session-only AI flag is replaced by this authoritative settings link. More > Test the app consolidates owner checks, keeps physical acceptance explicit and saves reversible results per account on the device.

### P6-08 — Phase 6 acceptance/review

- **Status:** Automated acceptance and development validation passed; physical and live-provider acceptance pending
- **Depends on:** P6-01..07
- **Work:** execute AC-010, AC-011; verify zero-AI regression suite still passes.

---

# Phase 7 — Offline Recovery, Accessibility, Acceptance, and Private Beta

**Goal:** Turn the feature-complete implementation into a robust private V1.

### P7-01 — SQLite cache model and hydration

- **Status:** TODO
- **Depends on:** earlier phases
- **FR/AC:** Section 12; NFR-002..003
- **Work:** cache vehicles/config summary, open Tasks/Work Plans, Events/checklists, Parts, Maintenance summary, recent history.
- **Tests:** primary cached screens render while offline after prior sync.

### P7-02 — Pending operation queue and retry

- **Status:** TODO
- **Depends on:** P7-01
- **FR/AC:** Section 12; AC-002
- **Work:** queued supported mutations, retry_count/last_error, last-write-wins for ordinary fields; append-oriented history.
- **Tests:** kill network during Quick Add, mileage update, checklist, Issue creation; recover without data loss.

### P7-03 — Media upload recovery

- **Status:** TODO
- **Depends on:** P2-04, P7-02
- **FR/AC:** Sections 10.6, 12.6
- **Work:** local file first; pending upload; retry after reconnect/restart; avoid dangling user-visible loss.
- **Tests:** photo and voice note captured offline then uploaded later.

### P7-04 — Transaction boundary/offline safeguards

- **Status:** TODO
- **Depends on:** P3-06, P7-02
- **Related:** Section 12.5
- **Work:** prevent unsafe multi-entity completion offline when transactional semantics cannot be guaranteed; provide clear queued/online-required UX.
- **Tests:** no partial Work Plan completion corruption.

### P7-05 — Accessibility pass

- **Status:** TODO
- **Depends on:** feature-complete UI
- **FR/AC:** FR-NAV-009; NFR-007
- **Work:** touch targets, screen-reader labels, contrast, dynamic text where practical, status not color-only, Work/Event mode usability. Recheck P4-04A action hierarchy, compact empty states, and keyboard-accessible primary actions across all later feature screens.
- **Tests:** accessibility inspection on primary journeys.

### P7-06 — Permissions/privacy/security pass

- **Status:** TODO
- **Depends on:** all features
- **FR/AC:** FR-ACC-005; FR-SET-009; Section 14; AC-012
- **Work:** contextual camera/mic/notification/calendar prompts; secret scan; RLS complete; VIN/private defaults; minimal shopping location.
- **Tests:** full RLS suite; denied-permission flows.

### P7-07 — Complete global search coverage

- **Status:** TODO
- **Depends on:** all searchable feature phases
- **FR/AC:** FR-NAV-003..004; AC-013
- **Work:** include Maintenance, Events, Research/References, Knowledge Claims, transcripts when present.
- **Tests:** final AC-013 matrix.

### P7-08 — Seed/demo/private-beta data

- **Status:** TODO
- **Depends on:** feature complete
- **Related:** Appendix C
- **Work:** repeatable dev seed for FR-S example, S13/M50 swapped example, parts/work/event/maintenance/knowledge scenarios; never use real private production data in tests.
- **Tests:** reset/seed works predictably.

### P7-09 — Execute acceptance criteria AC-001 through AC-014

- **Status:** TODO
- **Depends on:** P7-01..08
- **Work:** maintain an acceptance-results checklist with automated/manual evidence; fix blockers rather than waiving Must behavior silently.
- **Done when:** all V1 Must acceptance criteria pass or an explicitly approved spec change exists.

### P7-10 — Private V1 release checklist

- **Status:** TODO
- **Depends on:** P7-09
- **Work:** build/run on primary phone; verify backup/recovery expectations; verify Supabase usage/free-tier state; AI budget configured; developer flags correct; no Future Idea accidentally enabled; final Codex review.
- **Done when:** owner can use the app for a real garage/work/event cycle.

---

# Recommended Codex task sequence

Build coherent batches within a phase; the active batch above takes precedence over
the starter examples below. Keep implementation steps focused without requiring a
separate owner handoff for each one. Suggested initial granularity:

1. P0-01 + P0-02 only.
2. P0-03 through P0-06.
3. P0-07 through P0-10.
4. P1-01 + P1-02 — first vertical slice / AC-001.
5. Remaining Phase 1 in 2–3 focused tasks.
6. Phase 2 in focused feature slices.
7. Continue phase by phase with an integrated review/owner-testing checkpoint at the agreed batch boundary.

For each delivery batch, include: “Read `AGENTS.md`, the active batch and task entries
in `docs/IMPLEMENTATION_BACKLOG.md`, and the referenced FR/AC in
`docs/FUNCTIONAL_SPEC_V1.md`. Implement and verify the agreed batch with focused
task-level changes. Continue within the batch without requiring owner acknowledgements;
provide one consolidated test handoff. Do not implement outside the batch.”

# First Codex planning prompt

```text
Read AGENTS.md, docs/FUNCTIONAL_SPEC_V1.md, docs/ADRS.md, docs/FUTURE_IDEAS.md, and docs/IMPLEMENTATION_BACKLOG.md.

Do not implement application code yet.

Review the implementation backlog for internal consistency with the Functional Spec. Identify only material blockers or contradictions. Do not promote Future Ideas into V1.

Then propose the exact file-level implementation plan for tasks P0-01 and P0-02 only, including commands you expect to run and tests/checks you will add. Stop for review before making code changes.
```

# First Codex implementation prompt

```text
Read AGENTS.md and the referenced specification/backlog files.

Implement P0-01 and P0-02 only. Do not begin P0-03 or any product feature.

Create the monorepo/tooling foundation and CI quality gates exactly within the locked V1 architecture. Keep changes minimal and documented. Do not add Future Ideas.

Run formatting, lint, typecheck, and tests. Review the final diff for scope creep and security issues. Report:
1. files created/changed,
2. checks run and results,
3. assumptions,
4. any deviation from the spec,
5. the next backlog task, without implementing it.
```
