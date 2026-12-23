# Phase 6: voice, source excerpts and optional Task connections

This batch implements P6-03..06 on top of the existing optional gateway. The in-app checklist now has 13 owner checks. Automated results do not pass physical iPhone checks, and live provider verification remains pending until the development server is configured.

## Owner walkthrough, whenever ready

Open the local app at `http://localhost:8082`, or the existing Expo development app on iPhone. Use **More > Test the app** to record optional owner results without acknowledgement dialogs. Existing results for the original checks stay on that device/account; the three new checks start Pending.

1. Record/save a voice note in Quick Add. Under **More > Voice notes**, open the uploaded recording and play/pause/replay it. Local pending recordings remain available on the device that captured them; the library lists uploaded media, twenty records per page.
2. Request **Transcribe voice note** explicitly. Off, unavailable configuration, unsupported media or exhausted budget must leave the original available. With a configured provider, compare the text against the audio, edit a misheard term and use the single **Save transcript** action. A failed save retains the text and can be retried. Reloading after a conflicting edit retains the draft and shows the newer saved version before another explicit save.
3. Open a private Reference containing a URL and saved source text. Expand **Optional source assistance** and request a summary. It selects exact excerpts, preserves original links and keeps the Reference unverified. Knowledge summaries require administrator-supplied retrieved source text, rather than substituting the claim body or inventing a summary from a URL. Safety-critical Knowledge keeps the original authoritative instructions primary.
4. Open a Work Plan and its ordinary suggestions first. **Explore other connections (optional AI)** compares saved notes from existing Tasks not already explained by deterministic signals. Read the quoted context. Nothing is added until **Add existing Task**; **Later** and **Not relevant** use the existing contextual feedback. AI does not create a Task or decide readiness.
5. Return to **Test the app** whenever ready to record results. Physical recording/playback, iPhone keyboard behavior while editing, speech terminology accuracy and actual provider responses remain owner/device checks.

Core garage capture, playback, planning, maintenance, Events, Knowledge and history continue without AI. Automatic transcription is off and no background model call is introduced. The existing deterministic Garage Search contract is preserved; no dedicated voice-search feature is added.

## Server policy and data boundaries

| Operation              | Input retrieved by the server                                                                        | Permitted result                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Transcription          | One authenticated owner's existing uploaded audio attachment                                         | Editable transcript on a canonical existing/new note; original audio retained         |
| Source summary         | Own Reference notes + URL, or stored text linked to a published non-safety-critical Knowledge source | Up to three exact saved excerpts with original links; no evidence update              |
| Knowledge draft        | Source text supplied by an administrator, with a trusted authenticated curator                       | One unverified Draft with a context citation and no review/applicability              |
| Other Task connections | Three planned Tasks and five remaining owned candidates after deterministic rules                    | Up to three advisory connections quoting both saved Tasks; no automatic work mutation |

The Edge Function still verifies the Bearer token with Supabase Auth and derives the owner from that response. Requests carry operation, target UUID, source kind and request UUID; callers cannot supply arbitrary source text, audio duration, rates, model, owner or provider URL. All new reservation/settlement/context RPCs are service-only. Notes, voice browsing and transcript editing check ownership; normal clients cannot write provider status or cost records.

Related-work context reuses the existing deterministic candidate function. Its verified owner context is set only within the service transaction and restored immediately. Candidates with deterministic signals or published-source relationships, or previous accepted/deferred/rejected feedback, are excluded. Current context is checked again before a provider result is cached. Accepted Tasks still go through the existing transactional domain operation.

Transcripts reuse `public.notes`, linked to the authoritative audio attachment. A stable meaningful note is reused under the attachment lock; note bodies and existing capture/history context are retained. Revision checks prevent stale edits, identical save retries return the current result, and a newer manual transcript invalidates an in-flight machine result. Completion never recreates a note removed while the provider was running. Reading the library or transcript creates no note. An existing transcript is the canonical cache and is never replaced by an old provider result.

## Budget and media limits

All operations share the existing UTC-month $5 USD default project estimate cap. The common project policy row serializes old Inbox text reservations, new text/audio reservations, mode changes and completions. New operation policies default disabled/unconfigured. Server mode Off is enforced regardless of client visibility. There is one pinned model per operation and no automatic provider retry or more expensive fallback.

Text context is capped at 8,000 UTF-8 bytes, with a 4,096-token instruction/schema allowance. New text operations default to an 800-token output cap, configurable only on the server within 32..1,200. Stored context includes at most three source windows of 1,600 characters, or a Reference window of 1,600 characters; it is not the whole linked page. Structured outputs must use exact source/task IDs and contiguous saved quotes. Unknown usage, invalid output, changed context and provider failures retain their conservative reservation.

Transcription supports the capture formats inspected by the gateway: ordinary AAC-LC M4A, WebM/Opus and PCM WAV. It fetches only the owner's registered private-storage path, with a 20 MiB streaming limit. It inspects coded samples/packet timing and container durations before dispatch; it does not trust client duration or MIME/extension claims. AAC uses a conservative four-frame sample bound. The inspected upper bound must fit 600 seconds, so longer/unsupported recordings can remain playable while transcription is unavailable. Native iPhone AAC interoperability still requires device acceptance.

Transcription policy uses a verified **duration-priced** model and USD-per-minute rate. Success retains the inspected-duration estimate instead of inventing a token-to-duration conversion. Reported token counts or duration are logged separately when available; a reported duration exceeding the inspected bound is rejected. Unknown/failed charges remain reserved. The estimate may exceed the invoice, particularly for AAC. Configure conservative current pricing and a provider-side spending limit; the application cap is an estimate control, not an invoice guarantee. No paid provider call is required by the automated suite.

The adapter follows the official [file transcription endpoint](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create) and [GPT-Transcribe model documentation](https://developers.openai.com/api/docs/models/gpt-transcribe). Source operations use the existing [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create). Model names and prices are deliberately server configuration; no deprecated model or speculative price is silently substituted.

## Development configuration and administrative drafts

The linked development project remains `dtgvcgruvslvokivftln`. No production mutation, reset, automatic source ingestion or publication is authorized. Configure `OPENAI_API_KEY` only through Supabase's server secrets, never client `.env` public variables or Git. Credentials alone do not enable calls: the project switch and the individual `private.ai_operation_policy` row must be enabled with a supported model and verified rates. **More > Optional AI > Operation availability** reports each user-facing policy's availability without exposing keys or private rates.

New operation policy rows are `transcription`, `source_summary`, `knowledge_draft` and `related_reasoning`. The transcription row needs `audio_usd_per_minute`; the other rows need input/output USD-per-million-token rates. The project monthly budget remains in `private.ai_policy`. The existing Inbox classifier retains its own configured model and 400-token limit.

Knowledge source text is supplied deliberately in `private.ai_source_text`, keyed by an existing `knowledge_sources.id`. Store only material you have retrieved and may use, and increment its revision when updating it. This does not change published source metadata or evidence. Private References can summarize their own already-saved notes without this administrative table. Bare URLs are never fetched by the feature.

Candidate extraction additionally requires the authenticated account's **trusted app metadata** `garage_curator=true`, assigned through an administrative Auth path. User-editable metadata cannot grant this permission. Normal owner screens have no publication/curation controls. With a short-lived curator access token supplied through the environment, the development-only helper is:

```bash
node scripts/extract-knowledge-candidate.mjs --help
node scripts/extract-knowledge-candidate.mjs "$SOURCE_ID" "$REQUEST_ID"
```

The helper reads the existing ignored mobile development configuration, requires `GARAGE_CURATOR_ACCESS_TOKEN`, refuses other projects and prints only status/request/candidate IDs. Never pass a secret as an argument, commit it or paste it in chat. Source text/model pricing and the trusted account must already be configured.

A successful request creates an unverified, safety-conservative Draft with an original-source **context** citation. It creates no supporting evidence vote, applicability, human review, publication, maintenance routine, Task or blocker. Complete the existing human curation process before any publication. Cached candidates reflect the actual current lifecycle; reviewed or removed candidates are not silently recreated.

## Verification

Verified locally on 2026-12-23:

- Formatting, lint, strict workspace typechecks and all **263 app tests** pass. The final local SQL regression passes **1,074 assertions across 38 files**, including ownership, service-only access, manual-edit precedence, removed-note protection and curator-only unverified drafts.
- The complete `npm run test:acceptance` passed all three concurrency checks, web/iOS Hermes exports and the expanded 390px browser workflow. Its SQL step passed 1,072 assertions; the final full SQL run above includes two additional removed-note assertions added during review. No new third-party dependency was introduced.
- Mixed Inbox text/audio reservations respect the same project cap. The browser checks explicit transcription failure/retry, retained audio, unchanged-payload transcript save retries and exact source excerpts without changing evidence. A real browser-encoded synthetic WebM/Opus recording passes the gateway media inspector; this uses no microphone, garage audio or paid provider.
- The voice and source screenshots were visually reviewed at mobile width. The normal website and development JavaScript bundle both return HTTP 200 at `http://localhost:8082`.
- The additive migrations (`20261223120000`, `20261223130000`), unused-variable cleanup (`20261223140000`) and the updated 25 kB `ai-gateway` function are deployed to development. All **1,074 linked development assertions** pass in two sequential batches (570 + 504), using fresh temporary logins. The endpoint returns 401 for missing/invalid Bearer tokens, 405 for GET and 204 for OPTIONS.
- The declaration-only cleanup was followed by all 30 source-assistance assertions passing again locally and in development. Final development SQL lint adds no warnings: the three existing warnings remain the unused variables in `create_issue`/`resolve_task_blocker` and the immutability annotation on `private.event_item_schedule`.
- Focused review against the gateway checkpoint covered owner derivation, RPC privileges, exact-quote/ID validation, source lifecycle, retained audio, conservative budget settlement and retry safety. Review added the guard preventing late transcription from recreating a removed note. The secret scan found no suspect files among the 339 tracked/nonignored files checked; local environment and acceptance artifacts remain ignored.

The browser uses synthetic backend/provider responses and a synthetic audio stream; it does not establish a live authenticated browser-to-provider integration or iPhone acceptance. Live configuration, real speech recognition/terminology, actual authenticated provider behavior, native iPhone AAC interoperability and physical OS acceptance remain pending in the in-app owner checklist. No paid provider call, database reset or production modification was performed.
