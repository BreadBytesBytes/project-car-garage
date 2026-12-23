# Phase 6: optional AI and consolidated app validation

The first slice implemented P6-01, P6-02 and P6-07 together. The subsequent slice adds transcription, source excerpts, optional administrative draft extraction and Task connections (P6-03..06); see [the combined voice/source guide](PHASE_6_VOICE_SOURCES.md) for its verification. Full P6-08 live-provider/physical acceptance remains pending.

## Test whenever ready

Open the existing local web app at `http://localhost:8082`, or open the Expo development app on iPhone, and sign in with your existing development account. Under **More > Test the app**, the consolidated checklist groups core garage, Event/device, Knowledge and AI checks. Each check opens the relevant app area and records Passed, Needs work or Pending directly, with passive feedback and no acknowledgement dialog. Results are stored locally for the signed-in account, survive app reloads, and can be corrected. They do not sync between devices. A failed load cannot overwrite earlier results; a failed save retains the previous result.

All checks start Pending. Only the owner records manual results. Browser tests never mark physical keyboard, audio/photo, notifications or calendar checks as passed. Test history-changing completion with disposable records or actual work you intend to record.

For a short gateway walkthrough:

1. Open **More > Optional AI**, select **Off**, and **Save AI mode**. Capture a note and continue your ordinary garage work.
2. In Inbox, `Inspect front brakes` receives a rules suggestion without a provider call. `Rattle at idle` is an observation, with no diagnosis. Overlapping signals such as `Inspect oil leak` remain ambiguous.
3. Capture `Corner after the weekend`, then request the optional suggestion deliberately. Off, unavailable provider or exhausted budget gives a clear fallback; manual destinations and the original capture stay available.
4. Save **On-demand**. After a server administrator configures a provider and verified pricing, request an ambiguous suggestion and repeat it to exercise the cache. Results are labeled AI-assisted and never choose a destination or create work for you.
5. Return to **Test the app** when ready to record your observations. Leave iPhone/OS checks pending until tested on that device.

## Server configuration and privacy

The `ai-gateway` Supabase Edge Function validates each Bearer token with Supabase Auth before parsing its bounded input. The service derives the owner from that validated token. The first slice permits `inbox_classification`; the voice/source slice adds the four explicit operations documented in its guide. Clients cannot choose an unregistered operation, model, rate or owner. No provider key or service-role key belongs in client code or `.env` public variables.

The SQL project policy is disabled/unconfigured by default. An administrator must set **all** of: a verified supported Responses API model, its current input/output USD-per-million-token rates, and `enabled=true` in `private.ai_policy`. The default project monthly estimate budget is $5 USD, shared across all owners and reset by UTC month. The input cap is 8,000 UTF-8 bytes and output cap is 400 tokens. Pricing/model changes are server-only. Do not enable a model using guessed prices or the example model mentioned in the product spec. No expensive fallback is configured.

Set `OPENAI_API_KEY` through the development project's Supabase Secrets UI or a local ignored secrets file with the Supabase CLI. Never paste secrets in chat, commit them, or use production for this test. The function uses Supabase-provided server environment values for Auth/database access; no extra paid dependency is needed. Adding credentials alone does not enable calls until the server policy is configured. Conversely, a configured policy does not prove a key or provider is available; requests report availability gracefully.

For Inbox classification, only the explicitly requested capture text is sent to the provider. No structured vehicle history, VIN, account email, audio, other captures or knowledge claims are included. Text-generation requests set `store: false`; provider-specific processing/retention terms still apply. The other operations' explicit inputs and retention are documented in the voice/source guide. Usage records store operation/model/counts/estimated cost, not capture text or full provider errors. The private result cache is owner-scoped, model/input/version-specific and expires after 30 days; there is no cross-owner cache access. No AI output contributes evidence or alters a maintenance interval, readiness, diagnosis or other domain state.

The adapter follows the official [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) and [structured output guide](https://developers.openai.com/api/docs/guides/structured-outputs). It makes one request to the configured model, requires completed structured output with measured usage and handles refusals/incomplete responses as unavailable. Unsupported or unavailable models are not silently substituted.

## Budget and failure contract

Reserve a conservative estimated maximum before dispatch: UTF-8 input bytes plus a 4,096-token instruction/schema/protocol allowance, and the configured output token cap. All reservations, settings changes and completions serialize on the project policy row. A committed competing reservation counts immediately toward the shared cap. An in-flight identical owner/input request is not sent twice.

Successful calls replace the reservation with the measured-token estimate and cache the validated result transactionally. Network timeouts, missing usage, invalid output and unknown outcomes keep their full reservation, so retries cannot recycle uncertain charges. These retained reservations may make the app refuse further AI early. Do not automatically clear them; reconcile with the provider bill administratively. An already-dispatched request may finish after selecting Off. Cached results may still be returned without a new provider call, following the spec's cache-before-enabled flow.

The cap is enforced on estimates at the administrator-configured prices, not a provider invoice guarantee. Configure accurate/conservative rates and also set a provider-side spending limit. No live paid calls or provider invoice reconciliation have been performed for this slice.

## Automated evidence

`npm run test:acceptance` runs the existing zero-AI regression suite, database/RLS assertions, three concurrency checks, web/iOS Hermes exports and isolated 390px browser checks. New tests cover classification intent/conflicts, no model calls for obvious text, Off/budget/unconfigured/busy fallbacks, schema/usage validation, owner-scoped cache and usage, repeat-request settlement, authentication/input limits, no model fallback, failed settings persistence, and local owner-checklist failure/correction/persistence.

The browser uses synthetic responses and the database suite runs separately against local PostgreSQL. Neither establishes a live authenticated browser-to-Supabase/provider integration or physical-device acceptance. Linked development migration/function checks are recorded after execution below; no reset or production mutation is authorized.

Verified on 2026-12-22:

- The complete local command passes formatting, lint, strict typechecks, **239 app tests**, **1,007 SQL assertions across 36 files**, all three concurrency checks, web/iOS Hermes exports and the expanded browser flow. The final run is recorded in `.expo/acceptance/report.md`. The settings and owner-checklist screenshots were visually reviewed at 390px width.
- Development migrations `20261222220000` and `20261222223000` and the 8.8 kB Edge Function are deployed to the linked development project. The initial full development suite passed 1,004 assertions. After the final cache correction, 974 assertions passed before the last file encountered a temporary login-role connection authentication failure; that file passed all 33 assertions when rerun with a fresh login. Thus every final development assertion was validated, without claiming the interrupted invocation itself passed.
- The deployed endpoint returns 401 for missing/invalid Bearer tokens, 405 for GET and 204 for browser OPTIONS. No owner account, provider credential or paid call was needed for these boundary checks.
- The normal local server was restarted to register the new workspace package. Both the website and its development JavaScript bundle return HTTP 200 on port 8082; its local configuration points to the authorized development project. Database resets and production changes were not performed.
- Focused review covered owner derivation, service-only reservation/cache writes, RLS, conservative charge handling, concurrent reservations, cache-before-availability, Off behavior and absence of garage-state mutation. The review corrections also made More scrollable and kept Save AI mode visually primary. The client workspace adds no third-party dependency and the lockfile change only registers that workspace.
- Development SQL lint adds no new warnings. Its three existing warnings remain the unused variables in `create_issue`/`resolve_task_blocker` and the immutability annotation on `private.event_item_schedule`.

Live provider credentials/model pricing, authenticated live provider behavior and physical owner results remain pending. The voice/source guide tracks the subsequent implementation and automated checks; full P6-08/AC-010 physical/live acceptance remains pending.
