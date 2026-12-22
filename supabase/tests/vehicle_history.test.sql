begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(29);

insert into auth.users (id, email) values
  ('c7111111-1111-4111-8111-111111111111', 'history-a@example.com'),
  ('c7222222-2222-4222-8222-222222222222', 'history-b@example.com');
insert into public.vehicles (id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id, 2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = 'c7111111-1111-4111-8111-111111111111';
insert into public.work_records (id, vehicle_id, title, completed_at, mileage)
values ('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Original title', '2026-10-13T12:00:00Z', 80000);
insert into public.tasks (id, vehicle_id, title)
values ('c7cccccc-cccc-4ccc-8ccc-cccccccccccc', 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Brake work');
insert into public.work_record_tasks (work_record_id, task_id, task_title)
values ('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c7cccccc-cccc-4ccc-8ccc-cccccccccccc', 'Brake work');
insert into public.vehicle_components (vehicle_id, component_type, model, origin)
values ('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'engine', 'FA20', 'original');
insert into public.modifications (vehicle_id, category, name)
values ('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'brakes', 'Brake upgrade');
insert into public.issues (id, vehicle_id, title)
values ('c7dddddd-dddd-4ddd-8ddd-dddddddddddd', 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Noise');
insert into public.issue_history (issue_id, event_type, status)
values ('c7dddddd-dddd-4ddd-8ddd-dddddddddddd', 'observed', 'needs_review'),
  ('c7dddddd-dddd-4ddd-8ddd-dddddddddddd', 'note_added', 'needs_review');
insert into public.parts (id, owner_id, name)
values ('c7eeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'c7111111-1111-4111-8111-111111111111', 'Pads');
insert into public.vehicle_parts (id, vehicle_id, part_id, status, installed_date)
values ('c7ffffff-ffff-4fff-8fff-ffffffffffff', 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c7eeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'installed', '2026-10-12');
insert into public.work_record_parts (work_record_id, vehicle_part_id, part_name, action, occurred_on)
values ('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c7ffffff-ffff-4fff-8fff-ffffffffffff', 'Pads', 'installed', '2026-10-12');

set local role anon;
select extensions.throws_ok($$select public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$, '42501', null, 'anonymous history denied');
set local role authenticated;
set local request.jwt.claim.sub = 'c7111111-1111-4111-8111-111111111111';
select extensions.is(jsonb_array_length(public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')), 5, 'meaningful history only');
select extensions.is(jsonb_array_length(public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'issue')), 1, 'Issue notes excluded');
select extensions.is(jsonb_array_length(public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'configuration')), 2, 'component and modification snapshots');
select extensions.is(public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'part') #>> '{0,occurredOn}', '2026-10-12', 'Part date preserved without timezone conversion');
select extensions.throws_ok($$select public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'invalid')$$, '23514', null, 'invalid filter rejected');
select extensions.ok(not exists (
  select 1 from jsonb_array_elements(public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')) with ordinality a(value, n)
  join jsonb_array_elements(public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')) with ordinality b(value, n) on b.n = a.n + 1
  where (a.value ->> 'occurredAt')::timestamptz < (b.value ->> 'occurredAt')::timestamptz
), 'timeline newest first');
select extensions.throws_ok($$update public.work_records set title = 'Bypass'$$, '42501', null, 'raw correction denied');
select extensions.throws_ok($$select public.correct_work_record('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Fixed', null, 5, '')$$, '23514', null, 'reason required');
select extensions.throws_ok($$select public.correct_work_record('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Fixed', null, -1, 'Typo')$$, '23514', null, 'negative duration rejected');
select extensions.is(public.correct_work_record('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Fixed title', 'Fixed notes', 45, 'Typo') #>> '{record,title}', 'Fixed title', 'controlled correction succeeds');
select extensions.is((select count(*)::integer from public.work_record_corrections), 1, 'correction retained');
select extensions.is((select previous_value ->> 'title' from public.work_record_corrections), 'Original title', 'original title retained');
select extensions.is((select count(*)::integer from public.work_record_tasks), 1, 'Task relation retained');
select extensions.is((select count(*)::integer from public.work_record_parts), 1, 'Part relation retained');
select extensions.is((select mileage from public.work_records), 80000, 'record mileage preserved');
select extensions.is((select current_mileage from public.vehicles), 80000, 'current mileage preserved');
select extensions.lives_ok($$select public.correct_work_record('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Fixed title', 'Fixed notes', 45, 'Typo')$$, 'safe repeated correction');
select extensions.is((select count(*)::integer from public.work_record_corrections), 1, 'no duplicate correction for unchanged values');

set local role postgres;
update public.vehicle_components set model = 'M50' where vehicle_id = 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.modifications set status = 'removed' where vehicle_id = 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.vehicle_components set model = 'M50' where vehicle_id = 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select extensions.is((select count(*)::integer from public.vehicle_configuration_events), 4, 'changes captured once; unchanged save ignored');
select extensions.ok(exists(select 1 from public.vehicle_configuration_events where previous_value ->> 'model' = 'FA20' and recorded_value ->> 'model' = 'M50'), 'original configuration preserved');
select extensions.ok(exists(select 1 from public.vehicle_configuration_events where previous_value ->> 'status' = 'installed' and recorded_value ->> 'status' = 'removed'), 'modification removal preserves installed history');
set local role postgres;
update public.vehicles set configuration_state = 'swapped' where id = 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.vehicles set configuration_state = 'swapped' where id = 'c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select extensions.is((select count(*)::integer from public.vehicle_configuration_events), 5, 'configuration state changes captured once');
select extensions.ok(exists(select 1 from public.vehicle_configuration_events where previous_value ->> 'configuration_state' = 'stock' and recorded_value ->> 'configuration_state' = 'swapped'), 'previous configuration state preserved');
set local request.jwt.claim.sub = 'c7222222-2222-4222-8222-222222222222';
select extensions.is((select count(*)::integer from public.vehicle_configuration_events), 0, 'cross-user configuration history hidden');
select extensions.is((select count(*)::integer from public.work_record_corrections), 0, 'cross-user corrections hidden');
select extensions.throws_ok($$select public.get_vehicle_history('c7aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$, 'P0002', null, 'cross-user history RPC denied');
select extensions.throws_ok($$select public.correct_work_record('c7bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Stolen', null, null, 'Typo')$$, 'P0002', null, 'cross-user correction denied');
select extensions.throws_ok($$delete from public.vehicle_configuration_events$$, '42501', null, 'raw history deletion denied');
select * from extensions.finish();
rollback;
