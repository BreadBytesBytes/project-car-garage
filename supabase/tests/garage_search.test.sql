begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(33);

insert into auth.users(id, email) values
  ('c8111111-1111-4111-8111-111111111111', 'search-a@example.com'),
  ('c8222222-2222-4222-8222-222222222222', 'search-b@example.com');
insert into public.vehicles(id, garage_id, year, make, model, nickname, configuration_state, current_mileage, mileage_unit)
select 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id, 2013, 'Scion', 'FR-S', 'Needle Vehicle', 'stock', 80000, 'mi'
from public.garages where owner_id = 'c8111111-1111-4111-8111-111111111111';
insert into public.vehicles(id, garage_id, year, make, model, nickname, configuration_state, current_mileage, mileage_unit)
select 'c8bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id, 1990, 'Nissan', '240SX', 'Needle second Vehicle', 'swapped', 80000, 'mi'
from public.garages where owner_id = 'c8111111-1111-4111-8111-111111111111';
insert into public.vehicles(id, garage_id, year, make, model, nickname, configuration_state, current_mileage, mileage_unit)
select 'c8cccccc-cccc-4ccc-8ccc-cccccccccccc', id, 2013, 'Scion', 'FR-S', 'Secretneedle Vehicle', 'stock', 80000, 'mi'
from public.garages where owner_id = 'c8222222-2222-4222-8222-222222222222';
insert into public.issues(id, vehicle_id, title, description) values
  ('c8d11111-1111-4111-8111-111111111111', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Needle issue', 'Brake noises');
insert into public.issue_notes(issue_id, body) values
  ('c8d11111-1111-4111-8111-111111111111', 'Needle issue observation');
insert into public.issue_history(issue_id, event_type, status, details) values
  ('c8d11111-1111-4111-8111-111111111111', 'observed', 'needs_review', 'Needle lifecycle observation');
insert into public.tasks(id, vehicle_id, title) values
  ('c8d22222-2222-4222-8222-222222222222', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Needle task');
insert into public.work_plans(id, vehicle_id, title) values
  ('c8d33333-3333-4333-8333-333333333333', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Needle work plan');
insert into public.parts(id, owner_id, name, part_number) values
  ('c8d44444-4444-4444-8444-444444444444', 'c8111111-1111-4111-8111-111111111111', 'Needle pads', 'PCG-123-A');
insert into public.vehicle_parts(id, vehicle_id, part_id) values
  ('c8d55555-5555-4555-8555-555555555555', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c8d44444-4444-4444-8444-444444444444');
insert into public.retailer_offers(vehicle_part_id, retailer, product_url, currency_code) values
  ('c8d55555-5555-4555-8555-555555555555', 'Shop', 'https://example.test/offercode987', 'USD');
insert into public.work_records(id, vehicle_id, title, completed_at) values
  ('c8d66666-6666-4666-8666-666666666666', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Needle work record', '2026-10-13T12:00:00Z');
insert into public.work_record_tasks(work_record_id, task_id, task_title) values
  ('c8d66666-6666-4666-8666-666666666666', 'c8d22222-2222-4222-8222-222222222222', 'Retired caliper check');
insert into public.work_record_parts(work_record_id, vehicle_part_id, part_name, action, occurred_on) values
  ('c8d66666-6666-4666-8666-666666666666', 'c8d55555-5555-4555-8555-555555555555', 'Historical pad kit', 'installed', '2026-10-13');
insert into public.notes(owner_id, vehicle_id, entity_type, entity_id, body, transcript, transcription_status) values
  ('c8111111-1111-4111-8111-111111111111', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'work_record', 'c8d66666-6666-4666-8666-666666666666', 'Needle note', 'Recordedvoice marker in available transcript', 'completed');
insert into public.inbox_items(id, garage_id, vehicle_id, raw_text, saved_url, status, processed_destination_type, processed_at)
select 'c8eeeeee-eeee-4eee-8eee-eeeeeeeeeeee', id, 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Needle private reference', 'https://example.test/manual?sku=PCG%25', 'processed', 'research', now()
from public.garages where owner_id = 'c8111111-1111-4111-8111-111111111111';
insert into public.inbox_items(garage_id, raw_text)
select id, 'Garagenote marker' from public.garages where owner_id = 'c8111111-1111-4111-8111-111111111111';
insert into public.vehicle_components(vehicle_id, component_type, model, origin)
values ('c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'engine', 'Configurationneedle engine', 'original');

set local role anon;
select extensions.throws_ok($$select public.search_garage('needle')$$, '42501', null, 'anonymous search denied');
set local role authenticated;
set local request.jwt.claim.sub = 'c8111111-1111-4111-8111-111111111111';
select extensions.is(jsonb_array_length(public.search_garage(' ')), 0, 'blank search returns no records');
select extensions.throws_ok($$select public.search_garage(repeat('x', 201))$$, '23514', null, 'query length bounded server-side');
select extensions.throws_ok($$select public.search_garage('needle', 'c8cccccc-cccc-4ccc-8ccc-cccccccccccc')$$, 'P0002', null, 'another user vehicle scope denied');
select extensions.is(jsonb_array_length(public.search_garage('Secretneedle')), 0, 'cross-user identity hidden');
select extensions.is((public.search_garage('Needle Vehicle') -> 0 ->> 'title'), 'Needle Vehicle', 'exact title ranks first');
select extensions.is(public.search_garage('needle'), public.search_garage('needle'), 'order deterministic including ties');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'vehicle'), 'Vehicles searchable');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'issue'), 'Issues searchable');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'task'), 'Tasks searchable');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'work_plan'), 'Work Plans searchable');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'part'), 'Parts searchable');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'work_record'), 'Work Records searchable');
select extensions.ok(exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'type' = 'note'), 'Notes searchable');
select extensions.is(public.search_garage('pcg-123-a') #>> '{0,entityId}', 'c8d55555-5555-4555-8555-555555555555', 'part numbers case insensitive and open vehicle Part');
select extensions.is(public.search_garage('offercode987') #>> '{0,type}', 'part', 'retailer URLs searchable');
select extensions.is(public.search_garage('PCG%25') #>> '{0,savedUrl}', 'https://example.test/manual?sku=PCG%25', 'saved URLs and processed private references searchable');
select extensions.is((public.get_inbox_item((public.search_garage('PCG%25') #>> '{0,entityId}')::uuid)).status, 'processed', 'search-selected processed capture is readable directly');
select extensions.is(public.search_garage('Recordedvoice') #>> '{0,type}', 'note', 'available transcript searchable without AI');
select extensions.is(public.search_garage('Historical pad kit') #>> '{0,type}', 'work_record', 'historical Part snapshot searchable');
select extensions.is(public.search_garage('Retired caliper check') #>> '{0,type}', 'work_record', 'historical Task snapshot searchable');
select extensions.is(public.search_garage('Configurationneedle') #>> '{0,type}', 'configuration', 'configuration history searchable');
select extensions.ok(not exists(select 1 from jsonb_array_elements(public.search_garage('needle', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')) r where r ->> 'vehicleId' <> 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), 'vehicle search excludes other vehicles');
select extensions.is(jsonb_array_length(public.search_garage('Garagenote', 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')), 0, 'vehicle scope excludes garage-wide captures');
select extensions.is(jsonb_array_length(public.search_garage('Garagenote')), 1, 'broadened garage scope includes unassigned captures');
select extensions.is(jsonb_array_length(public.search_garage('%')), 1, 'percent is literal rather than a wildcard');
select extensions.is(jsonb_array_length(public.search_garage($query$'; select * from auth.users; --$query$)), 0, 'query text remains data');
set local role postgres;
insert into public.tasks(vehicle_id, title)
select 'c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Limitneedle task ' || n from generate_series(1, 60) n;
set local role authenticated;
select extensions.is(jsonb_array_length(public.search_garage('Limitneedle')), 50, 'result payload bounded to 50 matches');
set local request.jwt.claim.sub = 'c8222222-2222-4222-8222-222222222222';
select extensions.is(jsonb_array_length(public.search_garage('Recordedvoice')), 0, 'cross-user transcript hidden');
select extensions.is((public.get_inbox_item('c8d66666-6666-4666-8666-666666666666')).id::text, null, 'unknown capture returns no data');
select extensions.is((public.get_inbox_item('c8eeeeee-eeee-4eee-8eee-eeeeeeeeeeee')).raw_text, null, 'another user cannot fetch a capture');
select extensions.ok(not exists(select 1 from jsonb_array_elements(public.search_garage('needle')) r where r ->> 'vehicleId' in ('c8aaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'c8bbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')), 'all source types respect cross-user RLS');
set local request.jwt.claim.sub = '';
select extensions.throws_ok($$select public.search_garage('needle')$$, '42501', null, 'authenticated role without a user cannot search');
select * from extensions.finish();
rollback;
