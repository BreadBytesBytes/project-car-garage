begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;

select plan(27);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'inbox-a@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'inbox-b@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', garages.id,
  1992, 'Nissan', '240SX', 'stock', 150000, 'mi'
from public.garages
where owner_id = '11111111-1111-1111-1111-111111111111';

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state, current_mileage, mileage_unit
)
select
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', garages.id,
  1991, 'BMW', '325i', 'stock', 120000, 'mi'
from public.garages
where owner_id = '22222222-2222-2222-2222-222222222222';

insert into public.inbox_items (id, garage_id, vehicle_id, raw_text)
select
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc', garages.id,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Original seeded note'
from public.garages
where owner_id = '11111111-1111-1111-1111-111111111111';

select policies_are(
  'public',
  'inbox_items',
  array['Owners can read inbox items'],
  'Inbox items have only the owner-read policy'
);

set local role anon;
select throws_ok(
  $$select * from public.inbox_items$$,
  '42501',
  null,
  'anonymous clients cannot read Inbox items'
);
select throws_ok(
  $$select public.capture_inbox_item(capture_raw_text => 'anonymous note')$$,
  '42501',
  null,
  'anonymous clients cannot execute Inbox operations'
);

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.create_event('dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Capture context Event', 'other', current_date);

select lives_ok(
  $$select public.capture_inbox_item(
    capture_raw_text => ' passenger rear wheel bearing making noise ',
    context_vehicle_id => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  )$$,
  'the owner captures raw text with Vehicle context'
);
select results_eq(
  $$select raw_text, status, vehicle_id
    from public.inbox_items
    where raw_text = 'passenger rear wheel bearing making noise'$$,
  $$values (
    'passenger rear wheel bearing making noise'::text,
    'active'::text,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  )$$,
  'capture preserves trimmed raw text and context'
);
select lives_ok(
  $$select public.capture_inbox_item(
    context_event_id => 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    capture_saved_url => 'https://example.com/reference',
    capture_attachment_ids => array['ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid]
  )$$,
  'URL and attachment references can be captured with owned Event context'
);
select results_eq(
  $$select saved_url, event_id, work_plan_id, cardinality(attachment_ids)
    from public.inbox_items
    where saved_url is not null$$,
  $$values (
    'https://example.com/reference'::text,
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid,
    null::uuid,
    1
  )$$,
  'optional capture metadata is stored'
);
select throws_ok(
  $$select public.capture_inbox_item(
    capture_raw_text => 'unknown plan context',
    context_work_plan_id => 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  )$$,
  'P0002',
  null,
  'an unknown Work Plan cannot be used as capture context'
);
select throws_ok(
  $$select public.capture_inbox_item()$$,
  '23514',
  null,
  'an empty capture is rejected'
);
select throws_ok(
  $$select public.capture_inbox_item(
    capture_raw_text => 'foreign context',
    context_vehicle_id => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  )$$,
  'P0002',
  null,
  'a user cannot capture against another user Vehicle'
);
select lives_ok(
  $$select public.process_inbox_item(
    (select id from public.inbox_items
      where raw_text = 'passenger rear wheel bearing making noise'),
    'issue'
  )$$,
  'the owner processes an active Inbox item'
);
select results_eq(
  $$select status, processed_destination_type, processed_at is not null
    from public.inbox_items
    where raw_text = 'passenger rear wheel bearing making noise'$$,
  $$values ('processed'::text, 'issue'::text, true)$$,
  'processing records destination and time'
);
select results_eq(
  $$select raw_text from public.inbox_items
    where status = 'processed'$$,
  array['passenger rear wheel bearing making noise'::text],
  'processing preserves the original raw capture'
);
select is(
  (select count(*) from public.get_inbox_items()),
  2::bigint,
  'the active Inbox excludes processed items'
);
select is(
  (select count(*) from public.get_inbox_items(true)),
  3::bigint,
  'completed items remain retrievable'
);
select lives_ok(
  $$select public.dismiss_inbox_item('cccccccc-cccc-4ccc-8ccc-cccccccccccc')$$,
  'the owner dismisses an active Inbox item'
);
select results_eq(
  $$select status, raw_text from public.inbox_items
    where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'$$,
  $$values ('dismissed'::text, 'Original seeded note'::text)$$,
  'dismissal also preserves the original raw capture'
);

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select is(
  (select count(*) from public.inbox_items),
  0::bigint,
  'another user cannot read Inbox rows'
);
select is(
  (select count(*) from public.get_inbox_items(true)),
  0::bigint,
  'another user cannot list owner Inbox rows through the operation'
);
select throws_ok(
  $$select public.process_inbox_item(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'note'
  )$$,
  'P0002',
  null,
  'another user cannot process the Inbox item'
);
select throws_ok(
  $$select public.dismiss_inbox_item(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  )$$,
  'P0002',
  null,
  'another user cannot dismiss the Inbox item'
);

set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select throws_ok(
  $$insert into public.inbox_items (garage_id, raw_text)
    select id, 'raw insert' from public.garages limit 1$$,
  '42501',
  null,
  'raw Inbox insert is not exposed to the client'
);
select throws_ok(
  $$update public.inbox_items set raw_text = 'changed'$$,
  '42501',
  null,
  'raw Inbox update is not exposed to the client'
);
select throws_ok(
  $$delete from public.inbox_items$$,
  '42501',
  null,
  'raw Inbox deletion is not exposed to the client'
);
select throws_ok(
  $$select public.process_inbox_item(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'note'
  )$$,
  '23514',
  null,
  'a dismissed Inbox item cannot be processed again'
);
select throws_ok(
  $$select public.capture_inbox_item(capture_saved_url => 'javascript:alert(1)')$$,
  '23514',
  null,
  'non-HTTP URLs are rejected at the database boundary'
);
select results_eq(
  $$select raw_text from public.get_inbox_items(true)
    where status = 'processed'$$,
  array['passenger rear wheel bearing making noise'::text],
  'the preserved raw capture remains available through the service operation'
);

select * from finish(true);
rollback;
