begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(17);

insert into auth.users(id, email) values
  ('c9111111-1111-4111-8111-111111111111', 'delayed-a@example.com'),
  ('c9222222-2222-4222-8222-222222222222', 'delayed-b@example.com');
insert into public.vehicles(id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit)
select 'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id, 2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages where owner_id = 'c9111111-1111-4111-8111-111111111111';
insert into public.tasks(id, vehicle_id, title)
values ('c9bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Inspect brakes');
insert into public.work_plans(id, vehicle_id, title, status)
values ('c9cccccc-cccc-4ccc-8ccc-cccccccccccc', 'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Brake session', 'in_progress');
insert into public.work_plan_tasks(work_plan_id, task_id, sequence)
values ('c9cccccc-cccc-4ccc-8ccc-cccccccccccc', 'c9bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 1);

set local role authenticated;
set local request.jwt.claim.sub = 'c9111111-1111-4111-8111-111111111111';
select public.capture_inbox_item('Noise observed during session', 'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null,
  'c9cccccc-cccc-4ccc-8ccc-cccccccccccc', null,
  array['c9d11111-1111-4111-8111-111111111111'::uuid, 'c9d22222-2222-4222-8222-222222222222'::uuid, 'c9d44444-4444-4444-8444-444444444444'::uuid]);
select set_config('test.session_capture_id', (select id::text from public.inbox_items where raw_text = 'Noise observed during session'), true);
select extensions.lives_ok($$select public.register_inbox_attachment(
  'c9d11111-1111-4111-8111-111111111111',
  (select id from public.inbox_items where raw_text = 'Noise observed during session'), 'photo',
  'c9111111-1111-4111-8111-111111111111/c9d11111-1111-4111-8111-111111111111/photo.jpg', 'image/jpeg', 512
)$$, 'photo uploaded before completion');
select extensions.lives_ok($$select public.complete_work_plan(
  'c9cccccc-cccc-4ccc-8ccc-cccccccccccc', 'c9eeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  array['c9bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid]
)$$, 'completion succeeds while another media upload is pending');
select set_config('test.completed_record_id', (select id::text from public.work_records where work_plan_id = 'c9cccccc-cccc-4ccc-8ccc-cccccccccccc'), true);
select extensions.lives_ok($$select public.register_inbox_attachment(
  'c9d22222-2222-4222-8222-222222222222',
  (select id from public.inbox_items where raw_text = 'Noise observed during session'), 'audio',
  'c9111111-1111-4111-8111-111111111111/c9d22222-2222-4222-8222-222222222222/voice.m4a', 'audio/mp4', 512
)$$, 'delayed voice upload registers after completion');
select extensions.is((select entity_type from public.attachments where id = 'c9d22222-2222-4222-8222-222222222222'), 'work_record', 'late media links to the completed Work Record');
select extensions.is(jsonb_array_length(public.get_work_record_detail((select id from public.work_records where work_plan_id = 'c9cccccc-cccc-4ccc-8ccc-cccccccccccc')) -> 'attachments'), 2, 'Work Record exposes both early and delayed uploads');
select extensions.lives_ok($$select public.create_issue(
  'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Noise to investigate',
  requested_inbox_item_id => (select id from public.inbox_items where raw_text = 'Noise observed during session')
)$$, 'session capture can subsequently become an Issue');
select extensions.is((select count(*)::integer from public.attachments where entity_type = 'work_record' and issue_id is not null), 2, 'Issue conversion retains Work Record media and Issue linkage');
select extensions.is((public.register_inbox_attachment(
  'c9d44444-4444-4444-8444-444444444444', current_setting('test.session_capture_id')::uuid, 'photo',
  'c9111111-1111-4111-8111-111111111111/c9d44444-4444-4444-8444-444444444444/late-photo.jpg', 'image/jpeg', 512
)).entity_type, 'work_record', 'photo uploaded after completion and Issue conversion links to the Work Record');
select extensions.is(jsonb_array_length(public.get_work_record_detail(current_setting('test.completed_record_id')::uuid) -> 'attachments'), 3, 'historical detail includes the late photo and original voice/photo');
select extensions.is((public.register_inbox_attachment(
  'c9d22222-2222-4222-8222-222222222222',
  (select id from public.inbox_items where raw_text = 'Noise observed during session'), 'audio',
  'c9111111-1111-4111-8111-111111111111/c9d22222-2222-4222-8222-222222222222/voice.m4a', 'audio/mp4', 512
)).entity_type, 'work_record', 'upload retry preserves the Work Record target');

select public.capture_inbox_item('Ordinary capture', 'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', null, null, null,
  array['c9d33333-3333-4333-8333-333333333333'::uuid]);
select public.create_issue('c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ordinary observation',
  requested_inbox_item_id => (select id from public.inbox_items where raw_text = 'Ordinary capture'));
select extensions.is((public.register_inbox_attachment(
  'c9d33333-3333-4333-8333-333333333333',
  (select id from public.inbox_items where raw_text = 'Ordinary capture'), 'photo',
  'c9111111-1111-4111-8111-111111111111/c9d33333-3333-4333-8333-333333333333/photo.jpg', 'image/jpeg', 512
)).entity_type, 'issue', 'ordinary delayed Issue media still links to its Issue');

set local request.jwt.claim.sub = 'c9222222-2222-4222-8222-222222222222';
select extensions.is((select count(*)::integer from public.attachments), 0, 'another user cannot see delayed attachments');
select extensions.throws_ok($$select public.get_work_record_detail(current_setting('test.completed_record_id')::uuid)$$, 'P0002', null, 'foreign Work Record cannot be read');
select extensions.throws_ok($$select public.register_inbox_attachment(
  'c9d22222-2222-4222-8222-222222222222', current_setting('test.session_capture_id')::uuid, 'audio',
  'c9222222-2222-4222-8222-222222222222/c9d22222-2222-4222-8222-222222222222/voice.m4a', 'audio/mp4', 512
)$$, 'P0002', null, 'another user cannot register media against an unowned capture');
set local request.jwt.claim.sub = 'c9111111-1111-4111-8111-111111111111';
select extensions.lives_ok($$select public.delete_vehicle('c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'DELETE')$$, 'controlled deletion removes a Vehicle with completed Work Plan links');
select extensions.is((select count(*)::integer from public.work_plan_tasks where work_plan_id = 'c9cccccc-cccc-4ccc-8ccc-cccccccccccc'), 0, 'Work Plan links removed before Vehicle Tasks');
select extensions.is((select count(*)::integer from public.work_records where vehicle_id = 'c9aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 0, 'completed Work Records removed by controlled deletion');
select * from extensions.finish();
rollback;
