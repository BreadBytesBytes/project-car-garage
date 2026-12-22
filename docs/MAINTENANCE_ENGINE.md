# Maintenance foundation, baseline, inspection and completion — P4-01..04

The foundation implements FR-MAINT-001..003, component applicability from
FR-MAINT-008, and the provenance/version storage needed by FR-MAINT-006/011/012.
P4-02 connects baseline classifications to manual routines and adds previous-service
entry and interval overrides. P4-03 adds the Maintenance/Why view and inspection
observations. P4-04 adds transactional completion and the next instance. Event
persistence and usage integration remain P4-05/P4-07.

## Persistence and services

`SupabaseMaintenanceService.createRule(vehicleId, input)` calls
`create_maintenance_rule`, which verifies ownership and atomically creates the
rule and one pending instance with unknown history. This is an explicit owner
operation; no knowledge suggestion automatically creates a routine. Rules may
target the Vehicle or one of its current components. A component from another
Vehicle or a historical component is rejected.

`listInstances(vehicleId)` calls `get_vehicle_maintenance_instances` and returns
rules with all retained instances. Pending/completed/canceled is stored lifecycle
state; current/upcoming/due/overdue/unknown is calculated from confirmed inputs.
Both tables have owner-read RLS. Anonymous access and raw authenticated writes
are denied; mutation uses authenticated, ownership-checked functions. Vehicle
deletion continues through the existing confirmed application operation.

## Maintenance and inspection UI — P4-03

Vehicle Overview → **View Maintenance** groups Overdue, Due, Upcoming, Current,
Unknown history, and Not applicable separately. The optional **Show upcoming within
7 days, 100 mi/km, or 1 Event** view window uses each rule's mileage unit. It is an
explicit view choice and changes neither the source/effective interval nor
notification settings. Event-derived triggers remain unknown without real records.

Every item has **Why?**, showing its retained source label/edition/origin, source
URL when supplied, original and effective schedules, rule version, last recorded
service date/mileage/notes, applicability, and deterministic reasons. Missing facts
are labeled unknown. **Open source** requires an explicit tap and opens only HTTP(S).
The page links to the existing baseline/history/interval forms and allows explicit
creation of a user-custom manual Service or Inspection routine, with no invented
technical interval.

Inspection routines offer **Record inspection observation** with Good, Monitor,
or Needs Attention and optional notes. The observation form stays in the selected
card. These are observations, not maintenance completion: they create no Work
Record, do not reset service history/intervals, and leave the instance pending.
Use the separate Complete maintenance flow to record completed work and start
the next instance.

`recordInspectionObservation(instanceId, observationId, outcome, notes)` stores
immutable evidence in `maintenance_inspection_observations`: server timestamp,
account-local date, current Vehicle mileage/unit, routine title, and retained rule
snapshot. The table has owner-read RLS; raw writes and anonymous API access are
denied. Ownership, current/pending applicability, inspection kind, outcome and
notes are checked server-side. An exact retry with the same ID returns the
original observation, even after an interval edit. Reusing that ID for different
evidence conflicts. New observations on a stale instance are rejected.

The latest observation follows its routine across interval/baseline revisions.
Needs Attention contributes an explicit attention reason and due state; it never
infers a diagnosis. Good/Monitor remove an earlier inspection's attention signal
but do not override an independent baseline attention flag or schedule due state,
nor establish service history. Earlier observations remain retained.

Needs Attention offers **Review observation as an Issue**. Navigation carries only
the observation/Vehicle IDs. The Issue form retrieves the observation through an
ownership-checked getter, prefills editable observed text/date/mileage, and keeps
severity unassessed. It creates an Issue only on **Create Issue**; merely recording
or reviewing an observation creates none. Saving an Issue does not change the
inspection result or complete maintenance. Observation-to-Issue prefill is a copy;
it does not introduce an Issue lifecycle relation or automatic diagnosis.

Loads ignore outdated responses after navigation/window changes. Failed saves
retain the inspection input and retry ID. All text forms use the shared native
keyboard-scrolling component. These are online workflows; offline capture remains
available separately through Quick Add.

Each rule retains origin, source label/optional URL/source version, original source
schedule, effective schedule, and rule version. Each instance snapshots those
fields at creation. Future interval changes must preserve the original source
schedule and existing instance snapshots, increment the rule version, and create
the replacement pending instance transactionally. These migrations seed no
manufacturer recommendations or technical intervals.

## Baseline and previous-service entry — P4-02

Vehicle Overview opens **Set maintenance baseline**. Saving a baseline entry
atomically creates or updates one linked user-custom manual routine. Existing
Phase 1 entries are backfilled without changing their original notes/timestamps
or inferring service facts or intervals. Their stable item keys prevent duplicate
routines when saves are retried.

- **Known** retains recorded service facts; a label alone cannot invent a date
  or mileage. **Unknown** explicitly clears the current facts, retaining earlier
  instances. **Needs attention** is an explicit due flag, including for interval
  schedules; it never creates an Issue/diagnosis. **Not applicable** archives the
  linked rule, and an applicable classification can reactivate it.
- `recordPreviousService(instanceId, input)` records a past date and/or mileage;
  either may remain unknown, but both cannot be blank. Dates use `YYYY-MM-DD`,
  are interpreted at midnight in the account timezone, and have both the entered
  civil date and UTC anchor retained. Mileage requires its recorded unit. Negative
  mileage, future/impossible dates, invalid units, and oversized notes are rejected.
  This records earlier service rather than completing maintenance now; the
  Work Record completion workflow belongs to P4-04.
- Previous-service entry establishes known baseline history unless **Needs
  attention** is still recorded. Historical service does not silently resolve
  that observation. The baseline page shows the saved date/mileage and allows
  partial history to be improved later.
- `overrideSchedule(instanceId, schedule)` changes only the effective schedule,
  increments the rule version, and preserves source metadata/original schedule.
  **Restore original schedule** uses that same operation. An identical schedule
  is a no-op. No interval values are prefilled as recommendations.
- Both operations lock the Vehicle and rule and replace the pending instance
  transactionally. Prior instances and snapshots remain available to history.
  A stale instance ID is rejected with `CONFLICT`; the user cancels and reloads
  before editing again. No raw row deletion is used.
- `getMaintenanceStatus(vehicleId)` obtains current Vehicle/component facts and
  pending instances in one ownership-checked database operation and calls the
  domain calculator. Status is recalculated on load/reload after saves; due flags
  are not persisted guesses. Event usage is explicitly unavailable (`null`) until
  P4-07, so Event-only schedules with missing records remain unknown.

Baseline mutation is online. Forms use the shared native keyboard-scrolling
component, retain unsaved inputs after failures, and keep the new baseline key
stable across retries. A previous-service/override retry after an uncertain
successful response gets a stale-edit conflict instead of duplicating history.

## Completion — P4-04

Maintenance → **Complete maintenance** opens a separate review form. Confirm the
mileage, choose a fresh outcome for inspections, and optionally select Owned Parts
installed during the work. Work/consumables notes retain supplies and quantities as
ordinary historical text; this does not introduce consumables stock tracking.
Only **Save maintenance completion** performs the operation. The form uses the
shared keyboard-scrolling component, retains failed drafts and the request ID,
and opens the saved Work Record after success. The Save button is primary; outcome
and Part selection controls use a secondary treatment. The broader UI pass remains
P4-04A, immediately before Events.

`completeMaintenance(instanceId, input)` calls the owner-checked `complete_maintenance`
RPC. In one transaction it:

1. Locks the Vehicle, applicable pending routine and selected Parts. It rejects
   stale/canceled instances, archived routines, replaced components, changed units,
   mileage below the current odometer, duplicate Parts, and Parts that are not
   Owned by this Vehicle. Inspections require Good/Monitor/Needs Attention;
   service completions cannot contain an inspection outcome.
2. Records the server UTC completion time and account-local civil date, updates
   mileage/history if changed, and saves a standalone Work Record without needing
   a Task or Work Plan. Explicitly selected Parts become Installed with date,
   mileage and a linked lifecycle event. No unrelated Task or Issue is completed.
3. Completes the original instance with its source/schedule snapshot retained,
   then creates exactly one pending instance anchored to the confirmed completion
   time/mileage/unit. The existing deterministic calculator calculates the next
   due threshold; the effective and original schedules stay unchanged. Manual
   routines remain manual and current until an explicit attention signal.
4. Establishes known baseline history and clears the completed routine's manual
   attention flag. Inspection completion stores a new immutable observation:
   Needs Attention remains due on the next instance, while a newly chosen
   Good/Monitor supersedes older inspection attention. No Issue is created or
   resolved; review-before-create remains explicit.

An exact retry with the same request ID and normalized payload returns the original
Work Record, even if an audited correction was saved later. Changed payloads or a
new request against an already-completed instance conflict. Part order is ignored
when comparing retry payloads. Work Plan completion also rejects request IDs already
used by maintenance. No automatic offline completion queue is added: after an
uncertain response, reconnect and retry unchanged inputs; a conflict directs the
user to reload and check Vehicle History.

Work Record details expose the retained effective/original interval, source/version,
inspection outcome and completion mileage unit. Later interval changes cannot
rewrite those facts. Maintenance records omit unrelated empty Tasks/Parts/media
sections. Existing owner-read RLS and controlled Vehicle deletion cover all rows.

## Calculation contract

`evaluateMaintenance(item, context)` is a pure domain function returning
`ServiceResult<MaintenanceAssessment>`. It needs a UTC evaluation timestamp,
Vehicle mileage/unit, current component IDs, last-service evidence from the
instance, and actual completed motorsport Event records. It can evaluate cached
inputs without a network or LLM call. Persistence failures return service errors;
no offline mutation queue is introduced in this foundation task.

- Schedules are manual or contain positive whole-number mileage, elapsed-time,
  and/or event-count intervals. Unsupported triggers and invalid dates/counts
  are rejected in domain validation and schedule creation at the database boundary.
- Combined schedules mean **whichever trigger comes first**. A confirmed due or
  overdue trigger wins. Otherwise any unevaluable trigger keeps the overall state
  unknown rather than claiming the item is current.
- Exact boundaries are due; strictly beyond them is overdue. Upcoming windows
  are explicit optional inputs: mileage in the schedule's unit, UTC days, and
  event count. Omitted windows are zero; no warning preset is invented here.
- Mileage converts using 1 mile = 1.609344 km. Missing mileage or a reading below
  the last-service reading makes that trigger unknown.
- Days are elapsed 24-hour UTC periods. Calendar months preserve UTC time and
  clamp to the destination month's last day, including leap years. Results are
  rendered in the user's timezone by the later UI.
- Missing last-service date/mileage remains unknown even for old/high-mileage
  Vehicles. Manual rules are due only when explicitly marked; they have no
  inferred overdue date.
- Event calculations count distinct eligible completed records for this Vehicle
  strictly after recorded service and no later than the evaluation time. Planned,
  canceled, and non-motorsport Events are excluded by the P4-07 usage adapter.
  `null` means records are unavailable; an empty array means a confirmed zero.
  There is no estimated-count or wear-points input. Completion uses the actual
  participation date at account-local midnight as a conservative date-only anchor:
  backdated entry does not count after more recent service, and uncertain same-day
  ordering is not invented. See `PHASE_4_ACCEPTANCE.md` for deployment status.
- Archived rules and replaced components become not applicable. Completed and
  canceled instances retain their historical state and schedule.

## Verification

From Git Bash in the repository:

```bash
node --test tests/maintenance-calculation.test.mjs tests/maintenance-service.test.mjs
node --test tests/maintenance-baseline-flow.test.mjs tests/maintenance-baseline.test.mjs
node --test tests/maintenance-screen.test.mjs
node --test tests/maintenance-completion.test.mjs
npm run check
npm run export:web
npx supabase test db
# Local Docker integration check; synthetic fixtures are cleaned up normally.
node scripts/check-completion-concurrency.mjs
```

Database tests use synthetic fixtures inside rolled-back transactions. They cover
schedule validation, atomic creation, source/version snapshots, component scope,
cross-user/anonymous isolation, denied raw writes, and controlled Vehicle deletion.
The full local and linked development suites must pass before marking P4-01 done.
P4-01 added no screen. P4-02's baseline forms still need physical-device acceptance.

On 2026-10-14, formatting, lint, strict typechecking, all 131 app tests, and web
export passed. The local and linked development database suites passed all 585
assertions, including the
37 new maintenance assertions. A focused review checked connected Vehicle
ownership/configuration/deletion behavior, source snapshots, privilege grants,
and the existing baseline adapter. No client secrets or future-scope features
were added. Application-schema database lint has no new warnings; its two
existing unused-variable warnings remain in `create_issue` and
`resolve_task_blocker`.

## iPhone smoke test

From Git Bash, run `npm start` and open the development app as usual. Use a
temporary **Maintenance test** Vehicle with **1100 mi**; the intervals below are
synthetic test data, not technical recommendations.

1. Open the Vehicle → **Set maintenance baseline** → **Add baseline item**.
   Name it **Test service**, leave **Unknown**, and save. Expect **unknown**.
2. Choose **Record previous service**. Enter an actual past test date and
   **1000 mi**, then save. Expect **Known**, the entered facts, and **current**
   under manual scheduling.
3. Choose **Change reminder interval** → **Recurring interval**. Enter **100 mi**,
   leave time/Event triggers blank, and save. Expect **due**. Change it to
   **200 mi**; expect **current**. The original recommendation stays **Manual**.
   Restore the original schedule and expect manual scheduling again.
4. Edit the baseline to **Unknown**. Expect current facts to clear and status
   **unknown**. Mark **Needs attention**; expect **due**. Record previous service
   again and confirm attention stays due. Mark **Not applicable** and confirm the
   routine is inactive with service/interval actions hidden. Switch back to
   **Unknown** before continuing.
5. In a previous-service form, try a future date and an impossible date such as
   `2026-02-30`. Expect a validation error and retained inputs. Leave mileage blank
   with a valid past date; it must stay unknown rather than becoming zero.
6. Try saving a new baseline while disconnected. Confirm the draft remains,
   reconnect, retry, and reload; there should be one new item. Focus the notes and
   date fields on iPhone and confirm the keyboard leaves typed text visible.

The automated form tests exercise failed-save retention, stable retry keys,
blank-mileage handling, and stale-edit messaging. They do not replace this
physical-device check. Delete the temporary Vehicle only through the normal
explicit confirmation if you want to remove your test data.

P4-02 verification on 2026-10-14: all 140 app tests pass. All 629 database assertions
pass locally and against the linked development project. Formatting, lint, strict
typechecking, and web export pass. The development migration was applied without
a reset. A focused review checked connected ownership, keyboard/form behavior,
source retention, transaction locks, stale edits, partial history, and controlled
Vehicle deletion. Physical iPhone smoke testing remains unconfirmed.

## P4-03 iPhone smoke test

Use a temporary development Vehicle and `npm start` from Git Bash.

1. Open **Vehicle → View Maintenance → Add manual routine**, name a test routine,
   select **Inspection**, and save. Expect **Unknown history** and a distinct
   Inspection label. Open **Why?** and check source, schedule, and unknown facts.
2. Record **Good**, then **Monitor**. Each latest observation appears with its date
   and notes. Unknown service history stays unknown; this does not complete the
   maintenance routine or reset its schedule.
3. Record **Needs Attention**, describing only an observed condition. Expect Due
   with an inspection reason. No Issue should exist automatically.
4. Tap **Review observation as an Issue**. Check and edit the prefilled text.
   Back out once and confirm no Issue was created. Reopen and choose **Create
   Issue** to save the observation explicitly, with severity still unassessed.
5. In **Baseline, previous service & intervals**, record test service at 1000 mi
   on a temporary Vehicle showing 1100 mi. Set a synthetic 200-mi interval (not a
   technical recommendation). After recording Good, expect Current without the
   view window, Upcoming with the 100-mi window. A 100-mi interval is Due.
6. In a long list, open an inspection and focus its notes. Check keyboard visibility,
   failed-save draft retention, and reconnect/retry without duplicate observations.
   Check source URLs using a routine with a confirmed URL. Delete only the temporary
   Vehicle through the normal explicit confirmation when finished.

Physical iPhone/Android checks remain pending; automated screen tests exercise
source display, review-before-create behavior, and failed-save retry retention.

P4-03 verification on 2026-10-15: all 146 app tests, formatting, lint, strict
typechecking, and web export pass. All 653 database assertions (including 24 new
inspection assertions) pass locally and against linked development. The migration
was applied to development without a reset. Focused review checked owner isolation,
anonymous/raw-write denial, exact retries/stale IDs, retained provenance, no implicit
Issue creation/completion, unchanged service anchors, current-component checks,
outdated-response guards, and controlled Vehicle deletion. No new database lint
warnings; the two existing unused-variable warnings remain in `create_issue` and
`resolve_task_blocker`. Physical-device testing and P4-04 completion remain pending.

## P4-04 iPhone smoke test

Use a temporary development Vehicle and synthetic intervals, not technical recommendations.

1. In Maintenance, add a manual Service routine and set a test 100-mi interval in
   **Baseline, previous service & intervals**. Note the Vehicle mileage.
2. Open **Complete maintenance**, leave the confirmed mileage or enter a higher
   reading, and add a note such as “Used test supplies.” If testing Part installation,
   first create an Owned Part for this Vehicle and select it under optional Installed
   Parts. Back out once: no completion or Part change should occur.
3. Reopen and choose **Save maintenance completion**. Expect a Work Record showing
   the routine, time, mileage/unit, notes, selected Parts and retained schedule/source.
   Vehicle History should contain one new Work Record. The Part should be Installed.
4. Return to Maintenance. **Why?** should show the confirmed completion as last
   service and the same interval/source. At the completion mileage, expect Current;
   after increasing Vehicle mileage by the synthetic 100-mi interval, expect Due.
   Complete it again and check that both Work Records remain in History.
5. Complete an Inspection with **Needs Attention**. Expect a completed Work Record
   with that outcome and a pending routine still Due, with an explicit Issue-review
   option. No Issue appears automatically. A later explicit Good inspection completion
   should remove only the earlier inspection attention signal.
6. Focus long notes and check keyboard visibility and Save reachability. Disconnect
   before saving, confirm draft retention, reconnect and retry unchanged inputs.
   Reload History and verify a single completion. For a stale-form check, change the
   interval from another session before saving; expect a conflict and no partial work.

Physical iPhone acceptance for P4-04 remains pending. The next task is P4-04A's
core mobile usability pass; Events follows that checkpoint.

P4-04 verification on 2026-10-15: all 150 app tests, formatting, lint, strict
typechecking and web export pass. All 704 database assertions, including 51
completion assertions, pass locally and against linked development. The final
iOS manifest and bundle return HTTP 200. Two-session local integration checks
reject competing Work Plan/maintenance completions, verify one Work Record and
one next instance, and clean up only their synthetic fixtures through controlled
Vehicle deletion. The development migration was applied without a reset or
production changes. Focused review checked ownership/RLS, transactional Part and
mileage changes, exact retries and cross-operation request IDs, source retention,
inspection attention semantics, draft preservation and navigation. Physical iPhone
acceptance remains pending; these changes are uncommitted. Local and linked
application-schema lint report only the existing unused-variable warnings in
`create_issue` and `resolve_task_blocker`; no new warnings were introduced.
