begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;

select extensions.plan(33);

insert into auth.users (id, email) values
  ('a5111111-1111-4111-8111-111111111111', 'history-a@example.com'),
  ('b5222222-2222-4222-8222-222222222222', 'history-b@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select 'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'modified', 80000, 'mi'
from public.garages
where owner_id = 'a5111111-1111-4111-8111-111111111111';

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select 'b5bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id,
  2014, 'Subaru', 'BRZ', 'stock', 70000, 'mi'
from public.garages
where owner_id = 'b5222222-2222-4222-8222-222222222222';

insert into public.tasks (id, vehicle_id, title) values (
  'a5d11111-1111-4111-8111-111111111111',
  'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Replace wheel studs'
);

insert into public.parts (id, owner_id, manufacturer, name, part_number)
values (
  'a5e11111-1111-4111-8111-111111111111',
  'a5111111-1111-4111-8111-111111111111',
  'ARP', 'Extended wheel studs', '100-7716'
);

insert into public.vehicle_parts (
  id, vehicle_id, part_id, status, received_date
) values (
  'a5f11111-1111-4111-8111-111111111111',
  'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'a5e11111-1111-4111-8111-111111111111',
  'owned', '2026-10-12'
);

insert into public.work_plans (id, vehicle_id, title) values (
  'a5c11111-1111-4111-8111-111111111111',
  'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Wheel session'
);

insert into public.work_records (
  id, vehicle_id, work_plan_id, title, completed_at, mileage,
  notes, actual_duration_minutes
) values
  (
    'a5b11111-1111-4111-8111-111111111111',
    'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'a5c11111-1111-4111-8111-111111111111',
    'Wheel session', '2026-10-13 12:00:00+00', 80000,
    'Completed safely.', 90
  ),
  (
    'b5b22222-2222-4222-8222-222222222222',
    'b5bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    null, 'Other owner record', '2026-10-13 13:00:00+00', 70000,
    null, null
  );

insert into public.work_record_tasks (
  work_record_id, task_id, task_title
) values (
  'a5b11111-1111-4111-8111-111111111111',
  'a5d11111-1111-4111-8111-111111111111',
  'Replace wheel studs'
);

insert into public.work_record_parts (
  work_record_id, vehicle_part_id, part_name, action, occurred_on, mileage
) values (
  'a5b11111-1111-4111-8111-111111111111',
  'a5f11111-1111-4111-8111-111111111111',
  'Extended wheel studs', 'installed', '2026-10-13', 80000
);

select extensions.policies_are(
  'public', 'work_records', array['Owners can read work records'],
  'Work Records are owner-readable only'
);
select extensions.policies_are(
  'public', 'work_record_tasks', array['Owners can read work record tasks'],
  'Work Record Task snapshots are owner-readable only'
);
select extensions.policies_are(
  'public', 'work_record_parts', array['Owners can read work record parts'],
  'Work Record Part snapshots are owner-readable only'
);
select extensions.policies_are(
  'public', 'notes', array['Owners can read notes'],
  'generic Notes are owner-readable only'
);
select extensions.policies_are(
  'public', 'vehicle_part_lifecycle_events',
  array['Owners can read Part lifecycle events'],
  'Part lifecycle history is owner-readable only'
);

set local role anon;
select extensions.throws_ok(
  $$select * from public.work_records$$,
  '42501', null, 'anonymous clients cannot read Work Records'
);
select extensions.throws_ok(
  $$select public.get_work_records()$$,
  '42501', null, 'anonymous clients cannot call history operations'
);

set local role authenticated;
set local request.jwt.claim.sub = 'a5111111-1111-4111-8111-111111111111';

select extensions.is(
  (select count(*) from public.get_work_records(
    'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  )),
  1::bigint,
  'the owner lists Work Records for their Vehicle'
);
select extensions.results_eq(
  $$select
      public.get_work_record_detail(
        'a5b11111-1111-4111-8111-111111111111'
      ) #>> '{tasks,0,task_title}',
      public.get_work_record_detail(
        'a5b11111-1111-4111-8111-111111111111'
      ) #>> '{parts,0,part_name}'$$,
  $$values ('Replace wheel studs'::text, 'Extended wheel studs'::text)$$,
  'Work Record detail returns immutable Task and Part snapshots'
);
select extensions.lives_ok(
  $$select public.create_entity_note(
    'work_record',
    'a5b11111-1111-4111-8111-111111111111',
    'Recheck after 50 miles.'
  )$$,
  'the owner adds a generic text Note to a Work Record'
);
select extensions.results_eq(
  $$select body from public.get_entity_notes(
    'work_record', 'a5b11111-1111-4111-8111-111111111111'
  )$$,
  $$values ('Recheck after 50 miles.'::text)$$,
  'the owner reads the Work Record Note'
);
select extensions.lives_ok(
  $$select public.capture_inbox_item(
    context_vehicle_id => 'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    capture_attachment_ids => array[
      'a5a11111-1111-4111-8111-111111111111'::uuid
    ]
  )$$,
  'Work Mode media can begin as an Inbox capture'
);
select set_config(
  'test.history_inbox_id',
  (
    select id::text from public.inbox_items
    where 'a5a11111-1111-4111-8111-111111111111' = any(attachment_ids)
  ),
  true
);
select extensions.lives_ok(
  $$select public.register_inbox_attachment(
    'a5a11111-1111-4111-8111-111111111111',
    current_setting('test.history_inbox_id')::uuid,
    'audio',
    'a5111111-1111-4111-8111-111111111111/a5a11111-1111-4111-8111-111111111111/note.m4a',
    'audio/mp4',
    512
  )$$,
  'audio attachment metadata is registered through the existing capture flow'
);
select extensions.lives_ok(
  $$select public.link_attachment_to_entity(
    'a5a11111-1111-4111-8111-111111111111',
    'work_record',
    'a5b11111-1111-4111-8111-111111111111'
  )$$,
  'owned media can be linked to its Work Record'
);
select extensions.results_eq(
  $$select entity_type, entity_id, vehicle_id from public.attachments
    where id = 'a5a11111-1111-4111-8111-111111111111'$$,
  $$values (
    'work_record'::text,
    'a5b11111-1111-4111-8111-111111111111'::uuid,
    'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  )$$,
  'the attachment retains canonical Work Record and Vehicle context'
);
select extensions.lives_ok(
  $$select public.create_entity_note(
    'work_record',
    'a5b11111-1111-4111-8111-111111111111',
    null,
    'a5a11111-1111-4111-8111-111111111111'
  )$$,
  'an audio attachment can be linked through a generic Note'
);
select extensions.is(
  (select count(*) from public.get_entity_notes(
    'work_record', 'a5b11111-1111-4111-8111-111111111111'
  )),
  2::bigint,
  'text and audio Notes remain linked to the Work Record'
);
select extensions.throws_ok(
  $$insert into public.work_records (
    vehicle_id, title, completed_at
  ) values (
    'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Direct record', now()
  )$$,
  '42501', null, 'clients cannot write Work Records directly'
);
select extensions.throws_ok(
  $$insert into public.notes (
    owner_id, entity_type, entity_id, body
  ) values (
    'a5111111-1111-4111-8111-111111111111',
    'work_record', 'a5b11111-1111-4111-8111-111111111111', 'Direct note'
  )$$,
  '42501', null, 'clients cannot write generic Notes directly'
);
select extensions.throws_ok(
  $$insert into public.vehicle_part_lifecycle_events (
    vehicle_part_id, status, occurred_on
  ) values (
    'a5f11111-1111-4111-8111-111111111111', 'installed', current_date
  )$$,
  '42501', null, 'clients cannot forge Part lifecycle history'
);
select extensions.results_eq(
  $$select previous_status, status from public.vehicle_part_lifecycle_events
    where vehicle_part_id = 'a5f11111-1111-4111-8111-111111111111'
    order by occurred_at, id$$,
  $$values (null::text, 'owned'::text)$$,
  'initial Part lifecycle state is preserved'
);
select extensions.lives_ok(
  $$select public.set_vehicle_part_lifecycle_status(
    'a5f11111-1111-4111-8111-111111111111', 'installed'
  )$$,
  'the existing controlled operation records Part installation'
);
select extensions.lives_ok(
  $$select public.set_vehicle_part_lifecycle_status(
    'a5f11111-1111-4111-8111-111111111111', 'removed'
  )$$,
  'the existing controlled operation records Part removal'
);
select extensions.results_eq(
  $$select previous_status, status from public.vehicle_part_lifecycle_events
    where vehicle_part_id = 'a5f11111-1111-4111-8111-111111111111'
    order by occurred_at, id$$,
  $$values
    (null::text, 'owned'::text),
    ('owned'::text, 'installed'::text),
    ('installed'::text, 'removed'::text)$$,
  'Owned, Installed and Removed states remain append-only'
);
select extensions.lives_ok(
  $$select public.save_vehicle_configuration(
    requested_vehicle_id => 'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    new_configuration_state => 'modified',
    current_components => '[]'::jsonb,
    saved_modifications => '[]'::jsonb,
    selected_usage_modes => array['street']
  )$$,
  'current Vehicle configuration can still be edited'
);
select extensions.results_eq(
  $$select task_title, part_name
    from public.work_record_tasks
    join public.work_record_parts using (work_record_id)
    where work_record_id = 'a5b11111-1111-4111-8111-111111111111'$$,
  $$values ('Replace wheel studs'::text, 'Extended wheel studs'::text)$$,
  'configuration edits do not overwrite Work Record snapshots'
);
select extensions.is(
  (select count(*) from public.vehicle_part_lifecycle_events
    where vehicle_part_id = 'a5f11111-1111-4111-8111-111111111111'),
  3::bigint,
  'configuration edits do not overwrite Part lifecycle history'
);

set local request.jwt.claim.sub = 'b5222222-2222-4222-8222-222222222222';
select extensions.results_eq(
  $$select
      (select count(*) from public.work_records)::bigint,
      (select count(*) from public.work_record_tasks)::bigint,
      (select count(*) from public.work_record_parts)::bigint,
      (select count(*) from public.notes)::bigint,
      (select count(*) from public.vehicle_part_lifecycle_events)::bigint$$,
  $$values (1::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint)$$,
  'RLS hides the first owner history from another owner'
);
select extensions.throws_ok(
  $$select public.get_work_record_detail(
    'a5b11111-1111-4111-8111-111111111111'
  )$$,
  'P0002', null, 'another owner cannot load a Work Record'
);
select extensions.throws_ok(
  $$select public.link_attachment_to_entity(
    'a5a11111-1111-4111-8111-111111111111',
    'work_record',
    'b5b22222-2222-4222-8222-222222222222'
  )$$,
  'P0002', null, 'another owner cannot relink the attachment'
);
select extensions.throws_ok(
  $$select public.create_entity_note(
    'work_record',
    'a5b11111-1111-4111-8111-111111111111',
    'Foreign note'
  )$$,
  'P0002', null, 'another owner cannot add a Note to the Work Record'
);

set local request.jwt.claim.sub = 'a5111111-1111-4111-8111-111111111111';
select extensions.lives_ok(
  $$select public.delete_vehicle(
    'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'DELETE'
  )$$,
  'permanent Vehicle deletion still removes its history graph'
);
set local role postgres;
select extensions.results_eq(
  $$select
      (select count(*) from public.work_records
        where vehicle_id = 'a5aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::bigint,
      (select count(*) from public.vehicle_part_lifecycle_events
        where vehicle_part_id = 'a5f11111-1111-4111-8111-111111111111')::bigint$$,
  $$values (0::bigint, 0::bigint)$$,
  'permanent Vehicle deletion cascades Work Records and Part lifecycle history'
);

select * from extensions.finish(true);
rollback;
