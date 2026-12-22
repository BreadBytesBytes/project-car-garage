begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select plan(51);
insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'completion-a@example.test'),
  ('b1111111-1111-4111-8111-111111111111', 'completion-b@example.test');
update public.profiles set time_zone = 'Pacific/Kiritimati' where id = 'a1111111-1111-4111-8111-111111111111';
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'a2222222-2222-4222-8222-222222222222', id, 1992, 'Nissan', '240SX', 'stock', 1100, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'a2222222-2222-4222-8222-222222222223', id, 2013, 'Scion', 'FR-S', 'stock', 500, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';
insert into public.parts (id, owner_id, name) values
  ('a3333333-3333-4333-8333-333333333333', 'a1111111-1111-4111-8111-111111111111', 'Test filter');
insert into public.vehicle_parts (id, vehicle_id, part_id, status) values
  ('a4444444-4444-4444-8444-444444444444', 'a2222222-2222-4222-8222-222222222222', 'a3333333-3333-4333-8333-333333333333', 'owned'),
  ('a4444444-4444-4444-8444-444444444445', 'a2222222-2222-4222-8222-222222222223', 'a3333333-3333-4333-8333-333333333333', 'owned'),
  ('a4444444-4444-4444-8444-444444444446', 'a2222222-2222-4222-8222-222222222222', 'a3333333-3333-4333-8333-333333333333', 'ordered');
insert into public.vehicle_components (id, vehicle_id, component_type, origin)
values ('a6666666-6666-4666-8666-666666666666', 'a2222222-2222-4222-8222-222222222222', 'engine', 'original');
insert into public.work_plans(id, vehicle_id, title, status) values
  ('a7777777-7777-4777-8777-777777777777', 'a2222222-2222-4222-8222-222222222222', 'Test Work Plan', 'in_progress');
set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select public.save_vehicle_maintenance_baseline('a2222222-2222-4222-8222-222222222222', 'test-service', 'Test service', 'needs_attention', null);
select public.create_maintenance_rule('a2222222-2222-4222-8222-222222222222', 'Test inspection', 'inspection', 'user_custom', 'Test source', null, '1', '{"mode":"interval","mileage":{"amount":100,"unit":"mi"}}');
select public.create_maintenance_rule('a2222222-2222-4222-8222-222222222222', 'Component service', 'service', 'user_custom', 'Test source', null, '1', '{"mode":"manual"}', 'a6666666-6666-4666-8666-666666666666');
create temporary table originals as select i.id, r.title from public.maintenance_instances i
  join public.maintenance_rules r on r.id = i.rule_id;
select public.override_maintenance_schedule((select id from originals where title = 'Test service'), '{"mode":"interval","mileage":{"amount":100,"unit":"mi"}}');
update originals set id = (select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending') where title = 'Test service';

select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1200, 'mi', null, array['a4444444-4444-4444-8444-444444444445'::uuid])$$, '23514', null, 'another Vehicle Part is rejected');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1200, 'mi', null, array['a4444444-4444-4444-8444-444444444446'::uuid])$$, '23514', null, 'only Owned Parts can be installed');
select is((select count(*) from public.work_records), 0::bigint, 'failed completions create no record');
select is((select current_mileage from public.vehicles where id = 'a2222222-2222-4222-8222-222222222222'), 1100, 'failed completion leaves mileage unchanged');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1100, 'mi', 'good')$$, '23514', null, 'service does not accept inspection outcomes');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test inspection'), gen_random_uuid(), 1100, 'mi')$$, '23514', null, 'inspection requires an explicit outcome');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1099, 'mi')$$, 'P0001', null, 'stale mileage cannot silently lower the odometer');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1100, 'km')$$, 'P0001', null, 'stale units are rejected');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), null, 1100, 'mi')$$, '23514', null, 'completion needs a stable request ID');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), -1, 'mi')$$, '23514', null, 'server rejects negative completion mileage');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test inspection'), gen_random_uuid(), 1100, 'mi', 'diagnosed')$$, '23514', null, 'server rejects invented inspection outcomes');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1100, 'mi', null, '{}', repeat('x',10001))$$, '23514', null, 'server enforces completion note limit');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1100, 'mi', null, array['a4444444-4444-4444-8444-444444444444'::uuid,'a4444444-4444-4444-8444-444444444444'::uuid])$$, '23514', null, 'duplicate Part selections rejected');
select lives_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), 'a5555555-5555-4555-8555-555555555555', 1200, 'mi', null, array['a4444444-4444-4444-8444-444444444444'::uuid], 'Used test supplies')$$, 'completion commits service, Part and next instance');
select results_eq($$select status, inspection_outcome, completion_input ->> 'notes' from public.maintenance_instances where id = (select id from originals where title = 'Test service')$$,
  $$values ('completed'::text, null::text, 'Used test supplies'::text)$$, 'completed instance retains explicit request');
select is((select count(*) from public.work_records), 1::bigint, 'completion creates one Work Record');
select ok((select work_plan_id is null and title = 'Test service' and mileage = 1200 and notes = 'Used test supplies' from public.work_records), 'standalone maintenance history retains work and consumables notes');
select results_eq($$select vp.status, vp.installed_mileage, rp.part_name from public.vehicle_parts vp join public.work_record_parts rp on rp.vehicle_part_id = vp.id$$,
  $$values ('installed'::text, 1200, 'Test filter'::text)$$, 'selected Owned Part becomes Installed and is snapshotted');
select ok((select work_record_id is not null from public.vehicle_part_lifecycle_events where vehicle_part_id = 'a4444444-4444-4444-8444-444444444444' and status = 'installed'), 'Part lifecycle links to Work Record');
select results_eq($$select i.last_service_mileage, i.last_service_mileage_unit, i.manual_due from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending'$$,
  $$values (1200, 'mi'::text, false)$$, 'exactly one next instance anchors to completion facts');
select ok((select i.last_service_on = (i.last_service_at at time zone 'Pacific/Kiritimati')::date from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending'), 'completion civil date uses account timezone');
select is((select status from public.maintenance_baseline_entries where item_key = 'test-service'), 'known', 'completion establishes known baseline and clears explicit maintenance attention');
select is((select current_mileage from public.vehicles where id = 'a2222222-2222-4222-8222-222222222222'), 1200, 'completion updates mileage transactionally');
select is((select count(*) from public.vehicle_mileage_history where mileage = 1200), 1::bigint, 'completion appends mileage history once');
select lives_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), 'a5555555-5555-4555-8555-555555555555', 1200, 'mi', null, array['a4444444-4444-4444-8444-444444444444'::uuid], 'Used test supplies')$$, 'lost-response retry returns the original Work Record');
select is((select count(*) from public.work_records), 1::bigint, 'retry creates no duplicate Work Record');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), 'a5555555-5555-4555-8555-555555555555', 1200, 'mi', null, '{}', 'Changed payload')$$, 'P0001', null, 'request cannot rewrite a successful completion');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), gen_random_uuid(), 1200, 'mi')$$, 'P0001', null, 'second request cannot re-complete old instance');
select throws_ok($$select public.complete_work_plan('a7777777-7777-4777-8777-777777777777', 'a5555555-5555-4555-8555-555555555555', '{}')$$, '23505', null, 'Work Plan cannot reuse a maintenance request');
select public.correct_work_record((select id from public.work_records), 'Corrected title', 'Corrected notes', null, 'Test correction');
select lives_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), 'a5555555-5555-4555-8555-555555555555', 1200, 'mi', null, array['a4444444-4444-4444-8444-444444444444'::uuid], 'Used test supplies')$$, 'original retry survives an audited Work Record correction');
select public.override_maintenance_schedule((select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending'), '{"mode":"interval","mileage":{"amount":200,"unit":"mi"}}');
select throws_ok($$select public.complete_maintenance((select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'canceled' limit 1), gen_random_uuid(), 1200, 'mi')$$, 'P0001', null, 'interval revisions invalidate stale completion forms');
select is(public.get_work_record_detail((select id from public.work_records)) -> 'maintenance' -> 'ruleSnapshot' -> 'schedule' -> 'mileage' ->> 'amount', '100', 'completed Work Record retains historical effective interval');
select is(public.get_work_record_detail((select id from public.work_records)) -> 'maintenance' -> 'ruleSnapshot' -> 'sourceSchedule' ->> 'mode', 'manual', 'original recommendation survives completion and override');
select lives_ok($$select public.complete_maintenance((select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending'), 'a5555555-5555-4555-8555-555555555556', 1400, 'mi')$$, 'next interval can itself be completed');
select is((select count(*) from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'completed'), 2::bigint, 'repeated intervals retain both completed instances');
select is((select last_service_mileage from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending'), 1400, 'next interval restarts from latest completion');
select lives_ok($$select public.complete_maintenance((select id from originals where title = 'Test inspection'), gen_random_uuid(), 1400, 'mi', 'needs_attention', '{}', 'Observed mark')$$, 'inspection can complete with Needs Attention');
select is((select count(*) from public.issues), 0::bigint, 'completed inspection never auto-creates an Issue');
select is((select entry -> 'latest_inspection' ->> 'outcome' from jsonb_array_elements(public.get_vehicle_maintenance_status('a2222222-2222-4222-8222-222222222222') -> 'items') entry where entry -> 'rule' ->> 'title' = 'Test inspection'), 'needs_attention', 'next instance retains attention from completed inspection');
select lives_ok($$select public.complete_maintenance((select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test inspection' and i.status = 'pending'), gen_random_uuid(), 1400, 'mi', 'good')$$, 'later explicit Good inspection supersedes earlier attention');
select is((select entry -> 'latest_inspection' ->> 'outcome' from jsonb_array_elements(public.get_vehicle_maintenance_status('a2222222-2222-4222-8222-222222222222') -> 'items') entry where entry -> 'rule' ->> 'title' = 'Test inspection'), 'good', 'next instance uses new explicit outcome');
select throws_ok($$update public.maintenance_instances set completion_input = '{}'$$, '42501', null, 'raw completion writes denied');
set local role postgres;
update public.vehicle_components set is_current = false where id = 'a6666666-6666-4666-8666-666666666666';
set local role authenticated;
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Component service'), gen_random_uuid(), 1400, 'mi')$$, 'P0001', null, 'replaced component cannot be completed');
set local role postgres;
insert into public.work_records (id, vehicle_id, work_plan_id, completion_request_id, title, completed_at)
values ('a8888888-8888-4888-8888-888888888888', 'a2222222-2222-4222-8222-222222222222', 'a7777777-7777-4777-8777-777777777777', 'a9999999-9999-4999-8999-999999999999', 'Other completion', now());
set local role authenticated;
select throws_ok($$select public.complete_maintenance((select i.id from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id where r.title = 'Test service' and i.status = 'pending'), 'a9999999-9999-4999-8999-999999999999', 1400, 'mi')$$, 'P0001', null, 'maintenance cannot reuse a Work Plan completion request');
set local request.jwt.claim.sub = 'b1111111-1111-4111-8111-111111111111';
select is((select count(*) from public.work_records), 0::bigint, 'cross-user RLS hides maintenance Work Records');
select throws_ok($$select public.get_work_record_detail('a8888888-8888-4888-8888-888888888888')$$, 'P0002', null, 'cross-user Work Record getter denies access');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Test service'), 'a5555555-5555-4555-8555-555555555555', 1200, 'mi')$$, 'P0002', null, 'cross-user retry cannot retrieve completion');
select throws_ok($$select public.complete_maintenance((select id from originals where title = 'Component service'), gen_random_uuid(), 1400, 'mi')$$, 'P0002', null, 'cross-user completion denied');
set local role anon;
select throws_ok($$select public.complete_maintenance(gen_random_uuid(), gen_random_uuid(), 1400, 'mi')$$, '42501', null, 'anonymous completion denied');
set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select lives_ok($$select public.delete_vehicle('a2222222-2222-4222-8222-222222222222', 'DELETE')$$, 'controlled Vehicle deletion includes recurring completion history');
select is((select count(*) from public.work_records), 0::bigint, 'controlled deletion leaves no maintenance Work Records');
select * from finish(true);
rollback;
