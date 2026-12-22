begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(27);

insert into auth.users (id, email) values
  ('71111111-1111-4111-8111-111111111111', 'task-a@example.com'),
  ('72222222-2222-4222-8222-222222222222', 'task-b@example.com');
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = '71111111-1111-4111-8111-111111111111';
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '7bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id,
  2014, 'Subaru', 'BRZ', 'stock', 70000, 'mi'
from public.garages where owner_id = '72222222-2222-4222-8222-222222222222';

insert into public.parts (id, owner_id, name) values (
  '73333333-3333-4333-8333-333333333333',
  '71111111-1111-4111-8111-111111111111',
  'Front brake pads'
);
insert into public.vehicle_parts (id, vehicle_id, part_id, status) values (
  '74444444-4444-4444-8444-444444444444',
  '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '73333333-3333-4333-8333-333333333333',
  'ordered'
);

select extensions.policies_are('public', 'task_blockers', array['Owners can read task blockers'], 'Task blockers are owner-readable only');
select extensions.policies_are('public', 'task_relations', array['Owners can read task relations'], 'Task relations are owner-readable only');
select extensions.policies_are('public', 'task_part_requirements', array['Owners can read task part requirements'], 'Task Part relationships are owner-readable only');

set local role authenticated;
set local request.jwt.claim.sub = '71111111-1111-4111-8111-111111111111';
select public.create_event('7ddddddd-dddd-4ddd-8ddd-dddddddddddd',
  '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Task context Event', 'track_day', current_date);
select extensions.lives_ok($$select public.create_task(
  '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Replace front brake pads',
  task_priority => 'urgent', task_duration_bucket => '1_to_2_hours',
  task_tools_supplies => array['Jack stands', 'Brake cleaner'],
  requested_event_id => '7ddddddd-dddd-4ddd-8ddd-dddddddddddd'
)$$, 'the owner creates a structured Task');
select extensions.lives_ok($$select public.create_task(
  '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Flush brake fluid',
  task_priority => 'soon'
)$$, 'the owner creates a related Task');
select extensions.results_eq(
  $$select priority, estimated_duration_bucket, tools_supplies
    from public.tasks where title = 'Replace front brake pads'$$,
  $$values ('urgent'::text, '1_to_2_hours'::text, array['Jack stands', 'Brake cleaner']::text[])$$,
  'priority, duration and the simple tools list are stored'
);
select extensions.lives_ok($$select public.set_task_priority(
  (select id from public.tasks where title = 'Replace front brake pads'), 'soon'
)$$, 'Soon is accepted');
select extensions.lives_ok($$select public.set_task_priority(
  (select id from public.tasks where title = 'Replace front brake pads'), 'before_next_event'
)$$, 'Before Next Event is accepted');
select extensions.lives_ok($$select public.set_task_priority(
  (select id from public.tasks where title = 'Replace front brake pads'), 'whenever'
)$$, 'Whenever is accepted');
select extensions.throws_ok($$select public.set_task_priority(
  (select id from public.tasks limit 1), 'critical'
)$$, '23514', null, 'invented priority vocabulary is rejected');

select extensions.lives_ok($$select public.add_task_blocker(
  (select id from public.tasks where title = 'Replace front brake pads'),
  'tool', 'Need a piston compressor'
)$$, 'a tool blocker is added');
select extensions.is(
  (select status from public.tasks where title = 'Replace front brake pads'),
  'blocked'::text, 'adding a blocker transitions the Task to Blocked'
);
select extensions.throws_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Replace front brake pads'), 'planned'
)$$, '23514', null, 'active blockers prevent a non-blocked status');
select extensions.lives_ok($$select public.resolve_task_blocker(
  (select id from public.tasks where title = 'Replace front brake pads'),
  (select id from public.task_blockers limit 1)
)$$, 'the blocker is explicitly resolved');
select extensions.is(
  (select status from public.tasks where title = 'Replace front brake pads'),
  'ready'::text, 'resolving the final blocker makes the Task Ready'
);

select extensions.lives_ok($$select public.add_task_blocker(
  (select id from public.tasks where title = 'Replace front brake pads'), 'task', null,
  (select id from public.tasks where title = 'Flush brake fluid')
)$$, 'another Task can be a blocker');
select extensions.lives_ok($$select public.add_task_relation(
  (select id from public.tasks where title = 'Replace front brake pads'),
  (select id from public.tasks where title = 'Flush brake fluid'), 'same_access_area'
)$$, 'Task relations are explicit');
select extensions.is((select count(*) from public.task_relations), 1::bigint, 'the relation is stored once');

select extensions.is(
  (select event_blocker_confirmed from public.tasks where title = 'Replace front brake pads'),
  false, 'a Task is not an Event blocker by default'
);
select extensions.lives_ok($$select public.set_task_event_blocker(
  (select id from public.tasks where title = 'Replace front brake pads'), true
)$$, 'the user explicitly confirms Event blocker status');
select extensions.is(
  (select event_blocker_confirmed from public.tasks where title = 'Replace front brake pads'),
  true, 'confirmed Event blocker state is stored'
);
select extensions.lives_ok($$select public.add_task_part_requirement(
  (select id from public.tasks where title = 'Replace front brake pads'),
  '74444444-4444-4444-8444-444444444444', 'required'
)$$, 'a required Vehicle Part can be linked');
select extensions.is((select count(*) from public.task_part_requirements), 1::bigint, 'the Part relationship is retained');

set local request.jwt.claim.sub = '72222222-2222-4222-8222-222222222222';
select extensions.is((select count(*) from public.tasks), 0::bigint, 'another owner cannot read Tasks');
select extensions.is((select count(*) from public.task_blockers), 0::bigint, 'another owner cannot read blockers');
select extensions.throws_ok($$select public.get_task_detail(
  (select id from public.tasks limit 1)
)$$, 'P0002', null, 'another owner cannot load Task detail');
select extensions.throws_ok($$select public.create_task(
  '7aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Foreign Task'
)$$, 'P0002', null, 'another owner cannot create work for the Vehicle');

select * from extensions.finish(true);
rollback;
