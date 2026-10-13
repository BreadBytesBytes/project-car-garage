# Future Ideas Register

These capabilities were intentionally preserved during product discovery but are **outside the V1 acceptance boundary** unless explicitly promoted. Codex must not implement them simply because they look useful.

## Capture, UX, and navigation

- Native Share to Garage from Safari/Chrome/eBay/Amazon — **V1 stretch / V1.1**.
- Automatic metadata extraction from shared product/reference URLs.
- Automatic action extraction from voice notes.
- Voice-note automatic summarization.
- Search inside voice-note transcripts — V1.1/easy after transcription exists.
- Siri/platform voice shortcuts for “Add garage note”.
- Home-screen, lock-screen, and wearable widgets.
- Vehicle quick switcher.
- Customizable navigation and dashboards.
- Garage themes / vehicle-specific themes.
- Semantic natural-language garage search / “Ask my Garage”.
- Advanced universal command palette.
- Rich notification actions.
- Full offline-first conflict-free synchronization.
- Multi-device simultaneous collaboration.
- On-device transcription where practical.

## Vehicle, telemetry, and maintenance

- OBD/GPS/telemetry integration.
- Automatic track hours, engine hours, laps, and distance ingestion.
- Telemetry-derived/adaptive maintenance intervals.
- Usage-severity/wear modeling.
- Structured measurements over time.
- Brake-pad thickness and tire-wear trends.
- Compression/leakdown history.
- Fluid analysis history.
- Predictive component failure analysis.
- Component serial-number tracking.
- Component lifecycle across multiple vehicles.
- Automatic OEM/service-data licensing integration.
- Maintenance templates shared between users.
- Environmental/geographic maintenance considerations.

## Work planning and garage operations

- Cross-garage “I have X hours—what should I work on?” optimization.
- Automatic garage-session scheduling.
- Advanced time optimization across vehicles.
- Reusable Work Plan templates.
- Full tool inventory and tool availability.
- Shared consumables inventory.
- Full spare-parts inventory and storage locations.
- Minimum-stock reminders.
- Recurring problem/pattern detection from history.
- Personal job-duration learning.
- Automatic Work Record summaries from notes/media.

## Parts and commerce

- Automated eBay/Amazon/Summit/RockAuto offer retrieval.
- Automatic Puerto Rico shipping/tax/landed-cost calculation.
- Package tracking and automatic delivery status.
- Price-drop alerts and price history.
- Authorized-dealer verification.
- Marketplace counterfeit/risk analysis.
- Community fitment confirmation.
- Affiliate purchasing/monetization.
- Advanced build-cost analytics.
- Cost-per-event / annual motorsport cost.
- Low-friction Part intake from a pasted product page or user-provided order/receipt. Extract available structured metadata to prefill the product URL, name, manufacturer, part number/SKU, category, quantity, retailer/seller, item price, shipping, tax/fees, and delivery estimate. Show the source for each extracted value, leave unavailable fields unknown, and require the user to review/edit before saving. Handle login-gated or extraction-blocked pages gracefully; never invent fitment, compatibility, costs, or safety-critical specifications.
- Automatic classification of shared product/reference URLs, with an explicit choice to save as a Part, RetailerOffer, private reference, or ordinary Inbox item.
- Minimum-typing UX across high-frequency flows: inherit confirmed Vehicle/Task context, use sensible non-sensitive defaults, reuse explicitly confirmed data, and offer editable suggestions from pasted links, receipts, photos/OCR, or order text. Clearly distinguish confirmed, extracted, and inferred values; core entry must still work when extraction or optional AI is unavailable.

## Events and motorsport

- Weather-aware event preparation.
- Import motorsport schedules/club calendars.
- Automatic registration links/status.
- Structured lap/run/timing/results/classes/penalties.
- Telemetry-linked event records.
- Event-specific vehicle configurations and setup sheets.
- Tire pressure/temperature logging by run/session.
- Motorsport equipment inventory and expiration tracking.
- Packing lists by event type.
- Trailer/tow-vehicle preparation.
- Crew/team event collaboration.
- Automatic post-event voice-note summarization.
- Season-level maintenance planning.
- Track/venue knowledge profiles.
- Cross-event reliability/performance history.

## Knowledge and community

- Controlled automated crawling of approved sources — V1.x/later.
- Crawl4AI ingestion worker — V1.x/later.
- Semantic search with pgvector when measured benefit exists.
- Automated Knowledge Claim extraction, clustering, and deduplication.
- Independent-source evidence graph.
- Detection that many references derive from one original claim.
- Contradiction detection and evidence recalculation.
- Source-change/freshness monitoring.
- Recall/TSB monitoring.
- Cross-language automotive knowledge ingestion.
- Opt-in, context-aware YouTube tutorial discovery while evaluating an Issue or planning/starting a Task. Search using the confirmed Vehicle make/model/current configuration plus the recorded observation or chosen work; show candidate videos with applicability and source-quality cues, let the user save useful videos as private references, and never treat a video as a diagnosis or authoritative safety specification.
- YouTube transcript ingestion and chapter extraction.
- Forum-thread summarization.
- “What changed since I last researched this?”
- Community review/voting and expert/verifier roles.
- Community-submitted technical knowledge.
- Platform-specific knowledge maintainers.
- Full structured repair procedures.
- Licensed service/manual/diagram integrations.
- Authoritative torque/specification database.
- Comparison of aftermarket manufacturer instructions against OEM requirements.
- Knowledge graph: vehicle → component → failure mode → symptom → inspection → repair.
- Cross-user maintenance/reliability statistics.
- Personal knowledge promoted into reusable private rules.

## Sharing, teams, and business

- Read-only build/work-plan sharing — V1.1/later.
- Beautiful public/shareable Build Log.
- Vehicle maintenance/build report and sale package.
- Mechanic/service summary export.
- Selective privacy controls for shared reports.
- CSV/JSON/PDF garage export — V1.1/later.
- Professional shop workflows, technicians, labor rates, billing.
- Race-team accounts, roles, and shared inventory.
- Multiple Garages per account.
- Public community/social features only if product need is proven.
- Family/shared garage permissions.

## History and analytics

- Historical configuration reconstruction by date/event.
- “What setup was I running at this event?”
- Before/after photo comparison.
- Automatic photo organization/classification.
- OCR extraction from receipts.
- Automatic receipt vendor/amount extraction.
- Detailed maintenance vs modification cost analytics.
- Estimated vs actual job-time analytics.
- Component-level reliability history.
- Compare reliability before/after modifications.
- Search attachment contents.
- Vehicle sale/service verification reports.

## Platform/settings/infrastructure

- Advanced quiet-hour schedules.
- Per-device notification profiles.
- Recommendation-intensity preferences.
- Automatic transcription preference/premium mode.
- AI provider/model selection for advanced users.
- Local/self-hosted AI mode.
- Per-feature AI permissions.
- Detailed AI-cost dashboards.
- Encrypted/private document vault.
- Scheduled data exports/backups.
- Region-specific retailer preferences.
- Advanced feature-flag/A-B testing infrastructure.
