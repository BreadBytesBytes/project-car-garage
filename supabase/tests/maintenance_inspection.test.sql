begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select plan(24);
insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'inspection-a@example.test'),
  ('b1111111-1111-4111-8111-111111111111', 'inspection-b@example.test');
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'a2222222-2222-4222-8222-222222222222', id, 1992, 'Nissan', '240SX', 'stock', 1100, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';
set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select public.create_maintenance_rule('a2222222-2222-4222-8222-222222222222', 'Test inspection', 'inspection', 'user_custom', 'Test source', null, '1', '{"mode":"manual"}');
select public.create_maintenance_rule('a2222222-2222-4222-8222-222222222222', 'Test service', 'service', 'user_custom', 'Test source', null, '1', '{"mode":"manual"}');
create temporary table initial_instance as select i.id from public.maintenance_instances i
join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test inspection';
select lives_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a3333333-3333-4333-8333-333333333333', 'good', 'No concern observed')$$, 'Good is an observation, not a diagnosis');
select lives_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a4444444-4444-4444-8444-444444444444', 'monitor', 'Watch recorded condition')$$, 'Monitor is retained independently');
select lives_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a5555555-5555-4555-8555-555555555555', 'needs_attention', 'Visible condition needs review')$$, 'Needs Attention records confirmed observation');
select is((select count(*) from public.issues), 0::bigint, 'no Issue is created without user action');
select is((select count(*) from public.work_records), 0::bigint, 'an observation is not maintenance completion');
select ok((select bool_and(status = 'pending' and last_service_at is null and last_service_mileage is null)
  from public.maintenance_instances), 'observations do not reset intervals or invent service history');
select results_eq($$select mileage, mileage_unit, rule_snapshot -> 'source' ->> 'label' from public.maintenance_inspection_observations
  where id = 'a5555555-5555-4555-8555-555555555555'$$,
  $$values (1100, 'mi'::text, 'Test source'::text)$$, 'inspection retains actual mileage, units and provenance');
select lives_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a5555555-5555-4555-8555-555555555555', 'needs_attention', 'Visible condition needs review')$$, 'uncertain saves retry idempotently');
select is((select count(*) from public.maintenance_inspection_observations), 3::bigint, 'retry creates no duplicate observation');
select throws_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a5555555-5555-4555-8555-555555555555', 'good', null)$$, 'P0001', null, 'retry key cannot overwrite earlier evidence');
select throws_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a6666666-6666-4666-8666-666666666666', 'diagnosed', null)$$, '23514', null, 'unapproved diagnosis outcome rejected');
select throws_ok($$select public.record_maintenance_inspection_observation((select i.id from public.maintenance_instances i
  join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service'),
  'a6666666-6666-4666-8666-666666666666', 'good', null)$$, '23514', null, 'service and inspection remain distinct');
select public.override_maintenance_schedule((select id from initial_instance), '{"mode":"interval","eventCount":2}');
select is((select entry -> 'latest_inspection' ->> 'outcome'
  from jsonb_array_elements(public.get_vehicle_maintenance_status('a2222222-2222-4222-8222-222222222222') -> 'items') entry
  where entry -> 'rule' ->> 'title' = 'Test inspection'),
  'needs_attention', 'latest observation follows its routine across interval revisions');
select throws_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a7777777-7777-4777-8777-777777777777', 'good', null)$$, 'P0001', null, 'stale pending instance cannot receive a new observation');
select lives_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a5555555-5555-4555-8555-555555555555', 'needs_attention', 'Visible condition needs review')$$, 'exact retry remains safe after interval revision');
select throws_ok($$update public.maintenance_inspection_observations set outcome = 'good'$$, '42501', null, 'raw evidence updates denied');
select throws_ok($$delete from public.maintenance_inspection_observations$$, '42501', null, 'raw evidence deletion denied');
set local request.jwt.claim.sub = 'b1111111-1111-4111-8111-111111111111';
select is((select count(*) from public.maintenance_inspection_observations), 0::bigint, 'cross-user RLS hides observations');
select throws_ok($$select public.get_maintenance_inspection_observation('a5555555-5555-4555-8555-555555555555')$$,
  'P0002', null, 'cross-user Issue prefill cannot read evidence');
select throws_ok($$select public.record_maintenance_inspection_observation((select id from initial_instance),
  'a8888888-8888-4888-8888-888888888888', 'good', null)$$, 'P0002', null, 'cross-user observation writes rejected');
set local role anon;
select throws_ok($$select public.get_maintenance_inspection_observation('a5555555-5555-4555-8555-555555555555')$$,
  '42501', null, 'anonymous observation API access denied');
set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select is(public.get_maintenance_inspection_observation('a5555555-5555-4555-8555-555555555555') ->> 'notes',
  'Visible condition needs review', 'owner can retrieve exact observed text for review');
select lives_ok($$select public.delete_vehicle('a2222222-2222-4222-8222-222222222222', 'DELETE')$$,
  'controlled Vehicle deletion includes observations');
select is((select count(*) from public.maintenance_inspection_observations), 0::bigint, 'controlled deletion leaves no observation rows');
select * from finish(true);
rollback;
