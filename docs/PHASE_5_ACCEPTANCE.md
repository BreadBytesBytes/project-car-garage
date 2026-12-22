# Phase 5: curated Knowledge and source-backed work

The implementation covers P5-05..07. The owner approved publication of the seven summaries on 2026-12-22 with "I think it looks good." They are now reviewed and published to the linked development project through the existing curation functions. Physical acceptance remains a separate pending gate.

## Owner-approved source catalogue

The seven summaries below are the owner-approved publication record, including linked originals, applicability and evidence labels. All seven are published on development: five High and two Moderate. Safety-critical claims retain High evidence with an authoritative supporting source. Seed migrations still create drafts only; this publication is a separate explicit administrative operation.

### 1. FR-S / FA20 oil guidance is model- and usage-specific

The Scion application chart treats the FR-S / FA20 separately from other Scion models for non-severe-use oil service. Confirm the current engine, model-specific instructions and operating conditions before choosing an interval. This reference does not establish past service or a track-use schedule.

Approved evidence: **high**. Safety-critical: **no**. Applicability groups: platform: FR-S (Scion) / vehicle year 2013 [exact] AND engine: FA20 (Subaru) [exact].

- [Scion engine-oil application chart](https://static.nhtsa.gov/odi/tsbs/2014/SB-10061344-2273.pdf) - Toyota Motor Sales, USA, S-TT-0073-13, July 8, 2014, pp. 1-2; supports. The FR-S / FA20 row and non-severe-use heading support model-specific selection; no interval or oil specification is imported.

### 2. Certain 2013 FR-S / BRZ vehicles were included in valve-spring recall 18V-772

NHTSA documented a valve-spring safety recall affecting a subset of 2013 FR-S and BRZ vehicles. A model-year match does not establish that this particular vehicle was included, remains unrepaired or has the fault. Verify campaign applicability and completion through the official VIN recall channel or manufacturer. No repair instructions are supplied.

Approved evidence: **high**. Safety-critical: **yes**. Applicability groups: platform: FR-S (Scion) / vehicle year 2013 [exact] AND engine: FA20 (Subaru) [related] OR platform: BRZ (Subaru) / vehicle year 2013 [exact] AND engine: FA20 (Subaru) [related].

- [NHTSA acknowledgement of campaign 18V-772](https://static.nhtsa.gov/odi/rcl/2018/RCAK-18V772-9160.pdf) - NHTSA, November 7, 2018, pp. 1-2; supports. Campaign 18V-772 identifies certain 2013 FR-S and BRZ vehicles, a possible engine stall and manufacturer notification/remedy.

### 3. S13 factory suspension information is chassis background

Nissan's S13 Heritage entry describes the factory car with front strut and rear multilink suspension. Use that as historical chassis context. A modified vehicle's installed suspension and current configuration must be checked separately; the factory entry does not establish present parts or service specifications.

Approved evidence: **high**. Safety-critical: **no**. Applicability groups: chassis: S13 (Nissan) [related].

- [Nissan Heritage: Silvia K's (S13)](https://www.nissan-global.com/EN/HERITAGE_COLLECTION/silvia_ks.html) - Nissan Motor Corporation, Heritage Collection No. 275; checked 2026-12-22; supports. The suspension table lists the factory front/rear layout; the page describes a specific historical S13, not a modified-car inspection.

### 4. Distinguish M50 from M50TU before selecting engine references

BMW Classic distinguishes the M50 from the later M50TU with intake-cam VANOS in its E34 history. Confirm the installed engine variant before selecting engine documentation. An S13 chassis does not determine the BMW engine variant, and this reference supplies no service interval or diagnosis.

Approved evidence: **high**. Safety-critical: **no**. Applicability groups: engine: M50 (BMW) [related] OR engine: M50TU (BMW) [related].

- [BMW Classic: 525i (E34)](https://www.bmwgroup-classic.com/en/models/bmw-classics/product-description-page.ad-152-1.bmw-525i-e34.html) - BMW Group Classic, Model description; checked 2026-12-22; supports. The model history identifies M50 and M50TU separately and describes the latter's intake-cam VANOS.

### 5. Autocross tech covers several recorded work areas

SCCA's autocross FAQ lists wheel security, brake response, suspension/bearing play and other items as technical-inspection topics. Review the actual organizer's current requirements and choose which existing Tasks matter for the Event. This planning reference is not a repair procedure, diagnosis or a guarantee of passing inspection.

Approved evidence: **moderate**. Safety-critical: **no**. Applicability groups: usage: autocross [related].

- [SCCA autocross tech FAQ](https://www.scca.com/utility/faqs/) - Sports Car Club of America, Autocross: What is Tech?; checked 2026-12-22; supports. The autocross Tech FAQ lists these inspection topics; organizer rules remain the authority for the specific Event.

### 6. Track Day preparation starts with organizer and vehicle information

SCCA's Track Night guide asks drivers to bring a completed tech sheet and discusses vehicle preparation and fluids. Use the actual Event's instructions and current vehicle documentation to review existing work. This reference supplies no universal service frequency, fluid specification or automatic Event blocker.

Approved evidence: **moderate**. Safety-critical: **no**. Applicability groups: usage: track [related].

- [SCCA Track Night participation guide](https://www.scca.com/motorsports/track-days/track-night-in-america/) - Sports Car Club of America, What to bring / tech sheet; checked 2026-12-22; supports. The participation guide covers the tech sheet, tire-change tools and fluids as preparation topics.

### 7. After strut work, check vehicle-specific alignment requirements

Component-maker guidance links strut replacement with checking alignment requirements. Both sources qualify their advice by vehicle design; Monroe describes exceptions such as systems without alignment provisions or affected angles. Follow the instructions for the exact installed suspension. No alignment angles, torque values or universal procedure are supplied.

Approved evidence: **high**. Safety-critical: **yes**. Applicability groups: platform: FR-S (Scion) / vehicle year 2013 [related] OR platform: BRZ (Subaru) / vehicle year 2013 [related] OR chassis: S13 (Nissan) [related].

- [KYB: Alignment after strut replacement](https://www.kyb.com/resource/faqs/do-i-need-to-align-my-wheels-after-replacing-my-struts/) - KYB Americas, FAQ; checked 2026-12-22; supports. KYB advises consulting vehicle-specific service information about strut-related alignment effects.
- [Monroe: Alignment after shock or strut replacement](https://www.monroe.com/technical-resources/tech-tips/importance-of-alignment-shock-strut-replacement.html) - Monroe, Technical resources; checked 2026-12-22; context. Monroe describes exceptions to generic alignment advice; retain this qualification alongside KYB's vehicle-specific guidance.

## Source and reuse review

The catalogue uses eight traceable sources checked on 2026-12-22. It stores short original factual paraphrases, citation notes and original URLs. It does not redistribute source PDFs, images, forum text or repair procedures, infer a redistribution licence, or use AI output as evidence. Organizer guidance is limited to its own programme and must be checked against the actual Event. Historic notices do not prove a current defect, an open recall or the installed configuration. KYB and Monroe both qualify generic alignment advice; no contradiction is invented between them.

The version-controlled catalogue is `supabase/curation/p5-knowledge.json`. `node scripts/build-knowledge-seed.mjs --check` verifies its deterministic draft migration. The two maintenance templates use manual schedules: Street FR-S / FA20 source review and Track Day preparation review. They appear only after their source claim is published and current components/usage match. The existing Autocross workflow template is reused unchanged. No technical interval, service history or Event blocker is inferred.

## One integrated owner checklist

Use an FR-S with its recorded FA20/street profile and a separate S13/M50 configuration:

1. Browse matching Knowledge from current configuration. Open an original source; check evidence/applicability separately and the recall qualification. The S13/M50 receives independent chassis/engine references; the FR-S receives no M50 reference.
2. In a Work Plan with matching recorded work areas and an existing related Task, inspect a source-backed suggestion. For example, on the recorded S13/M50 use `Engine` for both Tasks, or use `Suspension` -> `Alignment` for the chassis-related review. Work-area matching trims and ignores case; it does not infer synonyms. Try Later/Not relevant, then add a suitable existing Task explicitly. Task details retain its cited source; completed work retains the title, claim version and original URLs. Existing confirmed suggestions occupy the three available slots first.
3. In Maintenance, open Add manual routine -> optional reviewed source template. Select a matching Street or Track Day template, then Save once. The routine starts with unknown history and a manual schedule. Retry tests are automated; no hands-on network sabotage is required.

Device-only: iPhone keyboard visibility, larger text/VoiceOver, camera/microphone/playback, and real notification/calendar permission and delivery behavior remain pending. Use the existing Phase 4 device checklist for the latter OS checks.

## Engineering contract and validation

Normal app paths make zero LLM calls. Work relationships are curated metadata, immutable after review and copied into new draft claim versions. The client uses the existing deterministic current-configuration resolver, deduplicates citations, filters retired/unverified/mismatched claims and rechecks before accepting sourced work or a template. Missing optional Knowledge context leaves confirmed work and owner-custom manual capture usable.

Knowledge contributes a configurable score/reason to existing Tasks; it creates no Tasks. Confirmed work ranks before Knowledge-only suggestions regardless of their numeric score, with at most three related-work suggestions. Rejected/deferred feedback uses the existing per-context owner-controlled path. Adding sourced work snapshots original provenance in the same server transaction as plan membership and accepted feedback. Exact retries retain the original source set. Work Record task snapshots preserve citations through later recommendation refresh or source retirement.

The source selection API verifies ownership, published relationship metadata and current plan membership constraints. Applicability is a client-side advisory calculation, not an authorization or maintenance-scheduling decision; accepting a source does not certify a vehicle diagnosis. Completed plans reject new work and serialize acceptance with completion; already accepted retries cannot rewrite history.

Manual routine creation uses an owner-scoped request ID and preserved original creation input. A lost response retries the same operation, creating one routine/instance; a changed payload conflicts instead of silently making another routine. Existing custom routine callers remain compatible. Both new product tables and the owner provenance table have RLS and raw-write restrictions. Cross-owner regression tests cover the new paths.

Run `npm run test:acceptance` from Git Bash with Docker Desktop running and Chrome/Edge installed. It runs app checks, real local SQL/RLS tests, both concurrency checks, web/iOS Hermes exports and the isolated 390px browser walkthrough. Results and screenshots are under `.expo/acceptance/`; the browser uses synthetic responses, while PostgreSQL tests verify actual database behavior. Hosted CI and a physical native build are not implied by local results.

## Recorded results - 2026-12-22

- `npm run test:acceptance`: PASS; 224 app tests, 969 local assertions across 35 SQL files, formatting/lint/strict types, both concurrency checks, web/iOS Hermes exports and the expanded 390px browser flow.
- Clean local bootstrap: all migrations plus 969 assertions PASS in a disposable separate project; only its verified container/volume/directory were removed.
- Linked development `dtgvcgruvslvokivftln`: all 969 assertions across 35 SQL files PASS in a complete run. The new pgTAP fixtures use the same explicit role/schema setup as existing hosted tests.
- Anonymous Data API calls to `get_work_plan_knowledge_candidates` and `get_knowledge_maintenance_templates`: denied (401, SQL 42501).
- Local and linked-development function lint: no new issues; the same three pre-existing Event/unused-variable warnings remain.
- Development website: HTTP 200 at `http://localhost:8082`; normal Expo cache/server preserved by isolated exports and generated-folder watcher exclusions.

Applied locally and to authorized development:

- `20261222160000_add_knowledge_work_recommendations.sql`
- `20261222170000_seed_knowledge_drafts.sql`
- `20261222180000_guard_recommendation_plan_completion.sql`
- `20261222190000_add_reviewed_maintenance_templates.sql`
- `20261222200000_preserve_accepted_source_sets.sql`
- `20261222210000_refresh_knowledge_seed_drafts.sql`

The final forward-only migration corrects text punctuation in unreviewed drafts; it excludes reviewed/published content. The current catalogue generator verifies this refresh migration, while the original initial seed migration remains unchanged. The affected 80 Knowledge SQL assertions are rerun after the refresh.

No reset, production mutation, new dependency or signed/device build was performed. The later owner-approved publication is recorded below. Existing uncommitted work is preserved on `phase5/knowledge-references`; no merge/push or hosted CI execution is claimed. The focused review covered RLS/raw-write grants, trusted curation, metadata immutability/versioning, current-configuration filtering, transaction/retry boundaries, completed-plan protection, immutable history provenance and excluded future scope. Owner content approval and development publication are recorded below; physical acceptance remains independent.

## Owner-approved development publication - 2026-12-22

The owner accepted the publication request with "I think it looks good." A guarded transaction verified all seven claim bodies/versions, eight sources, citation stances/notes, applicability, work relationships and both templates against the approved catalogue before invoking `review_knowledge_claim` and `publish_reviewed_claim`. The same transaction and an idempotent retry were first tested locally and rolled back. Production and user garage records were not modified.

- Development project: `dtgvcgruvslvokivftln`.
- Approved catalogue SHA-256: `2d5780ec8d55a951d87d692751a16d57854d059ceeee53c931896f05eb54bd5c`.
- Published/reviewed claims: 7; evidence: 5 High, 2 Moderate; original sources: 8; enabled manual template records: 2.
- Owner approval and catalogue fingerprint are retained in each claim's review notes. Normal clients still cannot publish or edit curation metadata.
- Authenticated catalogue reads were verified under the authenticated role: all seven claims and both template records are readable. After publication, the complete development suite passes all 969 assertions across 35 files; the local suite also passes all 969 with its draft catalogue.

The source-driven workflows now activate when recorded vehicle components, usage and existing Task areas match. This publication creates no Task, maintenance routine, due state or Event blocker automatically. Physical iPhone/OS evidence and hosted CI remain pending.

The private-reference regression now captures the complete Product Knowledge count before saving, then checks it afterward as the test administrator. This verifies that private saves create no Product Knowledge, including hidden drafts, while allowing an existing reviewed catalogue. No application permissions or publication rules were weakened.
