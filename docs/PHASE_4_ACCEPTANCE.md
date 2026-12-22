# Phase 4 batch: one owner test session

Updated 2026-12-21. Covers P4-07..10 and the connected P4-05/06 workflows.

## Development deployment complete

The linked Supabase **development** project `dtgvcgruvslvokivftln` is restored and
healthy. Both migrations are applied locally and to development, and all **863
database assertions across 31 files pass on development**, including completion
retries, usage/history, maintenance, notification preferences and owner isolation.
The new notification RPC endpoints also reject anonymous Data API requests with
HTTP 401 / PostgreSQL `42501` as expected.

Applied migrations:

- `20261221120000_complete_events.sql`
- `20261221130000_notification_preferences.sql`

No reset or production mutation was performed. The complete core workflow is ready
for the owner walkthrough below. Browser evidence uses synthetic API responses;
the database suite runs transactionally against the linked development project.

## Start locally from Git Bash

The current server is at **http://localhost:8082**. If it is stopped, run this from
the repository root and leave the terminal open:

```bash
npm run start --workspace @project-car-garage/mobile -- --port 8082 --max-workers 2
```

Press `w` for the website. For iPhone, use the same Wi-Fi and scan the terminal QR
code with Expo Go. The existing ignored `apps/mobile/.env.local` points to development;
do not replace it with production credentials. New dependencies are already installed;
use `npm ci` only when setting up a fresh checkout.

Expo Go can cover the core Event/capture workflow. Native calendar testing needs a
development build containing `expo-calendar`; SDK 57 does not include it in Expo Go.
The native plugins and contextual permission text are configured, but no signed
iPhone build or cloud build was created in this batch. See the
[SDK 57 calendar documentation](https://docs.expo.dev/versions/v57.0.0/sdk/calendar/).

## Owner walkthrough

Use a temporary development Vehicle and one test Event. There are no success dialogs
to acknowledge after ordinary saves. Test these as one connected session:

1. **Prepare:** create a Track Day with a date, template and external URL. The date
   opens a calendar. Check due maintenance/source reasons and optional review groups.
   Unknown service history stays unknown. Select a Task blocker deliberately; use
   Plan Remaining Prep to choose Tasks and open the saved Work Plan. A dated plan
   should also offer Add to Calendar.
2. **Use Event Day:** return to the Event and tap Open Event Day. Complete and undo
   a checklist row directly. Task blockers open their Tasks and never complete from
   the checklist. Quick Add should already carry this Event and Vehicle. Save a text
   observation, photo and short voice note; return and expand Event observations.
   Check the saved text, photo and audio playback. Type near the screen bottom on
   iPhone: the keyboard should keep the active field visible.
3. **Complete once:** tap Complete Event, choose the actual date (today or earlier),
   leave actual motorsport participation selected and enter a short observation.
   Save Event completion once. Expect the completed date/count and notes, with the
   post-Event checklist still usable. Reload: history should have one Event entry,
   the original URL should open, and unfinished Tasks/mileage should be unchanged.
   A known event-count maintenance interval should advance and become due at its
   configured threshold. Show/Meet attendance must not increase motorsport usage.
4. **Reminders:** More → Notifications. Choose Minimal/Normal/Detailed/Off; optionally
   change categories, then Save. No OS prompt should appear just for opening settings.
   On iPhone, Enable reminders explicitly; try denial and later grant in OS settings.
   Core workflows should remain usable. Refresh twice: the scheduled count should be
   stable. On a day with a scheduled reminder, verify delivery and tap it to the relevant
   record while signed in. Cancel/move an Event, complete a blocker or switch Off,
   then refresh and verify obsolete reminders clear. No lock-screen Vehicle names,
   VINs, observation text or maintenance technical values should appear.
5. **Calendar:** on the website, Add to Calendar downloads an `.ics` file with the
   correct all-day date and saved URL. In the iPhone development build, tap Add to
   Calendar explicitly; test denial/cancel, then save. Edit the garage Event date
   and tap Update calendar entry: the same linked entry should update. Repeat for a
   dated Work Plan. External calendar changes do not automatically modify the garage.
6. **Finish the usability pass:** try larger text and VoiceOver on Event Day. Controls
   should be readable and ordinary saves distinguishable from navigation/selection.
   Disconnect during Quick Add and check local pending feedback; reconnect and retry.
   Disconnect during Event completion: retain inputs, reconnect and retry unchanged.
   Completion requires online transactional confirmation. Avoid deleting the Event
   just to clean up while checking its history; use disposable development data.

Record remaining failures together, with screen/action and expected versus observed
behavior. There is no need to acknowledge each step or backlog task separately.

## Behavior and limits

- Event completion creates one owner-isolated usage row transactionally and retains
  the original Event snapshot/URL. A stable request ID makes unchanged retries safe,
  including after post-Event checklist updates. Completed preparation history cannot
  be rewritten by a toggle; post-Event rows remain editable.
- Counters use actual motorsport participation, not planned Events or Show attendance.
  The date-only usage anchor is account-local midnight, stored in UTC. Backdated entry
  never counts after more recent service; uncertain same-day ordering is conservative.
  No mileage, driving duration, diagnosis or completed maintenance is inferred.
- Local reminders use existing deterministic maintenance assessments and explicit
  blockers. Minimal uses day-before Events/dated work; Normal adds Event day,
  blockers/maintenance; Detailed adds week-before preparation. Coincident reminders
  collapse; at most 48 future requests are scheduled within 30 days. Times for
  Event/work reminders are 09:00 in the saved account timezone. No missed times replay.
- Device opt-in is separate from account preferences. Open/resume/record changes
  refresh schedules. There is no remote push/background synchronization guarantee;
  changes made elsewhere need this device to reopen/refresh. Bodies are generic,
  routes validate app/owner/UUID, and sign-out clears that owner's scheduled requests.
  See [SDK 57 notifications](https://docs.expo.dev/versions/v57.0.0/sdk/notifications/).
- Calendar links are local to owner/device. iOS returned IDs allow explicit updates;
  Android's system form can return no ID, so the app reports opened and cannot claim
  a confirmed save or automatic duplicate prevention. Web uses stable ICS UIDs;
  the importing calendar determines repeat-import behavior. No bidirectional sync.
- Quick Add reuses existing local capture/media recovery. Event completion and
  checklist writes require connectivity; generic offline checklist sync remains P7.
  Unsaved completion drafts/request IDs survive failed requests while the screen is
  mounted, not an app restart. AI is not involved in these workflows.

## Verification recorded

| Check                                            | Result                                                                                                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formatting, ESLint, strict TypeScript            | Pass                                                                                                                                                                   |
| App/domain/service/screen tests                  | 195 passing                                                                                                                                                            |
| Complete local PostgreSQL/ownership suite        | 863 passing assertions, 31 files                                                                                                                                       |
| Local/development database function lint         | No new issues; existing Event schedule volatility warning and two unused-variable warnings                                                                             |
| Web production export                            | Pass                                                                                                                                                                   |
| iOS Hermes bundle export                         | Pass; this is not a signed native build/device test                                                                                                                    |
| Isolated Edge mobile walkthrough                 | Pass: creation/date/validation/retry, preparation/planner/blockers, Event Day toggle/undo/context/completion/notes/post-checklist, preferences and actual ICS download |
| Linked development apply/tests                   | Pass: both migrations applied; 863 assertions across 31 files                                                                                                          |
| Physical iPhone, OS delivery/calendar, VoiceOver | Pending owner/device evidence                                                                                                                                          |

Browser artifacts/profiles are ignored under `.expo/`; no real garage records were
created by that walkthrough. Existing changes remain uncommitted. Focused review
covered transactional boundaries, cross-owner access, failure retention, notification
identity/cleanup, calendar cancellation/update semantics and the V1 scope boundary.

The **development-only** deployment and validation commands below have already run.
They are recorded here for reproducibility; no owner deployment step is required.
If repeating checks from Git Bash, run linked CLI commands sequentially:

```bash
cat supabase/.temp/project-ref # must be dtgvcgruvslvokivftln
npx supabase db push --linked --dry-run # confirmed only the two migrations above before apply
npx supabase db push --linked
npx supabase test db --linked
npx supabase db lint --linked --level warning
```

The existing authorization covers these development commands; no new per-task
approval or database reset is needed. P4-08/09 OS integration checks and P4-10
physical acceptance remain pending until device evidence is recorded.
