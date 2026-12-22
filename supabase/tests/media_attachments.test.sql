begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;

select extensions.plan(16);

insert into auth.users (id, email)
values
  ('33333333-3333-4333-8333-333333333333', 'media-a@example.com'),
  ('44444444-4444-4444-8444-444444444444', 'media-b@example.com');

select extensions.ok(
  exists (
    select 1 from storage.buckets
    where id = 'garage-media' and public = false and file_size_limit = 20971520
  ),
  'garage media uses a private 20 MB bucket'
);

select extensions.policies_are(
  'public',
  'attachments',
  array['Owners can read attachments'],
  'attachment metadata has only the owner-read policy'
);

select extensions.policies_are(
  'storage',
  'objects',
  array[
    'Owners can delete garage media',
    'Owners can read garage media',
    'Owners can replace garage media',
    'Owners can upload garage media'
  ],
  'garage media storage has owner-scoped policies'
);

set local role anon;
select extensions.throws_ok(
  $$select * from public.attachments$$,
  '42501',
  null,
  'anonymous clients cannot read attachment metadata'
);
select extensions.throws_ok(
  $$select public.register_inbox_attachment(
    '55555555-5555-4555-8555-555555555555',
    '66666666-6666-4666-8666-666666666666',
    'photo',
    'invalid/path.jpg',
    'image/jpeg'
  )$$,
  '42501',
  null,
  'anonymous clients cannot register attachments'
);

set local role authenticated;
set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';

select extensions.lives_ok(
  $$select public.capture_inbox_item(
    capture_attachment_ids => array['55555555-5555-4555-8555-555555555555'::uuid]
  )$$,
  'an owner can capture an attachment-only Inbox item'
);

select extensions.lives_ok(
  $$select public.register_inbox_attachment(
    '55555555-5555-4555-8555-555555555555',
    (select id from public.inbox_items
      where '55555555-5555-4555-8555-555555555555' = any(attachment_ids)),
    'photo',
    '33333333-3333-4333-8333-333333333333/55555555-5555-4555-8555-555555555555/photo.jpg',
    'image/jpeg',
    1024
  )$$,
  'an owner registers uploaded attachment metadata'
);

select extensions.results_eq(
  $$select attachment_type, mime_type, size_bytes, vehicle_id
    from public.attachments
    where id = '55555555-5555-4555-8555-555555555555'$$,
  $$values ('photo'::text, 'image/jpeg'::text, 1024::bigint, null::uuid)$$,
  'registered metadata preserves type, MIME type, size and context'
);

select extensions.lives_ok(
  $$select public.register_inbox_attachment(
    '55555555-5555-4555-8555-555555555555',
    (select id from public.inbox_items
      where '55555555-5555-4555-8555-555555555555' = any(attachment_ids)),
    'photo',
    '33333333-3333-4333-8333-333333333333/55555555-5555-4555-8555-555555555555/photo.jpg',
    'image/jpeg',
    1024
  )$$,
  'attachment registration is retry-safe'
);

select extensions.throws_ok(
  $$select public.register_inbox_attachment(
    '77777777-7777-4777-8777-777777777777',
    (select id from public.inbox_items limit 1),
    'audio',
    '33333333-3333-4333-8333-333333333333/77777777-7777-4777-8777-777777777777/note.m4a',
    'audio/mp4',
    512
  )$$,
  '23514',
  null,
  'unreferenced attachment IDs cannot be registered'
);

select extensions.throws_ok(
  $$select public.register_inbox_attachment(
    '55555555-5555-4555-8555-555555555555',
    (select id from public.inbox_items limit 1),
    'photo',
    '44444444-4444-4444-8444-444444444444/55555555-5555-4555-8555-555555555555/photo.jpg',
    'image/jpeg',
    1024
  )$$,
  '42501',
  null,
  'an owner cannot register metadata outside their storage folder'
);

select extensions.throws_ok(
  $$select public.register_inbox_attachment(
    '55555555-5555-4555-8555-555555555555',
    (select id from public.inbox_items limit 1),
    'photo',
    '33333333-3333-4333-8333-333333333333/55555555-5555-4555-8555-555555555555/photo.jpg',
    'audio/mp4',
    1024
  )$$,
  '23514',
  null,
  'MIME type must match the attachment type'
);

select extensions.throws_ok(
  $$insert into public.attachments (
    id, owner_id, inbox_item_id, attachment_type, storage_path, mime_type
  ) select
    '88888888-8888-4888-8888-888888888888',
    '33333333-3333-4333-8333-333333333333',
    id,
    'photo',
    'direct/photo.jpg',
    'image/jpeg'
  from public.inbox_items limit 1$$,
  '42501',
  null,
  'raw attachment inserts are not exposed to the client'
);

set local request.jwt.claim.sub = '44444444-4444-4444-8444-444444444444';
select extensions.is(
  (select count(*) from public.attachments),
  0::bigint,
  'another user cannot read attachment metadata'
);
select extensions.throws_ok(
  $$select public.register_inbox_attachment(
    '55555555-5555-4555-8555-555555555555',
    (select id from public.inbox_items limit 1),
    'photo',
    '44444444-4444-4444-8444-444444444444/55555555-5555-4555-8555-555555555555/photo.jpg',
    'image/jpeg',
    1024
  )$$,
  'P0002',
  null,
  'another user cannot register against the owner Inbox item'
);

set local request.jwt.claim.sub = '33333333-3333-4333-8333-333333333333';
select extensions.throws_ok(
  $$select public.capture_inbox_item(
    capture_attachment_ids => array['55555555-5555-4555-8555-555555555555'::uuid]
  )$$,
  '23505',
  null,
  'an already registered attachment cannot be silently reused by another Inbox item'
);

select * from extensions.finish(true);
rollback;
