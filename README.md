# Project Car Garage

Working repository for **Project Car Garage**, a mobile-first personal garage assistant for project, modified, performance, and motorsport vehicles.

> Working title only. This is not the final product brand.

## Product promise

Help an enthusiast answer:

1. What needs attention on my cars?
2. What should I work on next?
3. What other work makes sense while I am already there?
4. What parts, references, and preparation do I need?
5. What has already been done to the car?

The product must remain useful when every AI feature is disabled.

## Read before coding

- [`docs/FUNCTIONAL_SPEC_V1.md`](docs/FUNCTIONAL_SPEC_V1.md) — source of truth.
- [`docs/IMPLEMENTATION_BACKLOG.md`](docs/IMPLEMENTATION_BACKLOG.md) — ordered build plan.
- [`docs/ADRS.md`](docs/ADRS.md) — locked decisions.
- [`docs/FUTURE_IDEAS.md`](docs/FUTURE_IDEAS.md) — deferred scope.
- [`AGENTS.md`](AGENTS.md) — instructions for Codex/coding agents.

## V1 architecture

- Expo + React Native + TypeScript + Expo Router
- Expo SQLite local cache / pending operations
- Supabase Auth + PostgreSQL + Storage + RLS
- NHTSA vPIC for VIN-assisted onboarding
- PostgreSQL filtering/full-text search
- Deterministic recommendation engine first
- Optional, budget-capped AI and transcription later

## Planned monorepo shape

```text
project-car-garage/
├── AGENTS.md
├── README.md
├── docs/
│   ├── FUNCTIONAL_SPEC_V1.md
│   ├── IMPLEMENTATION_BACKLOG.md
│   ├── ADRS.md
│   └── FUTURE_IDEAS.md
├── apps/
│   └── mobile/
├── packages/
│   ├── domain/
│   ├── database/
│   ├── recommendation-engine/
│   ├── knowledge/
│   ├── ai/
│   ├── ui/
│   └── shared/
└── supabase/
    ├── migrations/
    └── functions/
```

Phase 0 creates these code folders without implementing product features.

## Development

Prerequisites: Node.js 24.19.0, npm 12, and Expo Go or an Expo development
build on the test device.

First-time setup (including Git Bash on Windows):

```sh
npm ci
cp .env.example .env.local
npm run check
npm start
```

Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in
`.env.local` before starting Expo. Use the hosted project's Connect values when
testing on a physical phone; `127.0.0.1` local Supabase URLs point back to the
phone itself. Restart Expo after changing environment variables, then scan the
terminal QR code with the iPhone camera or Expo Go.

Run the universal web shell with `npm run web`, or verify its production bundle
with `npm run export:web`. Never commit local `.env` files, database passwords,
access tokens, or service-role keys.

Open **More > Test the app** for the consolidated owner checklist when ready to
test. **More > Optional AI** controls the server-saved Off/On-demand mode. The
Phase 6 gateway starts unconfigured and core workflows remain usable without a
provider. See [Phase 6 validation](docs/PHASE_6_ACCEPTANCE.md) for the gateway
checkpoint and safe server configuration.
The [voice/source batch](docs/PHASE_6_VOICE_SOURCES.md) adds **More > Voice notes**,
explicit transcription/editing and optional stored-source/Task helpers. Live AI
configuration and iPhone acceptance remain separate from automated validation.

## Local Supabase

Install a Docker-compatible container runtime, then run:

```sh
npm run supabase:start
npm run db:reset
npm run db:test
npm run supabase:stop
```

`db:reset` rebuilds the local database and applies every file in
`supabase/migrations` in filename order. A hosted development project must be
created and linked interactively before the first `npx supabase db push`; do
not store the CLI access token or database password in the repository.

Run the complete Phase 0 validation with:

```sh
npm run check
npm run export:web
npx expo install --check
npm run db:reset
npm run db:test
npx supabase db lint --local --level warning
```

The first migrations create a private profile and one `My Garage` when an Auth
user is created. Authenticated clients may read and update only their own rows;
client-side insert and delete access is intentionally unavailable. Run
`npm run db:test` after `db:reset` to verify the schema and User A/User B RLS
isolation tests in `supabase/tests`.

## Authentication email and deep links

The mobile client uses Supabase Auth for signup, sign-in, password recovery,
confirmation resend, and credential updates. Its native URL scheme is
`project-car-garage`.

In the Supabase Dashboard, open **Authentication → URL Configuration** and add
this redirect URL for development builds:

```text
project-car-garage://**
```

Expo Go generates an `exp://` URL instead of the native scheme. To test an
email link in Expo Go, also allow the exact development URL shown by Expo, for
example `exp://192.168.1.10:8081/--/**`. Keep this limited to the development
Supabase project because the LAN address can change.

Supabase's built-in email sender is rate-limited and intended for development.
Before testing repeated email flows or inviting real users, configure custom
SMTP under **Authentication → SMTP Settings** with a verified sender. Keep SMTP
credentials in Supabase, never in the repository or mobile environment file.

Manual device validation:

1. From sign-in, request a password reset and open the link on the phone.
2. Set a new password, then sign in with it.
3. Resend a pending signup confirmation and verify its link.
4. While signed in, open Account settings and test email and password changes.

## Implementation order

The Phase 3 acceptance matrix, resolved review findings, and scoped deferrals are
recorded in [docs/PHASE_3_ACCEPTANCE.md](docs/PHASE_3_ACCEPTANCE.md).

After changing form layouts, check on an iPhone: open a long form (Vehicle
configuration or a Part's retailer offer), focus a field near the bottom, and
confirm the keyboard leaves the active field/caret visible. Move between fields
while the keyboard is open, type several lines in Notes, and check that scrolling
and Save remain usable. Repeat in the Quick Add modal and account forms.
Text-entry screens use the shared `FormScrollView` with native iOS keyboard
insets; keep the outer scrollable form free of additional keyboard padding.

Vehicle Overview opens Vehicle History with Work, Issue, Part, and Configuration
filters. Dates recorded without a time retain their original calendar date;
timestamps render in the device timezone. Configuration snapshots are append-only
and existing rows are labeled as snapshots rather than reconstructed changes.
Work Record detail shows completed Task/Part snapshots, notes, photos, and playable
voice notes. Online corrections support title, notes, and actual duration, require
a reason, and retain original values. They preserve completion identity, dates,
mileage, Tasks, Parts, and media relationships. Full-text history search belongs to
P3-08; Maintenance and Event entries arrive with Phase 4.

Work Mode photo/audio uploads that finish after completion automatically target
the completed Work Record. Converting the original capture into an Issue preserves
that historical media link. The media repair migration also restores existing
delayed session uploads without discarding their original capture/Issue context.
Failed saved voice playback exposes **Retry attachment** to reload its private URL.
Both local and saved voice notes rewind after finishing so they can be played again;
pausing and resuming preserves the current position. Work Plan completion is
serialized per Vehicle so overlapping plans cannot complete a shared Task twice.
The optional local check `node scripts/check-completion-concurrency.mjs` verifies
this with two PostgreSQL sessions and deletes only its synthetic fixture afterward.

Search Garage is available from Garage and More. Vehicle Overview and History
open the same search with that Vehicle selected; use **Search whole garage** to
broaden the scope, then submit the query again. Search runs online through
PostgreSQL full-text search with literal matching for part numbers and URLs,
returning at most 50 matches in a deterministic order. It includes existing
Vehicles, Issues, Tasks, Work Plans, vehicle Parts, Work Records and their
historical snapshots, configuration history, notes/available transcripts,
and saved Inbox text/URLs (including processed private references). Results open
their existing detail screens; processed captures open without classification
controls. Each query runs under the caller's existing RLS policies. No AI calls,
new transcription, or automatic source extraction are involved. Search for
Maintenance, Events, and Knowledge will be added with their feature phases.

P4-01 adds the protected Maintenance rule/instance schema and deterministic
calculation engine. It retains original recommendations and per-instance versions,
keeps missing service history unknown, and supports mileage/time/Event/manual
triggers with independent component applicability. P4-02 adds **Set maintenance
baseline** from Vehicle Overview, previous-service entry, and reminder interval
overrides that retain the original recommendation. P4-03 adds **View Maintenance**,
per-item **Why?**, explicit Service/Inspection routines, and Good/Monitor/Needs
Attention observations. Needs Attention can open an editable Issue draft; nothing
creates an Issue automatically. Observations leave service intervals unchanged.
P4-04 adds explicit **Complete maintenance**: one transaction saves a Work Record,
installs selected Owned Parts, records work/consumables notes, and anchors the next
instance to confirmed completion facts. Inspection completion requires a fresh
outcome; Needs Attention remains visible for explicit Issue review. P4-04A adds
shared button treatments, optional-detail disclosures and compact empty summaries;
the owner accepted the improvement and cleared the
[usability checkpoint](docs/CORE_UI_USABILITY.md) for Events. P4-05 adds Event
creation, saved URLs, editable phased template checklists, explicit Task blocker
confirmation and upcoming Event summaries. See the
[Events foundation and iPhone test steps](docs/EVENTS_FOUNDATION.md).
P4-06 combines current maintenance, work and Parts in a compact
[Event preparation overview](docs/EVENT_PREPARATION.md). **Plan Remaining Prep**
opens the existing planner with Event/Vehicle context and preserves the saved link;
Tasks and blockers still require explicit selection. The P4-07..09 batch adds Event
Day, transactional participation history, local reminders and deliberate calendar
actions. See [the combined Phase 4 test guide](docs/PHASE_4_ACCEPTANCE.md) for
development deployment results and the consolidated owner walkthrough. See
[the maintenance foundation contract](docs/MAINTENANCE_ENGINE.md) for calculation
semantics, service boundaries, and Git Bash verification commands.

P5-01..04 add [Knowledge and private References](docs/KNOWLEDGE_REFERENCES.md):
save research from Inbox or a Task, retain original URLs and context, and browse
reviewed source-backed claims with separate evidence and current-configuration
applicability. Knowledge is now a core screen rather than an experimental flag.
Curated automotive content is prepared as seven sourced drafts. Source-backed
recommendations and manual templates activate when their claims complete human
review and publication.

The [Phase 5 completion batch](docs/PHASE_5_ACCEPTANCE.md) adds curated draft
content, manual source templates, deterministic source-backed Task suggestions,
retained history provenance and retry-safe routine creation. The seven source
summaries are owner-reviewed and published on development; normal operation requires no AI.

Run `npm run test:acceptance` for the [automated acceptance checks](docs/AUTOMATED_TESTS.md):
local database/RLS tests, concurrency checks, web/iOS exports and an isolated browser
walkthrough, with reports and screenshots under `.expo/acceptance`. Docker Desktop
must be running and Chrome or Edge installed; no account sign-in or Expo server is
needed. CI is configured to run the same command on pull requests and `main` pushes.

1. Phase 0 — Foundation
2. Phase 1 — Garage Core
3. Phase 2 — Capture & Work
4. Phase 3 — Parts & History
5. Phase 4 — Maintenance & Events
6. Phase 5 — Knowledge
7. Phase 6 — Optional AI & transcription
8. Phase 7 — Polish & acceptance

Do not attempt to build the entire spec in one Codex task.

## Recommended first Codex task

Ask Codex to read the spec and backlog, inspect this repository, and implement **Phase 0 only**. Require it to stop before Phase 1, run all checks, and report deviations.

## Cost target

Private V1 should use free-tier infrastructure wherever practical. AI is optional and must be subject to a hard server-side budget.
