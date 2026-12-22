begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(28);

insert into auth.users (id, email) values
  ('81111111-1111-4111-8111-111111111111', 'readiness-a@example.com'),
  ('82222222-2222-4222-8222-222222222222', 'readiness-b@example.com');
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = '81111111-1111-4111-8111-111111111111';

insert into public.parts (id, owner_id, name) values
  (
    '85555555-5555-4555-8555-555555555555',
    '81111111-1111-4111-8111-111111111111',
    'Optional open-ended lug nuts'
  ),
  (
    '86666666-6666-4666-8666-666666666666',
    '81111111-1111-4111-8111-111111111111',
    'Required extended wheel studs'
  );
insert into public.vehicle_parts (id, vehicle_id, part_id, status) values
  (
    '83333333-3333-4333-8333-333333333333',
    '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '85555555-5555-4555-8555-555555555555',
    'wanted'
  ),
  (
    '84444444-4444-4444-8444-444444444444',
    '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '86666666-6666-4666-8666-666666666666',
    'ordered'
  );

set local role authenticated;
set local request.jwt.claim.sub = '81111111-1111-4111-8111-111111111111';
select extensions.lives_ok($$select public.create_task(
  '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Inspect strut mount'
)$$, 'a dependency Task is created');
select extensions.lives_ok($$select public.create_task(
  '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Replace front strut'
)$$, 'a dependent Task is created');
select extensions.lives_ok($$select public.add_task_blocker(
  (select id from public.tasks where title = 'Replace front strut'), 'task', null,
  (select id from public.tasks where title = 'Inspect strut mount')
)$$, 'an incomplete Task is recorded as a dependency');
select extensions.is(
  (select status from public.tasks where title = 'Replace front strut'),
  'blocked'::text, 'the incomplete dependency makes the Task Blocked'
);
select extensions.throws_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Replace front strut'), 'ready'
)$$, '23514', null, 'a blocked Task cannot be manually marked Ready');
select extensions.lives_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Inspect strut mount'), 'completed'
)$$, 'the dependency is completed');
select extensions.is(
  (select status from public.tasks where title = 'Replace front strut'),
  'ready'::text, 'completing the dependency makes the Task Ready'
);
select extensions.is(
  (select resolved_at is not null from public.task_blockers
    where task_id = (select id from public.tasks where title = 'Replace front strut')),
  true, 'the completed Task dependency is recorded as resolved'
);

select extensions.lives_ok($$select public.create_task(
  '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Remove old tie rod'
)$$, 'a blocking relation source is created');
select extensions.lives_ok($$select public.create_task(
  '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Align front suspension'
)$$, 'a blocking relation target is created');
select extensions.lives_ok($$select public.add_task_relation(
  (select id from public.tasks where title = 'Remove old tie rod'),
  (select id from public.tasks where title = 'Align front suspension'), 'blocks'
)$$, 'a blocking Task relation is added');
select extensions.is(
  (select status from public.tasks where title = 'Align front suspension'),
  'blocked'::text, 'an incomplete blocking relation makes its target Blocked'
);
select extensions.lives_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Remove old tie rod'), 'completed'
)$$, 'the blocking relation source is completed');
select extensions.is(
  (select status from public.tasks where title = 'Align front suspension'),
  'ready'::text, 'completing the blocking relation source makes the target Ready'
);
select extensions.is(
  (select jsonb_array_length(public.get_task_detail(
    (select id from public.tasks where title = 'Align front suspension')
  )->'blocking_tasks')),
  1, 'Task detail retains the dependency that explains readiness'
);
select extensions.lives_ok($$select public.add_task_blocker(
  (select id from public.tasks where title = 'Align front suspension'),
  'tool', 'Need alignment plates'
)$$, 'a manual blocker can block a previously Ready Task');
select extensions.is(
  (select status from public.tasks where title = 'Align front suspension'),
  'blocked'::text, 'the manual blocker changes readiness to Blocked'
);
select extensions.lives_ok($$select public.resolve_task_blocker(
  (select id from public.tasks where title = 'Align front suspension'),
  (select id from public.task_blockers where details = 'Need alignment plates')
)$$, 'the manual blocker is resolved');
select extensions.is(
  (select status from public.tasks where title = 'Align front suspension'),
  'ready'::text, 'clearing all known blockers restores Ready'
);

select extensions.lives_ok($$select public.create_task(
  '8aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Install wheel studs'
)$$, 'a Task for Part readiness is created');
select extensions.lives_ok($$select public.add_task_part_requirement(
  (select id from public.tasks where title = 'Install wheel studs'),
  '83333333-3333-4333-8333-333333333333', 'optional'
)$$, 'an optional Vehicle Part is linked');
select extensions.is(
  (select status from public.tasks where title = 'Install wheel studs'),
  'backlog'::text, 'an optional Part does not block readiness'
);
select extensions.lives_ok($$select public.add_task_part_requirement(
  (select id from public.tasks where title = 'Install wheel studs'),
  '84444444-4444-4444-8444-444444444444', 'required'
)$$, 'a required Vehicle Part is linked');
select extensions.is(
  (select status from public.tasks where title = 'Install wheel studs'),
  'blocked'::text, 'an unconfirmed required Part blocks the Task'
);
select extensions.throws_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Install wheel studs'), 'ready'
)$$, '23514', null, 'required Part readiness cannot be bypassed');
select extensions.lives_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Install wheel studs'), 'canceled'
)$$, 'a blocked Task can still be canceled');
select extensions.is(
  (select status from public.tasks where title = 'Install wheel studs'),
  'canceled'::text, 'canceling a blocked Task closes it without inventing readiness'
);

set local request.jwt.claim.sub = '82222222-2222-4222-8222-222222222222';
select extensions.throws_ok($$select public.set_task_status(
  (select id from public.tasks limit 1), 'completed'
)$$, 'P0002', null, 'another owner cannot mutate Task readiness');

select * from extensions.finish(true);
rollback;
