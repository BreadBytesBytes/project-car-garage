# Phase 3 acceptance and focused review

Date: 2026-10-14. Scope: P3-01 through P3-09, including the current uncommitted
History, Search, and iPhone keyboard changes. Review baseline: Phase 2 checkpoint
`52d11bc`. Expected load: one owner using a private garage on mobile, with uploads
and completion requests that may fail, overlap, or retry.

What this change does: Parts provide confirmed readiness and related-work signals.
Work completion preserves Task/Part snapshots and session media in owner-scoped
history. Deterministic search finds existing garage records without AI.

## Acceptance evidence

| Criterion | Phase 3 result | Evidence and boundary |
| --- | --- | --- |
| AC-003 | PASS for current entities | `part_readiness_recommendation.test.sql`, `recommendation-engine.test.mjs`, and recommendation service tests cover the wheel-stud/lug-nut/brake-inspection scenario, human reasons, three-suggestion limit, feedback, and explicit acceptance. The brake inspection is an existing chosen Task; creation from real Maintenance is Phase 4. No AI provider is involved. |
| AC-004 | PASS | `part_readiness_recommendation.test.sql` proves an Ordered required Part blocks the Task, receipt/Owned promotes eligible work to Ready, and a lifecycle correction back to Ordered blocks it again. |
| AC-005 | PASS for current entities | `complete_work_plan.test.sql` proves selected Tasks complete, selected Owned Parts install, a Work Record and mileage are stored, unselected Tasks and Issues remain open, invalid completion rolls back, and a retry produces no duplicate history. The local two-session checker proves different plans cannot complete the same Task concurrently. Current dependent-Task readiness hooks are present; Maintenance/Event recalculation awaits Phase 4. |
| AC-010 | PASS for recording/playback foundation | `media-attachments.test.mjs` covers local capture, upload retry, contextual permissions, and original media retention without AI. `delayed_capture_media.test.sql` proves late photos/audio appear in completed history. Voice tests prove failed playback offers a source reload and completed notes rewind before replay, without resetting a paused note. New transcription and transcript editing await P6-03. |
| AC-013 | PASS for current entities | `garage_search.test.sql` covers Vehicles, Issues, Tasks, Work Plans, Parts/part numbers, historical Task/Part snapshots, configuration history, notes, existing transcripts, saved URLs, vehicle/garage scope, stable ordering, result limits, and cross-user isolation. Search is online; Maintenance, Events, and Knowledge coverage arrives with their phases. |
| AC-014 | PASS for current entities | Retailer offer tests preserve HTTP(S) product URLs and honest partial costs; Inbox and search tests preserve processed private notes/references and reopenable saved URLs. Event URL handling awaits Phase 4. No automatic retailer retrieval or source extraction is included. |
| AC-012 / security | PASS for current schema | Owner A/B tests cover tables and controlled operations for Parts, offers, Work Plans, records, notes, attachments, corrections, history, and search. Storage remains private. Search runs under the caller's Row Level Security policies, which restrict access to that owner's data. |

The user reported that the mobile walkthrough looked good and explicitly confirmed
that text-entry scrolling now works on their iPhone. This is user-reported manual
evidence; it does not establish Android behavior or denied-permission/network-loss
cases on physical devices.

## Findings resolved during this checkpoint

1. **Delayed uploads and Issue conversion could remove media from history.**
   - **What this is:** Work Mode saves a capture before its photo/audio upload finishes.
   - **Problem:** Registration after Work Plan completion still targeted the Inbox. Subsequent Issue conversion could also replace the Work Record target, violating FR-HIST-004.
   - **Fix:** `20261014140000_preserve_delayed_capture_media.sql` chooses the completed Work Record when registering capture media, serializes registration with capture changes/completion, preserves the Work Record target during Issue conversion, and repairs existing session media. Original capture and Issue IDs remain intact; explicit links to other entity types are preserved by the repair.
   - **If skipped:** A completed record can omit its photos or original audio even though the upload eventually succeeded.

2. **Voice playback failures and replay were incomplete.**
   - **What this is:** Work Record playback loads a private, expiring media URL.
   - **Problem:** An expired/unreachable audio source could fail while the screen continued offering Play. The installed native player also retains its end position; pressing Play again did not rewind a finished recording.
   - **Fix:** `SavedAttachmentPreview.tsx` surfaces the player's error through the existing attachment retry, which obtains a fresh source. Local and saved previews share `toggleVoicePlayback`, which rewinds only completed audio and preserves a paused recording's position. Errors remain visible; original audio remains stored.
   - **If skipped:** Playback failures and replay can look like an unresponsive Play button.

3. **Two overlapping Work Plans could complete the same Task twice.**
   - **What this is:** A Task can belong to more than one Work Plan for the same Vehicle.
   - **Problem:** Completion previously locked only the selected plan. Two concurrent completions both validated the shared Task as open before either committed; the local two-session reproduction created two historical Task snapshots.
   - **Fix:** `20261014150000_secure_completion_and_vehicle_delete.sql` serializes completion for that Vehicle before validating Task/Part state. `scripts/check-completion-concurrency.mjs` proves the competing plan is rejected, keeps it open, and verifies exactly one completed Task snapshot.
   - **If skipped:** History can claim the same work was completed twice and Part state can be applied from stale input.

4. **Permanent Vehicle deletion failed with Work Plan links and Issue media.**
   - **What this is:** Controlled deletion must remove the Vehicle's dependent history and relationships together.
   - **Problem:** Cascading Vehicle deletion reached Tasks while Work Plan links still referenced them. A media-rich fixture also failed on Issue-linked attachment references during the cascade.
   - **Fix:** The controlled operation removes Work Records, Work Plans, and Issues before the Vehicle. Confirmation and owner checks are unchanged. Both pgTAP and the local concurrency fixture verify that deletion succeeds without orphan Work Plan Task links.
   - **If skipped:** The user confirms permanent deletion but receives an error and the transaction leaves the Vehicle intact.

## Checks and limits

- Formatting, lint, strict typecheck, and all **114 app tests** pass.
- All **548 pgTAP database assertions** pass both locally and on the authorized linked development project after both repair migrations. No database reset was used.
- The opt-in local integration check `node scripts/check-completion-concurrency.mjs` passed with two actual PostgreSQL sessions. It creates random synthetic IDs and removes its own fixture through controlled Vehicle deletion; it never connects to the hosted project. Run it after local migrations with the Supabase database container available.
- An additional rolled-back local check of the actual repair SQL passed: legacy Inbox media is restored to its Work Record, while an explicit Task link is preserved.
- Production web export and diff whitespace checks pass.
- Source scan found no private-key/API-secret patterns or committed environment files in the checked repository files. This is a targeted scan, not proof that every possible secret format is absent.
- Application-schema database lint covers `public` and `private`; pgTAP extension helpers depend on temporary test-session state and are excluded. The application warnings are the two pre-existing unused variables in `create_issue` and `resolve_task_blocker`.
- One linked suite was interrupted when another CLI command refreshed its temporary login credentials. Remote checks are now run sequentially; the interrupted run is not counted as a pass.
- No database reset, production-target change, new dependency, AI call, or Future Ideas capability was introduced.

Verdict: Ship the Phase 3 scope. No unresolved high-priority findings remain in
this focused review. The remaining V1 work is the explicitly deferred feature
phases and later device/offline acceptance checks. Continue with P4-01.

Not checked: physical Android keyboard behavior, physical-device permission-denial
and interrupted-media recovery, and broad concurrency stress beyond the tested
overlapping completion case. Those remain part of the later device/offline
acceptance pass. Maintenance/Event completion hooks and new transcription are not
implemented in this phase.
