begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(20);

create temporary table test_work_mode_ids (id uuid);
grant select, insert on test_work_mode_ids to authenticated;

insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'work-mode-a@example.com'),
  ('a2222222-2222-4222-8222-222222222222', 'work-mode-b@example.com');
insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select 'a3333333-3333-4333-8333-333333333333', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = 'a1111111-1111-4111-8111-111111111111';

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select extensions.lives_ok($$select public.create_task(
  'a3333333-3333-4333-8333-333333333333', 'Replace front brake pads'
)$$, 'the owner creates a Task for Work Mode');
select extensions.lives_ok($$select public.create_work_plan(
  'a3333333-3333-4333-8333-333333333333', 'Garage session',
  array[(select id from public.tasks where title = 'Replace front brake pads')]
)$$, 'the owner creates a Work Plan');
insert into test_work_mode_ids
select id from public.work_plans where title = 'Garage session';

select extensions.lives_ok($$select public.start_work_plan_session(
  (select id from test_work_mode_ids)
)$$, 'Work Mode starts the session');
select extensions.is(
  (select status from public.work_plans where title = 'Garage session'),
  'in_progress'::text, 'the Work Plan is in progress'
);
select extensions.ok(
  (select session_started_at is not null from public.work_plans where title = 'Garage session'),
  'the session start is recorded'
);
select extensions.lives_ok($$select public.start_work_plan_session(
  (select id from test_work_mode_ids)
)$$, 'starting an active session is safely idempotent');
select extensions.throws_ok($$select public.set_work_plan_status(
  (select id from test_work_mode_ids), 'planned'
)$$, '23514', null, 'an active session must be ended through Work Mode');

select extensions.lives_ok($$select public.capture_inbox_item(
  'Found a torn dust boot',
  'a3333333-3333-4333-8333-333333333333',
  null,
  (select id from test_work_mode_ids)
)$$, 'Found Something saves with Work Plan context');
select extensions.is(
  (select work_plan_id from public.inbox_items where raw_text = 'Found a torn dust boot'),
  (select id from test_work_mode_ids),
  'the capture inherits the current Work Plan'
);

select extensions.lives_ok($$select public.finish_work_plan_session(
  (select id from test_work_mode_ids), 'partial'
)$$, 'the owner ends a partially complete session');
select extensions.results_eq(
  $$select status, last_session_outcome from public.work_plans where title = 'Garage session'$$,
  $$values ('planned'::text, 'partial'::text)$$,
  'partial work leaves the Work Plan open'
);
select extensions.is(
  (select status from public.tasks where title = 'Replace front brake pads'),
  'backlog'::text, 'ending the session does not falsely complete its Task'
);
select extensions.ok(
  (select session_ended_at is not null from public.work_plans where title = 'Garage session'),
  'the session end is recorded'
);
select extensions.lives_ok($$select public.start_work_plan_session(
  (select id from test_work_mode_ids)
)$$, 'the owner can resume the open Work Plan later');
select extensions.lives_ok($$select public.finish_work_plan_session(
  (select id from test_work_mode_ids), 'blocked'
)$$, 'the owner can mark the later session blocked');
select extensions.is(
  (select last_session_outcome from public.work_plans where title = 'Garage session'),
  'blocked'::text, 'blocked is recorded without a failed Work Plan state'
);
select extensions.throws_ok($$select public.finish_work_plan_session(
  (select id from test_work_mode_ids), 'failed'
)$$, '23514', null, 'failed is not a supported session outcome');

set local request.jwt.claim.sub = 'a2222222-2222-4222-8222-222222222222';
select extensions.throws_ok($$select public.start_work_plan_session(
  (select id from test_work_mode_ids)
)$$, 'P0002', null, 'another owner cannot start the session');
select extensions.throws_ok($$select public.capture_inbox_item(
  'Foreign capture', null, null,
  (select id from test_work_mode_ids)
)$$, 'P0002', null, 'another owner cannot use the Work Plan as capture context');
select extensions.throws_ok($$select public.finish_work_plan_session(
  (select id from test_work_mode_ids), 'blocked'
)$$, 'P0002', null, 'another owner cannot end the session');

select * from extensions.finish(true);
rollback;
