# Event preparation — P4-06

Implements FR-EVT-003..007 using the existing Event checklist, maintenance calculator,
Issues, Task readiness, Parts and Work Planner. Normal preparation uses zero AI calls.
Event Day and usage completion remain P4-07; notifications/calendar remain P4-08/P4-09.

## Preparation overview

Open an Event to see its unresolved confirmed Task blockers and remaining pre-Event
checklist count. Nonempty review sections start collapsed:

- Maintenance due now, with the existing assessment reasons and recorded source.
  Open Maintenance and Why to review or complete it through the existing workflow.
- Open observations, with recorded severity and a link to review the Issue.
- Other open Tasks, with their current status and explicit Event link where present.
- Owned/ordered Parts, showing their recorded state, fitment status and actual links
  to open Tasks. An unlinked Part is shown for relevance review, without an inferred
  requirement or compatibility claim.

No source records are converted into new checklist rows, Tasks or recurring routines.
Unknown maintenance is shown separately and is never labeled overdue. Current,
completed, canceled and inapplicable maintenance is excluded from due preparation.
The existing calculator determines when a completed routine's next instance becomes
due again; there is no arbitrary recency threshold or duplicate completion demand.
Assessment uses current recorded facts, without forecasting unrecorded mileage or
motorsport usage before the Event.

Only Event-specific checklist rows explicitly confirmed as Task blockers count as
blockers. Template prompts, high-severity observations, owned/ordered Parts, Task
priority and legacy global flags do not confirm blockers. Completed Tasks clear the
unresolved count while retaining their confirmation history. A canceled or unavailable
confirmed Task still needs owner review/removal: cancellation is not proof that its
chosen work was completed. Post-Event, completed and skipped checklist items do not
count as remaining pre-Event preparation.

The overview reloads on focus and after Event revision changes. It does not discard
an active parent editor. Missing source data produces an explicit retry state rather
than a false empty/ready result. It is an online view; Quick Add keeps the existing
local-first capture path.

## Plan Remaining Prep

For a planned Event, Plan Remaining Prep opens the existing Work Planner with owned
Event/Vehicle context. The Vehicle is fixed to the Event. Task choices place confirmed
blockers first, then directly Event-linked work, then other Vehicle work; priority and
ID make the ordering deterministic. This is a review list, not automatic selection.
The owner chooses Tasks in intended dependency order and explicitly creates the plan.
Maintenance and Issue review remain their existing operations; no inferred Task is
created for either one.

`create_event_work_plan` locks/rechecks the Event, requires Planned and the same owned
Vehicle, delegates Task/order validation to `create_work_plan`, and saves the Event
link in the same transaction. Cancellation or completion between loading and saving
rejects the operation. Ordinary plan creation remains compatible and has no Event link.
The saved plan links back to Event preparation. Work Mode passes its saved Event
context into Quick Add/Found Something along with Vehicle and Work Plan context.

Work Plan recommendations use the saved Event context and canonical confirmed blockers
for upcoming Event relevance. Existing configurable scoring, the default three-item
limit and accepted/rejected/deferred feedback remain unchanged. Canceled/completed/past
Events do not contribute upcoming relevance. Historical Task Event placeholders are
also Vehicle-scoped, so they cannot reveal relevance to another owner's Event.

The existing Work Plan creation operation does not have a server request-ID retry
contract. Draft values remain after failure, but after an uncertain network response
check Work for the saved plan before retrying. This slice does not add an offline
Work Plan creation queue.

## Persistence and validation

Versioned migrations:

- `20261015150000_add_event_work_plans.sql`: nullable Event FK/index, matching-context
  trigger, controlled Event plan creation and Event-aware recommendation candidates.
- `20261015151000_scope_event_recommendations.sql`: explicit Vehicle guard for retained
  historical Task Event placeholders.
- `20261015152000_guard_event_clock_auth.sql`: the private Event clock returns no
  date when query planning has no authenticated caller; signed-in account timezone
  validation and restricted execution remain enforced.

Existing owner-read Work Plan RLS and controlled write permissions remain in force.
No data reset, production mutation, new UI framework or dependency is required.

## Test on the computer or iPhone

Use temporary development data. The web app and phone use the same development garage.
From Git Bash at the repository root, run `npm run web` if Expo is stopped; otherwise
open the existing `http://localhost:8081`. Sign in with your development account.

1. Open an Event. Empty review groups and zero checklist counters should stay hidden.
   With recorded due maintenance, an open Issue, Tasks and owned/ordered Parts, check
   each collapsed section and its links/reasons. Unknown service history must remain
   unknown, and recently completed current maintenance must not appear as due.
2. Confirm a same-Vehicle open Task as a blocker. The unresolved count should increase;
   unconfirmed Tasks/observations/Parts should not become blockers automatically.
3. Tap Plan Remaining Prep. Confirm the Event name/date and Vehicle context, with no
   automatically selected Tasks. Choose Tasks in intended order and Create Work Plan.
   The saved plan should offer Review Event preparation.
4. Complete a chosen blocker through the existing Work workflow. Return to the Event;
   its unresolved count should clear that completed Task without deleting its history.
   Completing maintenance through its existing workflow should similarly remove it
   from due preparation until its next applicable interval is actually due.
5. Start Work Mode on the Event-linked plan and open Found Something. Quick Add should
   inherit the Event, Vehicle and plan. Back out once without saving a capture.
6. Open the planner, then cancel the Event from another tab/device before saving. The
   save must fail without creating a partial plan. Disconnect while loading preparation;
   check explicit failure/retry behavior rather than an empty/ready claim.

Automated checks from Git Bash:

```bash
node --test tests/event-preparation.test.mjs tests/event-flows.test.mjs tests/work-plan-service.test.mjs
npm run check
npm run export:web
npx supabase test db
```

Verification on 2026-10-15: formatting, lint, strict typechecking and all 178 app tests
pass. All 804 database assertions pass locally (29 files, including 34 Event planner
assertions). The full 800-assertion linked development suite passed before the final
clock guard; all 100 affected Event/template/planner assertions pass on development
after that guard. All three migrations are applied to development without a reset
or production changes. Web export passes and the iOS manifest/bundle return HTTP 200.
Local/development database lint has no new issues; only the existing unused variables
in `create_issue` and `resolve_task_blocker` remain.

The browser walkthrough uses isolated synthetic data and intercepted API responses.
It checks due-source display, observations, ordered required Parts, explicit blockers,
planner context/selection, persisted links, Work Mode Quick Add Event context and
completed-blocker recalculation at desktop/mobile sizes.
Physical iPhone/VoiceOver acceptance remains pending. Changes are uncommitted.
