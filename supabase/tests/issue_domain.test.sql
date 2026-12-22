begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(29);

insert into auth.users (id, email) values
  ('51111111-1111-4111-8111-111111111111', 'issue-a@example.com'),
  ('52222222-2222-4222-8222-222222222222', 'issue-b@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  1992, 'Nissan', '240SX', 'modified', 150000, 'mi'
from public.garages where owner_id = '51111111-1111-4111-8111-111111111111';

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select '5bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id,
  1991, 'BMW', '325i', 'stock', 120000, 'mi'
from public.garages where owner_id = '52222222-2222-4222-8222-222222222222';

select extensions.policies_are('public', 'issues', array['Owners can read issues'], 'Issues are owner-readable only');
select extensions.policies_are('public', 'tasks', array['Owners can read tasks'], 'Tasks are owner-readable only');
select extensions.policies_are('public', 'issue_notes', array['Owners can read issue notes'], 'Issue notes are owner-readable only');
select extensions.policies_are('public', 'issue_history', array['Owners can read issue history'], 'Issue history is owner-readable only');

set local role authenticated;
set local request.jwt.claim.sub = '51111111-1111-4111-8111-111111111111';

select extensions.lives_ok($$select public.capture_inbox_item(
  capture_raw_text => 'passenger rear wheel bearing making noise'
)$$, 'an observation is captured before classification');

select extensions.lives_ok($$select public.create_issue(
  '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Passenger rear wheel bearing making noise',
  'Noise observed while driving.',
  requested_inbox_item_id => (select id from public.inbox_items limit 1)
)$$, 'an owner converts an Inbox capture into an Issue');

select extensions.results_eq(
  $$select status, source, source_inbox_item_id is not null from public.issues$$,
  $$values ('needs_review'::text, 'inbox'::text, true)$$,
  'the Issue remains an observation needing review'
);
select extensions.results_eq(
  $$select status, processed_destination_type, raw_text from public.inbox_items$$,
  $$values ('processed'::text, 'issue'::text, 'passenger rear wheel bearing making noise'::text)$$,
  'classification preserves the original Inbox capture'
);
select extensions.results_eq(
  $$select event_type, status from public.issue_history order by occurred_at, id$$,
  $$values ('observed'::text, 'needs_review'::text)$$,
  'Issue history begins with the observation'
);

select extensions.lives_ok($$select public.set_issue_monitoring(
  (select id from public.issues), follow_up_mileage => 151000
)$$, 'an owner sets a mileage monitoring follow-up');
select extensions.results_eq(
  $$select status, monitoring_mileage from public.issues$$,
  $$values ('monitoring'::text, 151000::integer)$$,
  'monitoring state and follow-up are stored'
);
select extensions.lives_ok($$select public.add_issue_note(
  (select id from public.issues), 'Noise is louder during right turns.'
)$$, 'an owner adds an Issue note');

select extensions.lives_ok($$select public.create_task_from_issue(
  (select id from public.issues), 'Inspect passenger rear wheel bearing'
)$$, 'the first Task is created from the Issue');
select extensions.lives_ok($$select public.create_task_from_issue(
  (select id from public.issues), 'Check tire for cupping'
)$$, 'a second Task is created from the same Issue');
select extensions.is((select count(*) from public.tasks), 2::bigint, 'one Issue supports multiple Tasks');
select extensions.is((select status from public.issues), 'action_planned'::text, 'creating a Task marks action planned');

set local role postgres;
update public.tasks set status = 'completed', completed_at = now()
where title = 'Inspect passenger rear wheel bearing';
set local role authenticated;
set local request.jwt.claim.sub = '51111111-1111-4111-8111-111111111111';
select extensions.is((select status from public.issues), 'action_planned'::text, 'Task completion does not auto-resolve the Issue');

select extensions.lives_ok($$select public.resolve_issue((select id from public.issues))$$, 'the owner resolves the Issue explicitly');
select extensions.results_eq(
  $$select status, resolved_at is not null from public.issues$$,
  $$values ('resolved'::text, true)$$,
  'resolution is explicit and timestamped'
);
select extensions.is((select count(*) from public.get_issues()), 0::bigint, 'closed Issues leave the active list');
select extensions.is((select count(*) from public.get_issues(null, true)), 1::bigint, 'closed Issues remain retrievable');
select extensions.is(
  jsonb_array_length(public.get_issue_detail((select id from public.issues)) -> 'tasks'),
  2,
  'Issue detail includes linked Tasks'
);
select extensions.is(
  jsonb_array_length(public.get_issue_detail((select id from public.issues)) -> 'history'),
  6,
  'Issue detail includes meaningful lifecycle history'
);

set local request.jwt.claim.sub = '52222222-2222-4222-8222-222222222222';
select extensions.is((select count(*) from public.issues), 0::bigint, 'another owner cannot read Issues');
select extensions.is((select count(*) from public.tasks), 0::bigint, 'another owner cannot read linked Tasks');
select extensions.throws_ok($$select public.get_issue_detail((select id from public.issues))$$, 'P0002', null, 'another owner cannot load Issue detail');
select extensions.throws_ok($$select public.create_issue(
  '5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Foreign Issue'
)$$, 'P0002', null, 'another owner cannot create an Issue for the Vehicle');

set local request.jwt.claim.sub = '51111111-1111-4111-8111-111111111111';
select extensions.throws_ok($$insert into public.issues (vehicle_id, title)
  values ('5aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Raw Issue')$$,
  '42501', null, 'raw Issue writes are not exposed');
select extensions.throws_ok($$select public.set_issue_monitoring(
  (select id from public.issues), null, null
)$$, '23514', null, 'monitoring needs a date or mileage');

select * from extensions.finish(true);
rollback;
