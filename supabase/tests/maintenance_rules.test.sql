begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select plan(37);

insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'maintenance-a@example.test'),
  ('b1111111-1111-4111-8111-111111111111', 'maintenance-b@example.test');
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'a2222222-2222-4222-8222-222222222222', id, 1992, 'Nissan', '240SX', 'swapped', 1000, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'b2222222-2222-4222-8222-222222222222', id, 1995, 'BMW', 'M3', 'stock', 1000, 'mi'
from public.garages where owner_id = 'b1111111-1111-4111-8111-111111111111';
insert into public.vehicle_components (id, vehicle_id, component_type, origin, is_current, family) values
  ('a3333333-3333-4333-8333-333333333333', 'a2222222-2222-4222-8222-222222222222', 'engine', 'swapped', true, 'M50'),
  ('a4444444-4444-4444-8444-444444444444', 'a2222222-2222-4222-8222-222222222222', 'engine', 'original', false, 'KA24'),
  ('b3333333-3333-4333-8333-333333333333', 'b2222222-2222-4222-8222-222222222222', 'engine', 'original', true, 'S50');

select ok(private.valid_maintenance_schedule('{"mode":"manual"}'), 'manual schedules are supported');
select ok(private.valid_maintenance_schedule('{"mode":"interval","mileage":{"amount":100,"unit":"mi"},"elapsedTime":{"amount":12,"unit":"months"},"eventCount":2}'), 'combined schedules are supported');
select ok(not private.valid_maintenance_schedule('{"mode":"interval"}'), 'empty interval is invalid');
select ok(not private.valid_maintenance_schedule('{"mode":"manual","eventCount":1}'), 'manual cannot silently add automatic intervals');
select ok(not private.valid_maintenance_schedule('{"mode":"interval","eventCount":0}'), 'zero interval is invalid');
select ok(not private.valid_maintenance_schedule('{"mode":"interval","eventCount":1.5}'), 'fractional event count is invalid');
select ok(not private.valid_maintenance_schedule('{"mode":"interval","elapsedTime":{"amount":1,"unit":"hours"}}'), 'unapproved usage units are invalid');
select ok(not private.valid_maintenance_schedule('{"mode":"interval","mileage":{"amount":100,"unit":"mi","wear":2}}'), 'unknown interval keys are invalid');
select ok(not private.valid_maintenance_schedule('{"mode":"interval","eventCount":null}'), 'null interval is invalid');
select ok(not private.valid_maintenance_schedule('{"mode":"interval","elapsedTime":{"amount":120001,"unit":"months"}}'), 'out of range calendar intervals are invalid');

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select lives_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Test inspection', 'inspection', 'user_custom',
  'Owner test recommendation', null, 'v1', '{"mode":"manual"}')$$, 'owner explicitly creates a manual rule');
select lives_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Test engine service', 'service', 'manufacturer',
  'Synthetic source fixture', 'https://example.test/source', 'edition-1',
  '{"mode":"interval","mileage":{"amount":100,"unit":"mi"},"elapsedTime":{"amount":30,"unit":"days"},"eventCount":2}',
  'a3333333-3333-4333-8333-333333333333')$$, 'rule applies independently to the swapped engine');
select is((select count(*) from public.maintenance_instances), 2::bigint, 'each rule creates one instance transactionally');
select ok((select bool_and(last_service_at is null and last_service_mileage is null and not manual_due and status = 'pending')
  from public.maintenance_instances), 'initial instances retain unknown history without inventing attention');
select results_eq($$select origin, source_version, version from public.maintenance_rules where title = 'Test engine service'$$,
  $$values ('manufacturer'::text, 'edition-1'::text, 1)$$, 'source origin and versions are retained');
select ok((select bool_and(source_schedule = schedule) from public.maintenance_rules), 'source interval is retained independently from effective schedule');
select is(jsonb_array_length(public.get_vehicle_maintenance_instances('a2222222-2222-4222-8222-222222222222')), 2, 'owner loads rules and historical instance context');
select throws_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Other engine', 'service', 'user_custom', 'Owner', null, '1',
  '{"mode":"manual"}', 'b3333333-3333-4333-8333-333333333333')$$, '23514', null, 'cross-Vehicle component rejected');
select throws_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Old engine', 'service', 'user_custom', 'Owner', null, '1',
  '{"mode":"manual"}', 'a4444444-4444-4444-8444-444444444444')$$, '23514', null, 'historical component cannot create an active routine');
select throws_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Invalid', 'service', 'user_custom', 'Owner', null, '1',
  '{"mode":"interval","eventCount":-1}')$$, '23514', null, 'invalid schedule is rejected server-side');
select throws_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Invalid', 'service', 'user_custom', 'Owner', 'javascript:alert(1)', '1',
  '{"mode":"manual"}')$$, '23514', null, 'unsafe source URL is rejected server-side');
select is((select count(*) from public.maintenance_rules), 2::bigint, 'invalid requests leave no rules or orphan instances');
select throws_ok($$update public.maintenance_rules set schedule = '{"mode":"manual"}'$$, '42501', null, 'raw rule updates cannot overwrite source recommendations');
select throws_ok($$delete from public.maintenance_instances$$, '42501', null, 'raw instance deletion is forbidden');

set local request.jwt.claim.sub = 'b1111111-1111-4111-8111-111111111111';
select is((select count(*) from public.maintenance_rules), 0::bigint, 'cross-user rules are hidden by RLS');
select is((select count(*) from public.maintenance_instances), 0::bigint, 'cross-user instances and their source snapshots are hidden by RLS');
select throws_ok($$select public.get_vehicle_maintenance_instances('a2222222-2222-4222-8222-222222222222')$$,
  'P0002', null, 'cross-user read RPC rejected');
select throws_ok($$select public.create_maintenance_rule(
  'a2222222-2222-4222-8222-222222222222', 'Hijack', 'service', 'user_custom', 'Owner', null, '1',
  '{"mode":"manual"}')$$, 'P0002', null, 'cross-user write RPC rejected');

set local role anon;
select throws_ok($$select public.get_vehicle_maintenance_instances('a2222222-2222-4222-8222-222222222222')$$,
  '42501', null, 'anonymous RPC access denied');
select throws_ok($$select * from public.maintenance_rules$$, '42501', null, 'anonymous table access denied');

set local role postgres;
select throws_ok($$insert into public.maintenance_instances (rule_id)
  select id from public.maintenance_rules where title = 'Test engine service'$$,
  '23505', null, 'only one pending instance per rule');
update public.maintenance_rules set schedule = '{"mode":"interval","eventCount":3}', version = 2
where title = 'Test engine service';
select is((select i.rule_snapshot -> 'schedule' ->> 'eventCount'
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
  where r.title = 'Test engine service'), '2', 'historical schedule survives a rule revision');
select is((select i.rule_snapshot ->> 'version'
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
  where r.title = 'Test engine service'), '1', 'historical rule version survives a revision');
update public.maintenance_instances set status = 'canceled'
where rule_id in (select id from public.maintenance_rules where title = 'Test engine service');
insert into public.maintenance_instances (rule_id)
select id from public.maintenance_rules where title = 'Test engine service';
select is((select i.rule_snapshot ->> 'version'
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
  where r.title = 'Test engine service' and i.status = 'pending'), '2', 'new instances snapshot the revised rule');
select ok((select bool_and(source_schedule ->> 'eventCount' = '2') from public.maintenance_rules where title = 'Test engine service'),
  'personalized interval leaves original recommendation intact');

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select lives_ok($$select public.delete_vehicle('a2222222-2222-4222-8222-222222222222', 'DELETE')$$,
  'controlled permanent Vehicle deletion includes maintenance');
select is((select count(*) from public.maintenance_instances), 0::bigint, 'controlled deletion removes all owner instance history');
select * from finish(true);
rollback;
