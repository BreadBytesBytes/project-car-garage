begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(20);

insert into auth.users (id, email) values
  ('c6111111-1111-4111-8111-111111111111', 'complete-a@example.com'),
  ('c6222222-2222-4222-8222-222222222222', 'complete-b@example.com');
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select 'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'modified', 80000, 'mi'
from public.garages where owner_id = 'c6111111-1111-4111-8111-111111111111';
insert into public.issues (id, vehicle_id, title) values (
  'c6b11111-1111-4111-8111-111111111111',
  'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Front brake noise'
);
insert into public.tasks (id, vehicle_id, issue_id, title) values
  ('c6c11111-1111-4111-8111-111111111111',
   'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'c6b11111-1111-4111-8111-111111111111', 'Replace front brake pads'),
  ('c6c22222-2222-4222-8222-222222222222',
   'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null, 'Flush brake fluid');
insert into public.parts (id, owner_id, name) values
  ('c6d11111-1111-4111-8111-111111111111',
   'c6111111-1111-4111-8111-111111111111', 'Front brake pads'),
  ('c6d22222-2222-4222-8222-222222222222',
   'c6111111-1111-4111-8111-111111111111', 'Brake fluid');
insert into public.vehicle_parts (id, vehicle_id, part_id, status) values
  ('c6e11111-1111-4111-8111-111111111111',
   'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'c6d11111-1111-4111-8111-111111111111', 'owned'),
  ('c6e22222-2222-4222-8222-222222222222',
   'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'c6d22222-2222-4222-8222-222222222222', 'ordered');
insert into public.task_part_requirements (task_id, part_id, requirement_type) values
  ('c6c11111-1111-4111-8111-111111111111',
   'c6e11111-1111-4111-8111-111111111111', 'required'),
  ('c6c22222-2222-4222-8222-222222222222',
   'c6e22222-2222-4222-8222-222222222222', 'required');
insert into public.work_plans (id, vehicle_id, title, status) values
  ('c6f11111-1111-4111-8111-111111111111',
   'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Brake session', 'in_progress'),
  ('c6f22222-2222-4222-8222-222222222222',
   'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Fluid session', 'in_progress');
insert into public.work_plan_tasks (work_plan_id, task_id, sequence) values
  ('c6f11111-1111-4111-8111-111111111111',
   'c6c11111-1111-4111-8111-111111111111', 1),
  ('c6f11111-1111-4111-8111-111111111111',
   'c6c22222-2222-4222-8222-222222222222', 2),
  ('c6f22222-2222-4222-8222-222222222222',
   'c6c22222-2222-4222-8222-222222222222', 1);

set local role anon;
select extensions.throws_ok(
  $$select public.complete_work_plan(
    'c6f11111-1111-4111-8111-111111111111',
    'c6a11111-1111-4111-8111-111111111111',
    array['c6c11111-1111-4111-8111-111111111111'::uuid]
  )$$, '42501', null, 'anonymous clients cannot complete Work Plans'
);

set local role authenticated;
set local request.jwt.claim.sub = 'c6111111-1111-4111-8111-111111111111';
select extensions.lives_ok($$select public.capture_inbox_item(
  'Pads seated cleanly', 'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null,
  'c6f11111-1111-4111-8111-111111111111', null,
  array['c6a22222-2222-4222-8222-222222222222'::uuid]
)$$, 'Work Mode saves its completion capture');
select extensions.lives_ok($$select public.register_inbox_attachment(
  'c6a22222-2222-4222-8222-222222222222',
  (select id from public.inbox_items where raw_text = 'Pads seated cleanly'),
  'photo',
  'c6111111-1111-4111-8111-111111111111/c6a22222-2222-4222-8222-222222222222/photo.jpg',
  'image/jpeg', 1024
)$$, 'Work Mode photo metadata is registered');
select extensions.is(
  (public.get_work_plan_detail('c6f11111-1111-4111-8111-111111111111')
    #>> '{installable_parts,0,part_name}'),
  'Front brake pads'::text, 'completion offers only Owned associated Parts'
);
select extensions.throws_ok($$select public.complete_work_plan(
  'c6f22222-2222-4222-8222-222222222222',
  'c6a33333-3333-4333-8333-333333333333',
  array['c6c22222-2222-4222-8222-222222222222'::uuid],
  array['c6e22222-2222-4222-8222-222222222222'::uuid]
)$$, '23514', null, 'an Ordered Part aborts completion');
select extensions.results_eq(
  $$select work_plans.status, tasks.status
    from public.work_plans join public.work_plan_tasks
      on work_plan_tasks.work_plan_id = work_plans.id
    join public.tasks on tasks.id = work_plan_tasks.task_id
    where work_plans.id = 'c6f22222-2222-4222-8222-222222222222'$$,
  $$values ('in_progress'::text, 'backlog'::text)$$,
  'failed completion rolls back the whole state change'
);
select extensions.lives_ok($$select public.complete_work_plan(
  'c6f11111-1111-4111-8111-111111111111',
  'c6a11111-1111-4111-8111-111111111111',
  array['c6c11111-1111-4111-8111-111111111111'::uuid],
  array['c6e11111-1111-4111-8111-111111111111'::uuid],
  80100, 'Completed safely.', 90
)$$, 'the owner transactionally completes selected work');
select extensions.results_eq(
  $$select status, completed_at is not null from public.tasks
    where id = 'c6c11111-1111-4111-8111-111111111111'$$,
  $$values ('completed'::text, true)$$, 'the selected Task is completed'
);
select extensions.is(
  (select status from public.tasks
   where id = 'c6c22222-2222-4222-8222-222222222222'),
  'backlog'::text, 'an unselected Task remains open'
);
select extensions.is(
  (select status from public.issues
   where id = 'c6b11111-1111-4111-8111-111111111111'),
  'needs_review'::text, 'Task completion does not resolve its Issue'
);
select extensions.results_eq(
  $$select status, installed_date, installed_mileage from public.vehicle_parts
    where id = 'c6e11111-1111-4111-8111-111111111111'$$,
  $$values ('installed'::text, current_date, 80100)$$,
  'the selected Owned Part is installed with date and mileage'
);
select extensions.is(
  (select status from public.work_plans
   where id = 'c6f11111-1111-4111-8111-111111111111'),
  'completed'::text, 'the Work Plan is completed'
);
select extensions.results_eq(
  $$select mileage, notes, actual_duration_minutes from public.work_records
    where work_plan_id = 'c6f11111-1111-4111-8111-111111111111'$$,
  $$values (80100, 'Completed safely.'::text, 90)$$,
  'the Work Record preserves completion facts'
);
select extensions.is(
  (select current_mileage from public.vehicles
   where id = 'c6aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  80100, 'completion updates current mileage'
);
select extensions.is(
  (select count(*) from public.notes where entity_type = 'work_record'
    and body = 'Pads seated cleanly'),
  1::bigint, 'Work Mode text becomes a Work Record Note'
);
select extensions.results_eq(
  $$select entity_type, entity_id = (
      select id from public.work_records
      where work_plan_id = 'c6f11111-1111-4111-8111-111111111111'
    ) from public.attachments
    where id = 'c6a22222-2222-4222-8222-222222222222'$$,
  $$values ('work_record'::text, true)$$,
  'Work Mode media automatically attaches to the Work Record'
);
select extensions.ok(
  (select work_record_id is not null from public.vehicle_part_lifecycle_events
   where vehicle_part_id = 'c6e11111-1111-4111-8111-111111111111'
     and status = 'installed'),
  'Part installation history links to the Work Record'
);
select extensions.lives_ok($$select public.complete_work_plan(
  'c6f11111-1111-4111-8111-111111111111',
  'c6a11111-1111-4111-8111-111111111111',
  array['c6c11111-1111-4111-8111-111111111111'::uuid],
  array['c6e11111-1111-4111-8111-111111111111'::uuid], 80100
)$$, 'retrying the same completion request is safe');
select extensions.results_eq(
  $$select
    (select count(*) from public.work_records
      where work_plan_id = 'c6f11111-1111-4111-8111-111111111111')::bigint,
    (select count(*) from public.work_record_tasks
      where task_id = 'c6c11111-1111-4111-8111-111111111111')::bigint$$,
  $$values (1::bigint, 1::bigint)$$, 'retry creates no duplicate history'
);
set local request.jwt.claim.sub = 'c6222222-2222-4222-8222-222222222222';
select extensions.throws_ok($$select public.complete_work_plan(
  'c6f22222-2222-4222-8222-222222222222',
  'c6a44444-4444-4444-8444-444444444444',
  array['c6c22222-2222-4222-8222-222222222222'::uuid]
)$$, 'P0002', null, 'another owner cannot complete the Work Plan');

select * from extensions.finish(true);
rollback;
