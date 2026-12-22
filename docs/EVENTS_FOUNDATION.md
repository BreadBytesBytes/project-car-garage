# Events and templates — P4-05

P4-05 implements Event identity, persisted preparation checklists and explicit Task
blocker confirmation for FR-EVT-001..003/005/006. P4-06 now combines due maintenance,
Issues/Tasks and Parts in the [preparation overview](EVENT_PREPARATION.md).
Event Day, completion and usage
records remain P4-07; reminders/deep links and calendar actions remain P4-08/P4-09.
AC-006 is cumulative and is not complete until its calendar integration is delivered.

## Event flow

Create from Events or Vehicle Overview. Required fields are Vehicle, name, date and
type. Types are Autocross, Track Day, Drift, Drag, Road Racing, Show/Meet and Other.
Venue, HTTP(S) URL, notes and template selection are optional. The form inherits a
confirmed Vehicle and keeps its creation ID and fields after a failed save. The
normal path uses zero AI calls.

Event creation and editing use the shared calendar date picker on web and mobile.
Tap Event date to open it, browse months, then tap a day. Cancel/Back/Escape keeps
the previous value. The picker stores the chosen `YYYY-MM-DD` civil date without
timezone conversion; browsing months does not save the Event.

Creation validation and save failures appear beside Create Event and scroll into
view. Missing names/dates and invalid URLs have specific messages; optional fields
open only when their own validation needs attention. Request IDs are generated
inside the guarded save operation, so generation failures also surface an error
and allow retry instead of leaving a silently inactive form.

The Event detail screen keeps the original URL directly available, including when
canceled or completed. Event details and checklist items have separate explicit
Save/Cancel forms using the shared button tones, disclosures and keyboard scrolling.
Opening an editor does not save. A failed edit retains the draft, including across
refocus; stale revisions require cancel/reload rather than overwriting newer work.
Quick Add from an Event carries the owned Event and Vehicle IDs.

Cancellation is reversible and retains all details/checklist/history. No raw Event
deletion or completion operation is exposed. The completed status/storage boundary
exists for P4-07; planning APIs cannot reopen or cancel completed Events. Garage
counts and Vehicle Overview use the server's account-timezone `isUpcoming` result
(planned and Event date today or later), rather than placeholder counts.

## Templates and timing

Authenticated users can read the built-in General, Track Day and Autocross
templates. General supports the other Event types; Blank checklist is always an
explicit option. Normal clients cannot edit the product templates. These are
organizational prompts to review organizer requirements, existing work and Event
notes. They contain no technical values, repair procedures, diagnosis, maintenance
intervals, or packing lists. They do not replace organizer or technical sources.

Creation copies the template ID/name/type/version/items into an Event snapshot and
generates independently editable checklist rows in the same transaction. Later
template changes do not rewrite existing Events. Editing a generated item preserves
its template provenance; custom items use Owner source. Items can be pending,
completed or skipped. Task-linked rows cannot be completed through checklist edits:
Task completion remains an explicit Work operation.

The spec does not lock exact timing offsets. This slice uses simple planning defaults:

| Phase | Default target |
| --- | --- |
| Week before | Event date minus 7 days |
| Day before | Event date minus 1 day |
| Event day | Event date |
| After the event | Event date plus 1 day |
| Prepare now | Current account-local day |

Preparation targets already elapsed or due today collapse into Prepare now when
an Event is created late. Same-day Event-day items keep that label. Past post-event
items stay in the After the event group with a current-day target. No past reminder
dates are fabricated for new late preparation. The original chosen phase is retained
alongside the effective phase/date. Users can edit an item's phase, title and status.

Changing an Event date explicitly reschedules pending items using their chosen
phases. Completed/skipped items retain their dates. Changing type keeps the existing
editable checklist and its original template snapshot. The UI explains both behaviors.
These dates are planning targets, not technical maintenance requirements.

## Persistence and ownership

Versioned migration: `20261015140000_add_events_and_templates.sql`.

- `events` and `event_checklist_items` have owner-read RLS; raw authenticated
  writes/deletes and anonymous access are denied. Templates are read-only to
  authenticated users and are not public data endpoints.
- `SupabaseEventService` provides create/list/get/update, saveChecklistItem,
  setBlocker and setCanceled. Functions validate ownership, same-Vehicle links,
  type/date/URL/text limits, current status and revision at the server boundary.
- Mutations lock the Vehicle and Event; blocker confirmation also locks the Task.
  Exact create retries return the original Event without regenerating a checklist.
  Creation intent is retained separately from later edits. Exact item/detail retries
  are no-ops even after the successful response was lost. Changed stale payloads
  conflict. Checklists have at most 100 items; templates have at most 50.
- A user explicitly confirms a same-Vehicle open Task from Event preparation.
  The Task-linked checklist row is the Event-specific blocker authority. A Task
  can be confirmed independently for different Events. Removing confirmation
  does not cancel/complete the Task. Task status stays visible alongside selection;
  P4-06 derives the combined preparation view from current records.
- The earlier Task blocker API delegates to the Event operation for its linked
  Event and mirrors the legacy Task flag only for that context. A Task without
  an Event must be selected from Events; a global flag cannot invent an Event blocker.
- New Task/Inbox Event IDs must reference an owned Event and matching Vehicle.
  Event-only captures inherit the actual Vehicle; mismatched Work Plan context is
  rejected. Historical UUID placeholders remain retained through NOT VALID foreign
  keys, with ownership validation for new writes; no fictional Events are backfilled.
  The older synthetic tests now use real owned Event fixtures.
- Controlled Vehicle deletion removes Events/checklists and clears retained Inbox
  context safely regardless of FK cascade order. Capture content itself is retained
  according to the existing Inbox lifecycle.

Event creation/editing is online. Failed inputs and retry IDs remain in the current
form, without a new offline mutation queue or app-restart draft guarantee. Quick Add
continues to provide the supported local-first capture path.

## Verification and iPhone test

Verification on 2026-10-15: formatting, lint, strict typechecking, all 163 app
tests and web export pass. All 770 database assertions (28 files, including 66
Event assertions) pass locally and against linked development. The migration is
applied to development without a database reset or production changes. The iOS
manifest and app bundle return HTTP 200. Database lint has no new warnings; the
existing unused variables in `create_issue` and `resolve_task_blocker` remain.
Focused review covered owner isolation,
explicit mutations, retries, stale edits, template snapshots, account-local timing,
date changes, cancellation and controlled Vehicle deletion. Changes are uncommitted.

Create feedback/date-picker follow-up: all 167 tests, formatting, lint and strict
typechecking, web export and the iOS manifest/bundle checks pass. An isolated Edge
browser walkthrough with mocked Supabase
responses covers Events → Create Event, visible validation, date selection,
invalid URL feedback, failed save with identical retry, detail navigation and date
editing at desktop/mobile sizes, including landscape cancellation. No real garage
data is written by this walkthrough.
No database schema or permissions change; the 770 database assertions above are
the latest database evidence. Physical iPhone calendar/scrolling checks remain pending.

From Git Bash:

```bash
node --test tests/event-flows.test.mjs
npm run check
npm run export:web
npx supabase test db
```

To test on the computer, run `npm run web` from Git Bash at the repository root,
then open the printed localhost URL and sign in with your development account.
An already running Expo server is available at `http://localhost:8081`.
The web app uses the same development garage as the phone.

Use temporary development data on the computer or your iPhone:

1. Open Events → Create Event or a Vehicle → Create Event. Tap Create Event with
   fields empty; a name error should be visible beside the button. Enter a name,
   tap Event date and choose tomorrow in the calendar. Check Cancel once first;
   the date must stay unchanged. Select Track Day, open Template and details, add
   a test URL and tap Create Event. Expect one Event, its versioned template and a
   Prepare now group for late preparation.
2. Open Event URL and confirm the exact page. Edit a generated checklist title/phase,
   mark an item completed, and add an Owner item. Cancel one edit first to verify no
   mutation. Check Save versus selection/navigation colors with the keyboard open.
3. Edit the Event date with the calendar to several weeks ahead. Pending items
   should move to their new phases/dates; completed/skipped items keep their
   recorded targets.
4. With an open Task on this Vehicle, open Choose Task blockers. Nothing should be
   confirmed automatically. Explicitly confirm one, then remove the confirmation.
   The Task stays open. Tasks for another Vehicle must not appear as choices.
5. Create a Quick Add Event note. Check Vehicle/Event context and offline capture
   retry. Try a failed Event/item save, reconnect and retry unchanged inputs; confirm
   one Event/item, retained fields and no duplicated checklist generation.
6. Cancel the Event through Event details, include canceled Events in the Events tab,
   and reopen its URL. Restore it to Planned. Check Garage/Vehicle upcoming summaries.

Physical iPhone acceptance for this slice remains pending. Add to Calendar integration,
completed motorsport usage counting remain deferred. Combined preparation is documented
in `EVENT_PREPARATION.md`.
