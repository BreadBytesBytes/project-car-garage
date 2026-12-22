# Knowledge and private References foundation

P5-01 through P5-04, implemented 2026-12-22. The first Phase 5 batch adds private
research and the reviewed Knowledge foundation without introducing AI, crawling,
automatic diagnoses, or automatic work creation.

## Try the connected workflow

The repeatable checks are now available through `npm run test:acceptance`. See
[Automated acceptance tests](AUTOMATED_TESTS.md) for prerequisites, reports and CI.
Use the walkthrough below for exploratory/physical-device checks when convenient;
ordinary Reference/Knowledge regression checks no longer require manual clicking.

Open **http://localhost:8082** and sign in to development. If Expo is stopped, run
this from Git Bash at the repository root and leave the terminal open:

```bash
npm run start --workspace @project-car-garage/mobile -- --port 8082 --max-workers 2
```

Use disposable development data and do this as one session:

1. **Save research:** More → Private References → Save a reference. Enter a title
   and a forum/product/video/technical URL. Notes, kind and Vehicle selection are
   optional. Save once. The detail should say **Private · Unverified** and reopen
   the original URL. No extra success confirmation is required.
2. **Keep context:** open a Task → Task research and References → Save a reference.
   The Task and Vehicle should already be attached. On a Vehicle, expand Current
   configuration → Private References for this Vehicle to see the scoped list.
3. **Organize an Inbox capture:** use Quick Add to save text plus a URL. In Inbox,
   choose Research. Review the inherited title, URL, notes and Vehicle; Save
   reference. The original capture remains accessible from the reference and is
   marked processed transactionally. Reopening the same Research capture returns
   its saved reference instead of creating another. Older Research captures are
   retained as private References by the migration.
4. **Edit and recover:** edit a reference, change notes, collapse the optional
   section and save. Archive and Restore should preserve the URL and notes.
   Try a failed save: inputs and the request ID remain while the form is mounted;
   reconnect and retry unchanged. A stale edit from a second tab must conflict
   rather than overwrite newer notes. Archive is reversible; there is no raw-delete
   control.
5. **Browse Knowledge:** More → Knowledge, or Vehicle → Current configuration →
   Knowledge for current configuration. The catalogue may be empty in this batch:
   **no automotive claims have been published just to fill the UI**. P5-05 adds
   researched, traceable content. When a reviewed claim exists, inspect its evidence
   label, applicability, original supporting/contradictory sources, review and version.
   Known Issues must explicitly say they are not proof of a fault on your car.
6. **Phone check when convenient:** test keyboard visibility, long notes, larger text,
   VoiceOver labels, Back navigation and opening saved links in the iPhone app.
   Combine this with the remaining [Phase 4 checks](PHASE_4_ACCEPTANCE.md); no
   acknowledgement is needed after each step.

This batch uses normal Expo/React Native screens and needs no new native dependency.
The earlier Phase 4 native calendar requirement is unchanged. Physical iPhone
acceptance is pending, independently of automated/browser results.

## Knowledge curation and privacy contract

`knowledge_sources`, `knowledge_claims`, `knowledge_claim_sources` and
`knowledge_applicability` are a separate product dataset. Authenticated clients can
read published/retired provenance; draft and review content is hidden. Normal
clients have no insert/update/delete or review/publish/version/retire privileges.
Private References cannot become Product Knowledge through a client save.

The controlled curation path is available only to trusted server-side `service_role`
or a database administrator. Never put a service key into Expo or use one in the
browser. There is intentionally no owner-facing publication switch.

1. Add source metadata (original HTTP(S) URL, publisher, type and source version).
   Supported types are OEM, component manufacturer, government, professional
   technical, community and individual. AI is not an evidence-source type.
2. Insert a Claim as an **Unverified Draft** with title, structured body, kind and
   safety-critical flag. Add supporting/context/contradictory citation rows and
   applicability conditions. Citations are short curated notes, not copied manuals
   or scraped forum bodies. The later P5-05 seed task must review source/licensing
   terms and document traceable factual content.
3. Call `review_knowledge_claim(id, evidence_label, review_summary)` after human
   review. Evidence labels are High, Moderate, Limited and Unverified. The reviewer
   justifies the label and unresolved conflicts in review notes; the app does not
   calculate confidence from an AI response or source count. High evidence requires
   authoritative supporting provenance. Safety-critical publication additionally
   requires High evidence and an authoritative supporting source; no torque or
   safety specification is generated by the application.
4. Call `publish_reviewed_claim(id)`. Publication requires a reviewed claim, a
   non-Unverified label, supporting citations and applicability. Private data is
   never consulted or copied. Publishing a new version atomically retires the prior
   published version in the same series.
5. Use `version_knowledge_claim(old_id, new_uuid)` to prepare a changed version.
   Citations/applicability are copied, including contradictions, but evidence review
   resets to Unverified Draft. Return a Review claim to Draft before changing its
   content or relationships; this clears the previous review. Published/retired
   content, source metadata and relationships are immutable. Use
   `retire_knowledge_claim(id)` rather than deleting published history. Retired detail
   remains labeled and accessible; current search excludes retired versions.

Curation metadata edits lock affected source/claim rows. A concurrent source change
cannot sneak through while a human review commits. The local integration check uses
two PostgreSQL sessions and removes its fictional fixtures afterward:

```bash
node scripts/check-knowledge-concurrency.mjs
```

No automotive seed claims, repair values or copied source text are included in the
production migrations. Fictional fixtures exist only in transactional SQL tests and
the isolated browser walkthrough.

## Applicability is separate from evidence

- Dimensions: platform (recorded model/make), current chassis, engine, transmission,
  installed modification name/category and recorded usage profile.
- Every condition in a group must match; groups are alternatives. Select the strongest
  matching group, using the weakest declared Exact/Likely/Related level within it.
  Evidence quality is never changed by a configuration match.
- Match normalized complete values (case/whitespace/Unicode normalization), not fuzzy
  substrings. Optional manufacturer conditions require recorded matching facts.
  Year ranges explicitly constrain the Vehicle model year, not an inferred engine
  build year. Missing required facts give no match.
- Use current component records, installed modifications and recorded usage. VIN,
  old/replaced engines, planned modifications and upcoming Events do not substitute
  for current configuration. An S13 with a recorded BMW M50 can match S13 chassis and
  M50 engine claims independently; a stock FA20 FR-S does not match M50.

## Reference storage and failure behavior

`private_references` is owner-isolated through its Garage. Writes use explicit RPCs,
validate same-owner/same-Vehicle Task/capture context and preserve source capture
provenance. A stable capture UUID or generated request UUID prevents duplicate
unchanged retries. Edits use a revision guard; failed saves retain the form.
Vehicle/Task deletion clears links while retaining reference content/URL. Archive
keeps content and can be reversed. No client can raw-delete or publish a reference.

Context foreign keys are checked at transaction commit so Vehicle, Task and capture
cascades can clear their links in any order. The deletion test explicitly forces
the final constraints immediately afterward, verifying integrity rather than merely
rolling back before checks run. This fixes the hosted database's different cascade
ordering without disabling integrity or deleting saved research.

Reference mutations require connectivity; Quick Add remains the existing local-first
capture fallback. Drafts survive failed requests while mounted, not an app restart.
URL fields retain user input and never fetch/extract page contents automatically.
New References/Knowledge have their own PostgreSQL-backed searches; expanding Global
Search coverage remains the planned P7-07 task. Recommendations and curated automotive
seed content are P5-06/P5-05, outside this batch.

## Validation and deployment record

The linked **development** project is `dtgvcgruvslvokivftln`. These migrations are
applied locally and to development, with no reset or production mutation:

- `20261222120000_add_knowledge.sql`
- `20261222130000_add_private_references.sql`
- `20261222140000_serialize_knowledge_curation.sql`
- `20261222150000_defer_reference_context_constraints.sql`

Verification on 2026-12-22:

| Check                                     | Result                                                                                                                                                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formatting, ESLint, strict TypeScript     | Pass, no lint warnings                                                                                                                                                                                         |
| App/domain/service/screen tests           | 211 passing, including acceptance-runner and generated-folder watcher guards                                                                                                                                   |
| Full local database regression suite      | 918 assertions, 33 files, pass                                                                                                                                                                                 |
| Knowledge/Reference database coverage     | 55 assertions covering curation, privacy, retry, provenance and retained URLs                                                                                                                                  |
| Concurrent review/source edit integration | Pass; source edit waits, then fails without altering reviewed metadata                                                                                                                                         |
| Web export and iOS Hermes bundle export   | Pass; no signed/device build is claimed                                                                                                                                                                        |
| Isolated 390px Edge walkthrough           | Pass: More navigation, invalid URL, retained ID/context/notes on retry, edit/archive/restore, S13/M50 matching, stock FR-S exclusion, separate evidence/applicability, conflict/source/disclaimer presentation |
| Local function lint                       | No new issues; same three earlier Event/unused-variable warnings                                                                                                                                               |
| Linked development database suite/lint    | 918 assertions across 33 files pass; no new lint issues                                                                                                                                                        |
| Physical iPhone/VoiceOver                 | Pending owner evidence                                                                                                                                                                                         |

The runner and synthetic browser fixtures are version-controlled under `scripts/`;
generated builds/reports/screenshots remain ignored under `.expo/`. The browser
creates no real user data or published automotive claims. Existing project work remains
uncommitted and preserved on `phase5/knowledge-references`. Focused review covered
owner isolation, privileged publication, review/version immutability, serialized
curation, current-configuration matching, context deletion, retained failure input
and the exclusion of AI/Future Ideas from this batch.

## Phase 5 completion follow-up

Source-backed work, reviewed manual template handling and the seven traceable draft summaries are prepared in [the Phase 5 acceptance/review guide](PHASE_5_ACCEPTANCE.md). The implementation is deployed to development. The owner approved the seven source summaries on 2026-12-22; their reviewed publication and both manual template records are active on development. The earlier foundation validation record above remains historical. The latest local suite passes 224 app tests and 969 database assertions with expanded browser coverage.
