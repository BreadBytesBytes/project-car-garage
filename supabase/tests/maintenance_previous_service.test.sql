begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select plan(44);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a1111111-1111-4111-8111-111111111111', 'previous-a@example.test', '{"time_zone":"America/La_Paz"}'),
  ('b1111111-1111-4111-8111-111111111111', 'previous-b@example.test', '{}');
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'a2222222-2222-4222-8222-222222222222', id, 1992, 'Nissan', '240SX', 'swapped', 1100, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select lives_ok($$select public.save_vehicle_maintenance_baseline(
  'a2222222-2222-4222-8222-222222222222', 'test-service', 'Test service', 'unknown', 'No records yet')$$,
  'baseline creates an explicit owner routine');
select is((select count(*) from public.maintenance_rules), 1::bigint, 'one linked rule per baseline entry');
select is((select count(*) from public.maintenance_instances where status = 'pending'), 1::bigint, 'baseline creates one pending instance');
select ok((select last_service_at is null and last_service_mileage is null and not manual_due from public.maintenance_instances), 'unknown baseline does not fabricate service or attention');
select is((select source_schedule ->> 'mode' from public.maintenance_rules), 'manual', 'baseline has no invented recurring interval');
select lives_ok($$select public.save_vehicle_maintenance_baseline(
  'a2222222-2222-4222-8222-222222222222', 'test-service', 'Test service', 'known', 'Changed previously')$$,
  'known classification can retain imprecise history');
select ok((select last_service_at is null and last_service_mileage is null from public.maintenance_instances where status = 'pending'), 'known label never invents the missing date/mileage');

create temporary table saved_ids as select id from public.maintenance_instances where status = 'pending';
select lives_ok($$select public.record_previous_maintenance_service(
  (select id from saved_ids), date '2026-10-01', 1000, 'mi', 'Receipt retained')$$,
  'owner progressively establishes previous service');
select results_eq($$select last_service_on, last_service_at, last_service_mileage, last_service_notes
  from public.maintenance_instances where status = 'pending'$$,
  $$values (date '2026-10-01', timestamptz '2026-10-01T04:00:00Z', 1000, 'Receipt retained'::text)$$,
  'past civil date is anchored in the account timezone and stored in UTC');
select is((select status from public.maintenance_baseline_entries), 'known', 'previous service establishes known history');
select is((select status from public.maintenance_instances where id = (select id from saved_ids)), 'canceled', 'earlier instance is retained rather than overwritten');
select throws_ok($$select public.record_previous_maintenance_service(
  (select id from saved_ids), date '2026-09-01', 900, 'mi')$$,
  'P0001', null, 'a stale edit cannot overwrite newer service facts');
select throws_ok($$select public.record_previous_maintenance_service(
  (select id from public.maintenance_instances where status = 'pending'), current_date + 2, 1000, 'mi')$$,
  '23514', null, 'future service is rejected server-side');
select throws_ok($$select public.record_previous_maintenance_service(
  (select id from public.maintenance_instances where status = 'pending'), null, -1, 'mi')$$,
  '23514', null, 'negative mileage is rejected server-side');
select throws_ok($$select public.record_previous_maintenance_service(
  (select id from public.maintenance_instances where status = 'pending'), null, 1000, null)$$,
  '23514', null, 'service mileage requires its unit');
select throws_ok($$select public.record_previous_maintenance_service(
  (select id from public.maintenance_instances where status = 'pending'), null, null, null)$$,
  '23514', null, 'blank service entry does not establish invented history');

select lives_ok($$select public.override_maintenance_schedule(
  (select id from public.maintenance_instances where status = 'pending'),
  '{"mode":"interval","mileage":{"amount":100,"unit":"mi"},"elapsedTime":{"amount":30,"unit":"days"}}')$$,
  'owner personalizes the interval');
select results_eq($$select version, source_schedule ->> 'mode', schedule -> 'mileage' ->> 'amount' from public.maintenance_rules$$,
  $$values (2, 'manual'::text, '100'::text)$$, 'override increments rule version and retains original source recommendation');
select ok((select last_service_on = date '2026-10-01' and last_service_mileage = 1000
  from public.maintenance_instances where status = 'pending'), 'interval override carries forward confirmed history');
select lives_ok($$select public.override_maintenance_schedule(
  (select id from public.maintenance_instances where status = 'pending'),
  '{"mode":"interval","mileage":{"amount":100,"unit":"mi"},"elapsedTime":{"amount":30,"unit":"days"}}')$$,
  'reapplying the same schedule is a no-op');
select is((select version from public.maintenance_rules), 2, 'no-op overrides do not create spurious versions');
select is(public.get_vehicle_maintenance_status('a2222222-2222-4222-8222-222222222222') -> 'context' -> 'mileage' ->> 'amount', '1100', 'fresh status input uses actual Vehicle mileage');
select is(public.get_vehicle_maintenance_status('a2222222-2222-4222-8222-222222222222') -> 'context' -> 'completedEvents', '[]'::jsonb, 'no completed motorsport usage exists until attendance is recorded');
select lives_ok($$select public.save_vehicle_maintenance_baseline(
  'a2222222-2222-4222-8222-222222222222', 'test-service', 'Test service', 'needs_attention', 'Inspection requested')$$,
  'attention is an explicit owner observation');
select lives_ok($$select public.record_previous_maintenance_service(
  (select id from public.maintenance_instances where status = 'pending'), null, 1050, 'mi')$$,
  'mileage-only previous service is supported');
select ok((select manual_due and last_service_at is null and last_service_mileage = 1050 from public.maintenance_instances where status = 'pending'), 'previous service preserves current attention and leaves missing date unknown');
select lives_ok($$select public.save_vehicle_maintenance_baseline(
  'a2222222-2222-4222-8222-222222222222', 'test-service', 'Test service', 'unknown')$$,
  'owner can explicitly mark current history unknown again');
select ok((select last_service_at is null and last_service_mileage is null and not manual_due
  from public.maintenance_instances where status = 'pending'), 'unknown restores unevaluable history instead of overdue');
select ok(exists(select 1 from public.maintenance_instances where status = 'canceled' and last_service_mileage = 1050), 'earlier confirmed facts survive clearing current history');
select lives_ok($$select public.save_vehicle_maintenance_baseline(
  'a2222222-2222-4222-8222-222222222222', 'test-service', 'Test service', 'not_applicable')$$,
  'not applicable archives the linked rule');
select throws_ok($$select public.override_maintenance_schedule(
  (select id from public.maintenance_instances where status = 'pending'), '{"mode":"manual"}')$$,
  'P0001', null, 'archived routine cannot be changed by a stale active edit');

set local role postgres;
alter table public.maintenance_baseline_entries disable trigger maintenance_baseline_sync;
insert into public.maintenance_baseline_entries (vehicle_id, item_key, label, status, notes, created_at, updated_at)
values ('a2222222-2222-4222-8222-222222222222', 'legacy-entry', 'Legacy service', 'known', 'Unspecified earlier service',
  '2020-01-01T00:00:00Z', '2021-01-01T00:00:00Z');
alter table public.maintenance_baseline_entries enable trigger maintenance_baseline_sync;
select lives_ok($$select private.sync_maintenance_baseline(b) from public.maintenance_baseline_entries b where item_key = 'legacy-entry'$$,
  'migration backfill supports existing Phase 1 entries');
select results_eq($$select created_at, updated_at from public.maintenance_baseline_entries where item_key = 'legacy-entry'$$,
  $$values (timestamptz '2020-01-01T00:00:00Z', timestamptz '2021-01-01T00:00:00Z')$$,
  'backfill retains original baseline timestamps and notes');
select ok((select i.last_service_at is null and i.last_service_mileage is null and r.schedule = '{"mode":"manual"}'::jsonb
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Legacy service'),
  'backfill never guesses missing service facts or manufacturer intervals');
set local role authenticated;
select lives_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Synthetic source routine', 'service', 'manufacturer',
  'Synthetic fixture recommendation', 'https://example.test/service', 'edition-1',
  '{"mode":"interval","mileage":{"amount":100,"unit":"mi"}}')$$,
  'source-backed routine is explicitly accepted');
select lives_ok($$select public.override_maintenance_schedule(
  (select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
    where r.title = 'Synthetic source routine' and i.status = 'pending'),
  '{"mode":"interval","mileage":{"amount":200,"unit":"mi"}}')$$,
  'source-backed recommendation can be personalized');
select results_eq($$select source_schedule -> 'mileage' ->> 'amount', schedule -> 'mileage' ->> 'amount', source_version
  from public.maintenance_rules where title = 'Synthetic source routine'$$,
  $$values ('100'::text, '200'::text, 'edition-1'::text)$$,
  'original source interval and edition survive personalized reminder changes');
select lives_ok($$select public.override_maintenance_schedule(i.id, r.source_schedule)
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
  where r.title = 'Synthetic source routine' and i.status = 'pending'$$,
  'owner can restore original source schedule');
select is((select version from public.maintenance_rules where title = 'Synthetic source routine'), 3,
  'restoring the source creates a retained rule version');

set local request.jwt.claim.sub = 'b1111111-1111-4111-8111-111111111111';
select throws_ok($$select public.get_vehicle_maintenance_status('a2222222-2222-4222-8222-222222222222')$$,
  'P0002', null, 'cross-user status RPC is denied');
select throws_ok($$select public.record_previous_maintenance_service(
  (select id from saved_ids), date '2026-10-01', 1000, 'mi')$$,
  'P0002', null, 'cross-user previous-service mutation is denied');
set local role anon;
select throws_ok($$select public.override_maintenance_schedule('a1111111-1111-4111-8111-111111111111', '{"mode":"manual"}')$$,
  '42501', null, 'anonymous schedule mutation is denied');
set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select lives_ok($$select public.delete_vehicle('a2222222-2222-4222-8222-222222222222', 'DELETE')$$,
  'confirmed Vehicle deletion handles linked baselines and retained instances');
select is((select count(*) from public.maintenance_rules), 0::bigint, 'controlled deletion leaves no linked maintenance data');
select * from finish(true);
rollback;
