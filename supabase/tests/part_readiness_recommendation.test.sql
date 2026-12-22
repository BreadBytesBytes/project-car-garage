begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(23);

insert into auth.users (id, email) values
  ('b1111111-1111-4111-8111-111111111111', 'part-integration@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select 'ba111111-1111-4111-8111-111111111111', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages
where owner_id = 'b1111111-1111-4111-8111-111111111111';

select extensions.ok(
  (select convalidated from pg_constraint
    where conname = 'task_part_requirements_vehicle_part_fk'),
  'every Task Part relationship now references a real Vehicle Part'
);

set local role authenticated;
set local request.jwt.claim.sub = 'b1111111-1111-4111-8111-111111111111';

select extensions.lives_ok($$select public.create_task(
  'ba111111-1111-4111-8111-111111111111',
  'Replace wheel studs',
  task_component_area => 'Front wheel'
)$$, 'the wheel-stud Task is created');

select extensions.lives_ok($$select public.create_task(
  'ba111111-1111-4111-8111-111111111111',
  'Install open-ended lug nuts'
)$$, 'the lug-nut candidate Task is created');

select extensions.lives_ok($$select public.create_task(
  'ba111111-1111-4111-8111-111111111111',
  'Due brake inspection',
  task_component_area => 'front wheel'
)$$, 'the brake-inspection candidate Task is created');

select extensions.lives_ok($$select public.create_vehicle_part(
  'ba111111-1111-4111-8111-111111111111',
  'Extended wheel studs',
  lifecycle_status => 'ordered'
)$$, 'ordered wheel studs are recorded');

select extensions.lives_ok($$select public.create_vehicle_part(
  'ba111111-1111-4111-8111-111111111111',
  'Open-ended lug nuts',
  lifecycle_status => 'owned'
)$$, 'owned lug nuts are recorded');

select set_config(
  'test.studs_id',
  (select vehicle_parts.id::text
    from public.vehicle_parts
    join public.parts on parts.id = vehicle_parts.part_id
    where parts.name = 'Extended wheel studs'),
  true
);
select set_config(
  'test.lug_nuts_id',
  (select vehicle_parts.id::text
    from public.vehicle_parts
    join public.parts on parts.id = vehicle_parts.part_id
    where parts.name = 'Open-ended lug nuts'),
  true
);

select extensions.lives_ok($$select public.associate_vehicle_part_task(
  current_setting('test.studs_id')::uuid,
  (select id from public.tasks where title = 'Replace wheel studs'),
  'required'
)$$, 'ordered studs are associated as required');

select extensions.is(
  (select status from public.tasks where title = 'Replace wheel studs'),
  'blocked'::text,
  'an ordered required Part makes the Task Blocked'
);

select extensions.results_eq(
  $$select requirement->>'part_name', requirement->>'part_state'
    from jsonb_array_elements(public.get_task_detail(
      (select id from public.tasks where title = 'Replace wheel studs')
    )->'part_requirements') requirement$$,
  $$values ('Extended wheel studs'::text, 'ordered'::text)$$,
  'Task detail explains the confirmed required Part and state'
);

select extensions.throws_ok($$select public.set_task_status(
  (select id from public.tasks where title = 'Replace wheel studs'),
  'ready'
)$$, '23514', null, 'ordered required Parts cannot be bypassed');

select extensions.lives_ok($$select public.mark_vehicle_part_received(
  current_setting('test.studs_id')::uuid,
  '2026-10-13'
)$$, 'the ordered studs are marked received');

select extensions.is(
  (select status from public.tasks where title = 'Replace wheel studs'),
  'ready'::text,
  'receiving the required Part makes the Task Ready'
);

select extensions.results_eq(
  $$select requirement->>'part_name', requirement->>'part_state'
    from jsonb_array_elements(public.get_task_detail(
      (select id from public.tasks where title = 'Replace wheel studs')
    )->'part_requirements') requirement$$,
  $$values ('Extended wheel studs'::text, 'owned'::text)$$,
  'Task detail immediately reflects the Owned Part state'
);

select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.studs_id')::uuid,
  'ordered'
)$$, 'a lifecycle correction can return the Part to Ordered');

select extensions.is(
  (select status from public.tasks where title = 'Replace wheel studs'),
  'blocked'::text,
  'an unready lifecycle correction blocks the linked Task again'
);

select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.studs_id')::uuid,
  'owned'
)$$, 'the corrected Part returns to Owned');

select extensions.is(
  (select status from public.tasks where title = 'Replace wheel studs'),
  'ready'::text,
  'restoring Owned clears the Part readiness blocker'
);

select extensions.lives_ok($$select public.associate_vehicle_part_task(
  current_setting('test.lug_nuts_id')::uuid,
  (select id from public.tasks where title = 'Install open-ended lug nuts'),
  'related'
)$$, 'owned lug nuts are related to their candidate Task');

select extensions.lives_ok($$select public.create_work_plan(
  'ba111111-1111-4111-8111-111111111111',
  'Wheel session',
  array[(select id from public.tasks where title = 'Replace wheel studs')]
)$$, 'the wheel Work Plan is created');

select extensions.lives_ok($$select *
  from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Wheel session')
  )
$$, 'related work is evaluated deterministically');

select extensions.is(
  (select owned_related_part
    from public.get_work_plan_recommendation_candidates(
      (select id from public.work_plans where title = 'Wheel session')
    )
    where candidate_task->>'title' = 'Install open-ended lug nuts'),
  true,
  'an Owned related Part contributes a recommendation signal'
);

select extensions.is(
  (select same_access_area
    from public.get_work_plan_recommendation_candidates(
      (select id from public.work_plans where title = 'Wheel session')
    )
    where candidate_task->>'title' = 'Due brake inspection'),
  true,
  'the due brake inspection surfaces from the confirmed access area'
);

select extensions.is(
  (select count(*)
    from public.get_work_plan_recommendation_candidates(
      (select id from public.work_plans where title = 'Wheel session')
    )
    where owned_related_part or same_access_area),
  2::bigint,
  'the wheel-stud scenario returns both actionable related Tasks'
);

select * from extensions.finish(true);
rollback;
