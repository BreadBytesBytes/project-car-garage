begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(39);

create temporary table test_work_plan_ids (id uuid);
grant select, insert on test_work_plan_ids to authenticated;

insert into auth.users (id, email) values
  ('91111111-1111-4111-8111-111111111111', 'plan-a@example.com'),
  ('92222222-2222-4222-8222-222222222222', 'plan-b@example.com');
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = '91111111-1111-4111-8111-111111111111';
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '9bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id,
  2014, 'Subaru', 'BRZ', 'stock', 70000, 'mi'
from public.garages where owner_id = '92222222-2222-4222-8222-222222222222';

select extensions.policies_are('public', 'work_plans', array['Owners can read work plans'], 'Work Plans are owner-readable only');
select extensions.policies_are('public', 'work_plan_tasks', array['Owners can read work plan tasks'], 'Work Plan Tasks are owner-readable only');
select extensions.policies_are('public', 'work_plan_checklist_items', array['Owners can read work plan checklist'], 'checklist items are owner-readable only');

set local role authenticated;
set local request.jwt.claim.sub = '91111111-1111-4111-8111-111111111111';
select extensions.lives_ok($$select public.create_task(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Remove front wheel'
)$$, 'the owner creates a dependency Task');
select extensions.lives_ok($$select public.create_task(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Replace front brake pads'
)$$, 'the owner creates a dependent Task');
select extensions.lives_ok($$select public.create_task(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Flush brake fluid'
)$$, 'the owner creates another Task');
select extensions.lives_ok($$select public.add_task_blocker(
  (select id from public.tasks where title = 'Replace front brake pads'),
  'task', null,
  (select id from public.tasks where title = 'Remove front wheel')
)$$, 'the dependent Task records its prerequisite');

select extensions.lives_ok($$select public.create_work_plan(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Saturday brake work',
  array[
    (select id from public.tasks where title = 'Remove front wheel'),
    (select id from public.tasks where title = 'Replace front brake pads')
  ], '2026-10-17', 'half_day'
)$$, 'a Work Plan is created with the dependency first');
insert into test_work_plan_ids
select id from public.work_plans where title = 'Saturday brake work';
select extensions.results_eq(
  $$select planned_date, available_time_bucket from public.work_plans
    where title = 'Saturday brake work'$$,
  $$values ('2026-10-17'::date, 'half_day'::text)$$,
  'optional date and available time are stored'
);
select extensions.results_eq(
  $$select work_plan_tasks.sequence, tasks.title
    from public.work_plan_tasks join public.tasks on tasks.id = work_plan_tasks.task_id
    where work_plan_id = (select id from test_work_plan_ids)
    order by sequence$$,
  $$values (1, 'Remove front wheel'::text), (2, 'Replace front brake pads'::text)$$,
  'the selected Task sequence is stored'
);
select extensions.throws_ok($$select public.create_work_plan(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Wrong order',
  array[
    (select id from public.tasks where title = 'Replace front brake pads'),
    (select id from public.tasks where title = 'Remove front wheel')
  ]
)$$, '23514', null, 'a dependency cannot follow the work it blocks');
select extensions.throws_ok($$select public.create_work_plan(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Duplicate Task',
  array[
    (select id from public.tasks where title = 'Remove front wheel'),
    (select id from public.tasks where title = 'Remove front wheel')
  ]
)$$, '23514', null, 'a Task cannot appear twice');
select extensions.is(
  (select count(*) from public.get_work_plans()),
  1::bigint, 'the owner lists the Work Plan'
);
select extensions.is(
  (select jsonb_array_length(public.get_work_plan_detail(
    (select id from test_work_plan_ids)
  )->'tasks')),
  2, 'detail contains the ordered Tasks'
);
select extensions.is(
  (select status from public.tasks where title = 'Replace front brake pads'),
  'blocked'::text, 'the plan preserves descriptive Task readiness state'
);
select extensions.lives_ok($$select public.set_work_plan_status(
  (select id from test_work_plan_ids), 'planned'
)$$, 'the owner can mark the draft as Planned');
select extensions.is(
  (select status from public.work_plans where id = (select id from test_work_plan_ids)),
  'planned'::text, 'Planned status is stored'
);

select extensions.lives_ok($$select public.add_work_plan_checklist_item(
  (select id from test_work_plan_ids), 'Lay out tools'
)$$, 'a checklist step is added separately');
select extensions.is(
  (select count(*) from public.work_plan_tasks where work_plan_id = (select id from test_work_plan_ids)),
  2::bigint, 'adding a checklist step does not create a Task'
);
select extensions.lives_ok($$select public.toggle_work_plan_checklist_item(
  (select id from test_work_plan_ids),
  (select id from public.work_plan_checklist_items where work_plan_id = (select id from test_work_plan_ids)),
  true
)$$, 'a checklist step can be completed');
select extensions.ok(
  (select completed_at is not null from public.work_plan_checklist_items
    where work_plan_id = (select id from test_work_plan_ids)),
  'checklist completion time is stored'
);

select extensions.lives_ok($$select public.add_work_plan_task(
  (select id from test_work_plan_ids),
  (select id from public.tasks where title = 'Flush brake fluid')
)$$, 'another Task can be appended');
select extensions.is(
  (select count(*) from public.work_plan_tasks where work_plan_id = (select id from test_work_plan_ids)),
  3::bigint, 'the Work Plan now contains three Tasks'
);
select extensions.throws_ok($$select public.set_work_plan_task_order(
  (select id from test_work_plan_ids),
  array[
    (select id from public.tasks where title = 'Replace front brake pads'),
    (select id from public.tasks where title = 'Remove front wheel'),
    (select id from public.tasks where title = 'Flush brake fluid')
  ]
)$$, '23514', null, 'reordering cannot violate dependencies');
select extensions.lives_ok($$select public.set_work_plan_task_order(
  (select id from test_work_plan_ids),
  array[
    (select id from public.tasks where title = 'Remove front wheel'),
    (select id from public.tasks where title = 'Flush brake fluid'),
    (select id from public.tasks where title = 'Replace front brake pads')
  ]
)$$, 'a dependency-consistent order is accepted');
select extensions.results_eq(
  $$select tasks.title from public.work_plan_tasks
    join public.tasks on tasks.id = work_plan_tasks.task_id
    where work_plan_id = (select id from test_work_plan_ids)
    order by sequence$$,
  $$values ('Remove front wheel'::text), ('Flush brake fluid'::text), ('Replace front brake pads'::text)$$,
  'the new Task order is stored'
);
select extensions.lives_ok($$select public.remove_work_plan_task(
  (select id from test_work_plan_ids),
  (select id from public.tasks where title = 'Flush brake fluid')
)$$, 'a Task can be removed');
select extensions.is(
  (select count(*) from public.work_plan_tasks where work_plan_id = (select id from test_work_plan_ids)),
  2::bigint, 'two Tasks remain after removal'
);
select extensions.lives_ok($$select public.remove_work_plan_task(
  (select id from test_work_plan_ids),
  (select id from public.tasks where title = 'Replace front brake pads')
)$$, 'the dependent Task can be removed');
select extensions.throws_ok($$select public.remove_work_plan_task(
  (select id from test_work_plan_ids),
  (select id from public.tasks where title = 'Remove front wheel')
)$$, '23514', null, 'a Work Plan cannot lose its final Task');

select extensions.ok(not has_table_privilege('authenticated', 'public.work_plans', 'INSERT'), 'raw Work Plan inserts are denied');
select extensions.ok(not has_table_privilege('authenticated', 'public.work_plan_tasks', 'UPDATE'), 'raw Task ordering updates are denied');
select extensions.ok(not has_table_privilege('authenticated', 'public.work_plan_checklist_items', 'DELETE'), 'raw checklist deletes are denied');

set local request.jwt.claim.sub = '92222222-2222-4222-8222-222222222222';
select extensions.is((select count(*) from public.work_plans), 0::bigint, 'another owner cannot read Work Plans');
select extensions.is((select count(*) from public.work_plan_tasks), 0::bigint, 'another owner cannot read Work Plan Tasks');
select extensions.is((select count(*) from public.work_plan_checklist_items), 0::bigint, 'another owner cannot read checklist items');
select extensions.throws_ok($$select public.get_work_plan_detail(
  (select id from test_work_plan_ids)
)$$, 'P0002', null, 'another owner cannot load Work Plan detail');
select extensions.throws_ok($$select public.set_work_plan_status(
  (select id from test_work_plan_ids), 'draft'
)$$, 'P0002', null, 'another owner cannot mutate the Work Plan');
select extensions.throws_ok($$select public.create_work_plan(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Foreign plan',
  array[(select id from public.tasks limit 1)]
)$$, 'P0002', null, 'another owner cannot plan work for a foreign Vehicle');

select * from extensions.finish(true);
rollback;
