begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(40);

create temporary table saved_recommendations (title text, id uuid);
grant select, insert on saved_recommendations to authenticated;

insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'recommend-a@example.com'),
  ('a2222222-2222-4222-8222-222222222222', 'recommend-b@example.com');
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select 'abbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id,
  2014, 'Subaru', 'BRZ', 'stock', 70000, 'mi'
from public.garages where owner_id = 'a2222222-2222-4222-8222-222222222222';

select extensions.policies_are('public', 'recommendations', array['Owners can read recommendations'], 'recommendations are owner-readable only');
select extensions.policies_are('public', 'recommendation_feedback', array['Owners can read recommendation feedback'], 'feedback is owner-readable only');

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select extensions.lives_ok($$select public.create_task(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Replace brake pads',
  task_component_area => 'Front wheel'
)$$, 'the planned Task is created');
select extensions.lives_ok($$select public.create_task(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Inspect rotor',
  task_component_area => 'front wheel'
)$$, 'a same-access candidate is created');
select extensions.lives_ok($$select public.create_task(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Flush brake fluid'
)$$, 'a related candidate is created');
select extensions.lives_ok($$select public.create_task(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Wash car'
)$$, 'an unrelated candidate is created');
select extensions.lives_ok($$select public.create_task(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Remove front wheel'
)$$, 'a prerequisite candidate is created');
select extensions.lives_ok($$select public.create_issue(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Brake hose cracking',
  issue_severity => 'high', issue_component_area => 'Front brakes'
)$$, 'a high-severity Issue is created');
select extensions.lives_ok($$select public.create_task(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Replace brake hose',
  requested_issue_id => (select id from public.issues where title = 'Brake hose cracking')
)$$, 'a candidate is linked to the high-severity Issue');
select extensions.lives_ok($$select public.add_task_relation(
  (select id from public.tasks where title = 'Replace brake pads'),
  (select id from public.tasks where title = 'Flush brake fluid'), 'related'
)$$, 'a known Task relationship is stored');
select extensions.lives_ok($$select public.add_task_blocker(
  (select id from public.tasks where title = 'Replace brake pads'), 'task', null,
  (select id from public.tasks where title = 'Remove front wheel')
)$$, 'a Task dependency is stored');
select extensions.lives_ok($$select public.create_work_plan(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Brake session',
  array[(select id from public.tasks where title = 'Replace brake pads')]
)$$, 'the Work Plan context is created');

select extensions.lives_ok($$select * from public.get_work_plan_recommendation_candidates(
  (select id from public.work_plans where title = 'Brake session')
)$$, 'deterministic candidates are retrieved without AI');
insert into saved_recommendations
select tasks.title, recommendations.id from public.recommendations
join public.tasks on tasks.id = recommendations.candidate_task_id
where recommendations.context_id = (select id from public.work_plans where title = 'Brake session');
select extensions.is(
  (select count(*) from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  )),
  5::bigint, 'every open Task outside the plan is evaluated'
);
select extensions.is(
  (select same_access_area from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where candidate_task->>'title' = 'Inspect rotor'),
  true, 'same access area is detected case-insensitively'
);
select extensions.is(
  (select known_task_relation from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where candidate_task->>'title' = 'Flush brake fluid'),
  true, 'a stored Task relation becomes a scoring signal'
);
select extensions.is(
  (select known_task_relation from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where candidate_task->>'title' = 'Remove front wheel'),
  true, 'a Task dependency becomes a scoring signal'
);
select extensions.is(
  (select high_severity_issue from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where candidate_task->>'title' = 'Replace brake hose'),
  true, 'an open high-severity Issue becomes a scoring signal'
);
select extensions.ok(
  (select not same_access_area and not known_task_relation
      and not high_severity_issue and not upcoming_event
    from public.get_work_plan_recommendation_candidates(
      (select id from public.work_plans where title = 'Brake session')
    ) where candidate_task->>'title' = 'Wash car'),
  'unrelated work receives no invented signal'
);
select extensions.ok(
  not exists (select 1 from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where maintenance_due),
  'maintenance-due remains false until real maintenance instances exist'
);
select extensions.ok(
  not exists (select 1 from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where owned_related_part),
  'owned-Part remains false until real Part states exist'
);

select extensions.throws_ok($$select public.record_recommendation_feedback(
  (select id from saved_recommendations where title = 'Inspect rotor'), 'maybe'
)$$, '23514', null, 'invalid feedback vocabulary is rejected');
select extensions.lives_ok($$select public.record_recommendation_feedback(
  (select id from saved_recommendations where title = 'Inspect rotor'), 'deferred'
)$$, 'a suggestion can be deferred');
select extensions.is(
  (select action from public.recommendation_feedback
    where recommendation_id = (select id from saved_recommendations where title = 'Inspect rotor')),
  'deferred'::text, 'deferred feedback is stored'
);
select extensions.is(
  (select feedback_action from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  ) where candidate_task->>'title' = 'Inspect rotor'),
  'deferred'::text, 'feedback returns in the same recommendation context'
);
select extensions.lives_ok($$select public.record_recommendation_feedback(
  (select id from saved_recommendations where title = 'Inspect rotor'), 'rejected'
)$$, 'the same suggestion can be marked Not Relevant');
select extensions.is(
  (select count(*) from public.recommendation_feedback
    where recommendation_id = (select id from saved_recommendations where title = 'Inspect rotor')),
  1::bigint, 'feedback updates rather than duplicating'
);

select extensions.lives_ok($$select public.accept_work_plan_recommendation(
  (select id from saved_recommendations where title = 'Remove front wheel')
)$$, 'accepting a prerequisite adds it safely');
select extensions.results_eq(
  $$select tasks.title from public.work_plan_tasks
    join public.tasks on tasks.id = work_plan_tasks.task_id
    where work_plan_id = (select id from public.work_plans where title = 'Brake session')
    order by sequence$$,
  $$values ('Remove front wheel'::text), ('Replace brake pads'::text)$$,
  'an accepted prerequisite is sequenced before the Task it blocks'
);
select extensions.is(
  (select action from public.recommendation_feedback
    where recommendation_id = (select id from saved_recommendations where title = 'Remove front wheel')),
  'accepted'::text, 'acceptance feedback is stored'
);
select extensions.is(
  (select count(*) from public.get_work_plan_recommendation_candidates(
    (select id from public.work_plans where title = 'Brake session')
  )),
  4::bigint, 'an accepted Task is no longer a candidate'
);

select extensions.ok(not has_table_privilege('authenticated', 'public.recommendations', 'INSERT'), 'raw recommendation inserts are denied');
select extensions.ok(not has_table_privilege('authenticated', 'public.recommendations', 'UPDATE'), 'raw recommendation updates are denied');
select extensions.ok(not has_table_privilege('authenticated', 'public.recommendation_feedback', 'INSERT'), 'raw feedback inserts are denied');
select extensions.ok(not has_table_privilege('authenticated', 'public.recommendation_feedback', 'DELETE'), 'raw feedback deletes are denied');

set local request.jwt.claim.sub = 'a2222222-2222-4222-8222-222222222222';
select extensions.is((select count(*) from public.recommendations), 0::bigint, 'another owner cannot read recommendations');
select extensions.is((select count(*) from public.recommendation_feedback), 0::bigint, 'another owner cannot read feedback');
select extensions.throws_ok($$select * from public.get_work_plan_recommendation_candidates(
  (select id from public.work_plans limit 1)
)$$, 'P0002', null, 'another owner cannot evaluate a foreign Work Plan');
select extensions.throws_ok($$select public.record_recommendation_feedback(
  (select id from saved_recommendations where title = 'Inspect rotor'), 'rejected'
)$$, 'P0002', null, 'another owner cannot change foreign feedback');
select extensions.throws_ok($$select public.accept_work_plan_recommendation(
  (select id from saved_recommendations where title = 'Flush brake fluid')
)$$, 'P0002', null, 'another owner cannot accept a foreign recommendation');

select * from extensions.finish(true);
rollback;
