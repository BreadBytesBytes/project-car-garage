# Core mobile usability — P4-04A

Status: owner accepted the UI improvement and requested continuation on 2026-10-15
(“Looks better, continue.”). P4-04A is DONE and Events may proceed. The full
VoiceOver/larger-text matrix remains unconfirmed for P7-05; this feedback does not
claim those checks were performed.

## Shared patterns

Use the existing gluestack-based `Button` and `ButtonText` from `packages/ui`.
Set `tone="primary"` on a form's Save/Create/Complete action, `secondary` on
navigation, edit, retry and Cancel, `selection` on choices, and `danger` on
destructive actions. Selections also need `accessibilityState={{ selected }}`:
the shared label adds a checkmark and the control gets a stronger border.
Primary/destructive labels are white; secondary/selection labels use the shared
text color. Each treatment has a 48-point minimum height and disabled/pressed
feedback. Existing buttons without a tone retain their original styles, so later
screens can adopt the pattern without changing unrelated workflows.

Use controlled `Disclosure` for optional details. Children remain mounted when
collapsed; their controls leave the accessibility tree and their values remain
available to the explicit Save operation. Validation failures reveal optional
fields on creation forms. Issue drafts from Inbox/inspection open their observed
date/mileage details for review. Collapsing dismisses the keyboard before hiding
a focused field. No action saves merely because a section opens.

## Changes

- Quick Add places Save directly after the note, before optional URL and media
  controls. URL entry folds away; photo/voice controls remain mounted and visible.
  Local capture, context inheritance and retry behavior are unchanged.
- Issue, Task, Part and Work Plan forms keep their main fields visible and fold
  optional observation metadata, detailed Task settings, Part identity/fitment,
  or session timing. Existing defaults, validation and explicit saves remain.
- Maintenance uses a compact options disclosure for reload, upcoming window and
  baseline/interval navigation. Why/source details remain available on every item;
  routine actions wrap into rows. Observation/baseline/completion saves have a
  primary treatment, separate from Cancel, schedule restoration and selections.
- Garage cards omit pending-summary text and zero counters. Confirmed nonzero
  counts remain visible. Vehicle Overview keeps all required sections, uses compact
  empty summaries, and folds configuration, mileage editing and vehicle settings.
  Work guidance opens Garage Work rather than claiming there are no Issues/Tasks;
  it does not introduce new attention rollups or Event data. Destructive settings
  retain the original explicit confirmation flow.
  Vehicle Parts remain reachable even when there are no Owned Parts ready to install.
- Work Record correction and Quick Add media controls use the same treatments.
  No service, domain, database, permissions or maintenance scheduling contracts change.

## Automated verification

From Git Bash:

```bash
node --test tests/ui-usability.test.mjs tests/maintenance-screen.test.mjs tests/maintenance-completion.test.mjs tests/maintenance-baseline-flow.test.mjs
npm run check
npm run export:web
```

Focused tests cover label contrast, touch targets, distinct button treatments,
non-color selection cues, mounted/accessible disclosure behavior, sparse/populated
cards, retained optional Task/Part/Work Plan values, error recovery, inherited
context, Quick Add Save placement, and explicit Vehicle deletion confirmation.
Existing inspection/Issue review, completion retries and keyboard-scrolling tests
remain part of the regression suite. Database tests need no rerun for these UI-only
changes; P4-04's 704 local/development assertions remain the latest database evidence.

Verification on 2026-10-15: all 158 tests, formatting, lint, strict typechecking and
web export pass. The final iOS manifest and app bundle return HTTP 200. Focused
review checked action classification (including baseline Save versus Restore),
legacy Button compatibility, optional-value retention, keyboard dismissal on
collapse, inherited context, continued access to all Vehicle Parts, required
Overview summaries and explicit mutation/confirmation boundaries. No dependencies,
service/domain contracts or database data/schema changed. Changes are uncommitted.

## Physical iPhone checklist — reference

Use temporary development data. If Expo is stopped, run `npm start` from Git Bash;
connect the phone and PC to the same Wi-Fi and open the app in Expo Go.

1. Check Garage with no Vehicles, then one Vehicle without Parts, then a Vehicle
   with Owned Parts. Confirm helpful next actions, no pending/zero counters and
   visible real counts. Vehicle Overview should retain its required summaries.
2. Open Quick Add from the Vehicle, type several lines, and check that Save is
   easy to identify and reachable while the keyboard is open. Add a URL, collapse
   and reopen its section, and confirm it remains. Check photo and voice capture.
3. Open Issue, Task, Part and Work Plan creation. Confirm the inherited Vehicle,
   optional details collapse/reopen without lost values, selections have checkmarks,
   and one primary Save/Create action stands apart from the other controls.
4. In Maintenance, open options, Why/source, inspection observation, baseline and
   completion forms. Check Save versus Cancel/selection/navigation treatments.
   Review an inspection as an Issue and back out once without creating it.
5. Disconnect during a supported capture/save attempt. Check retained drafts and
   errors, reconnect and retry. Maintenance completion remains online-only; retry
   unchanged inputs after an uncertain response and check History for one record.
6. Open Vehicle settings, choose Delete, then Cancel. The Vehicle must remain.
   Confirm long labels, larger iPhone text, VoiceOver labels/expanded/selected
   announcements, and touch targets remain usable. Delete only test data if needed.

Record device/iOS version, sparse/populated results, keyboard/Save reachability,
accessibility observations and any fixes here for the remaining P7-05 device matrix.
