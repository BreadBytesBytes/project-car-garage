begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(37);

insert into auth.users (id, email) values
  ('91111111-1111-4111-8111-111111111111', 'part-a@example.com'),
  ('92222222-2222-4222-8222-222222222222', 'part-b@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id,
  2013, 'Scion', 'FR-S', 'modified', 80000, 'mi'
from public.garages
where owner_id = '91111111-1111-4111-8111-111111111111';

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select '9bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id,
  2014, 'Subaru', 'BRZ', 'stock', 70000, 'mi'
from public.garages
where owner_id = '92222222-2222-4222-8222-222222222222';

insert into public.vehicle_components (
  id, vehicle_id, component_type, manufacturer, family, origin
) values
  (
    '9c111111-1111-4111-8111-111111111111',
    '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'engine', 'Toyota', '4U-GSE', 'original'
  ),
  (
    '9c222222-2222-4222-8222-222222222222',
    '9bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'engine', 'Subaru', 'FA20', 'original'
  );

insert into public.tasks (id, vehicle_id, title) values
  (
    '9d111111-1111-4111-8111-111111111111',
    '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Install extended wheel studs'
  ),
  (
    '9d222222-2222-4222-8222-222222222222',
    '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Inspect front brakes'
  ),
  (
    '9d333333-3333-4333-8333-333333333333',
    '9bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Other owner Task'
  );

select extensions.policies_are(
  'public', 'parts', array['Owners can read parts'],
  'Part identity is owner-readable only'
);
select extensions.policies_are(
  'public', 'vehicle_parts', array['Owners can read vehicle parts'],
  'Vehicle Part state is owner-readable only'
);

set local role anon;
select extensions.throws_ok(
  $$select * from public.parts$$,
  '42501', null, 'anonymous clients cannot read Part identity'
);
select extensions.throws_ok(
  $$select * from public.vehicle_parts$$,
  '42501', null, 'anonymous clients cannot read Vehicle Part state'
);

set local role authenticated;
set local request.jwt.claim.sub = '91111111-1111-4111-8111-111111111111';

select extensions.lives_ok($$select public.create_vehicle_part(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Extended wheel studs',
  part_manufacturer => 'ARP',
  part_number => '100-7716',
  part_category => 'Wheel hardware',
  lifecycle_status => 'wanted',
  part_quantity => 10,
  part_fitment_status => 'claimed'
)$$, 'the owner creates Part identity and Vehicle-specific state');

select set_config(
  'test.wheel_part_id',
  (
    select vehicle_parts.id::text
    from public.vehicle_parts
    join public.parts on parts.id = vehicle_parts.part_id
    where parts.part_number = '100-7716'
  ),
  true
);

select extensions.is(
  (select count(*) from public.task_part_requirements
    where part_id = current_setting('test.wheel_part_id')::uuid),
  0::bigint,
  'a Part can exist without a Task'
);
select extensions.results_eq(
  $$select parts.manufacturer, parts.name, vehicle_parts.status, vehicle_parts.quantity
    from public.parts
    join public.vehicle_parts on vehicle_parts.part_id = parts.id
    where parts.part_number = '100-7716'$$,
  $$values ('ARP'::text, 'Extended wheel studs'::text, 'wanted'::text, 10)$$,
  'identity and Vehicle-specific lifecycle state remain distinct'
);
select extensions.is(
  (select count(*) from public.get_vehicle_parts(
    '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, 'ARP'
  )),
  1::bigint,
  'manufacturer is searchable'
);
select extensions.is(
  (select count(*) from public.get_vehicle_parts(
    '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, '7716'
  )),
  1::bigint,
  'part number is searchable'
);

select extensions.lives_ok($$select public.create_vehicle_part(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Oil filter',
  part_fitment_scope => 'engine',
  part_fitment_entity_id => '9c111111-1111-4111-8111-111111111111',
  part_fitment_status => 'verified'
)$$, 'fitment can target a component on the Vehicle');
select extensions.throws_ok($$select public.create_vehicle_part(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Wrong engine filter',
  part_fitment_scope => 'engine',
  part_fitment_entity_id => '9c222222-2222-4222-8222-222222222222'
)$$, 'P0002', null, 'fitment cannot target another owner Vehicle component');
select extensions.throws_ok($$select public.create_vehicle_part(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Custom bracket',
  part_fitment_scope => 'custom'
)$$, '23514', null, 'custom fitment requires its user-defined context');
select extensions.lives_ok($$select public.create_vehicle_part(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Custom bracket',
  part_fitment_scope => 'custom',
  part_fitment_status => 'verified',
  part_fitment_context => 'Verified against the swapped oil cooler mount'
)$$, 'user-verified custom fitment context is retained');

select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'researching'
)$$, 'Wanted can move to Researching');
select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'ordered'
)$$, 'Researching can move to Ordered');
select extensions.lives_ok($$select public.mark_vehicle_part_received(
  current_setting('test.wheel_part_id')::uuid, '2026-10-12'
)$$, 'mark received moves an ordered Part to Owned');
select extensions.results_eq(
  $$select status, received_date from public.vehicle_parts
    where id = current_setting('test.wheel_part_id')::uuid$$,
  $$values ('owned'::text, '2026-10-12'::date)$$,
  'Owned state preserves the confirmed received date'
);
select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'installed'
)$$, 'Owned can move to Installed');
select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'removed'
)$$, 'Installed can move to Removed');
select extensions.lives_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'sold'
)$$, 'Removed can move to Sold');
select extensions.throws_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'delivered'
)$$, '23514', null, 'invented lifecycle vocabulary is rejected');

select extensions.lives_ok($$select public.associate_vehicle_part_task(
  current_setting('test.wheel_part_id')::uuid,
  '9d111111-1111-4111-8111-111111111111',
  'required'
)$$, 'a Vehicle Part can be required by a Task');
select extensions.is(
  (select requirement_type from public.task_part_requirements
    where task_id = '9d111111-1111-4111-8111-111111111111'
      and part_id = current_setting('test.wheel_part_id')::uuid),
  'required'::text,
  'the required relationship is stored'
);
select extensions.lives_ok($$select public.associate_vehicle_part_task(
  current_setting('test.wheel_part_id')::uuid,
  '9d222222-2222-4222-8222-222222222222',
  'optional'
)$$, 'one Vehicle Part can be associated to multiple Tasks');
select extensions.is(
  (select count(*) from public.task_part_requirements
    where part_id = current_setting('test.wheel_part_id')::uuid),
  2::bigint,
  'both Task relationships remain stored'
);
select extensions.lives_ok($$select public.associate_vehicle_part_task(
  current_setting('test.wheel_part_id')::uuid,
  '9d222222-2222-4222-8222-222222222222',
  'related'
)$$, 'a Task relationship can be advisory rather than required');
select extensions.is(
  (select requirement_type from public.task_part_requirements
    where task_id = '9d222222-2222-4222-8222-222222222222'
      and part_id = current_setting('test.wheel_part_id')::uuid),
  'related'::text,
  'the advisory relationship replaces the prior relation explicitly'
);

set local request.jwt.claim.sub = '92222222-2222-4222-8222-222222222222';
select extensions.is(
  (select count(*) from public.parts where name = 'Extended wheel studs'),
  0::bigint,
  'another owner cannot read Part identity'
);
select extensions.is(
  (select count(*) from public.vehicle_parts
    where id = current_setting('test.wheel_part_id')::uuid),
  0::bigint,
  'another owner cannot read Vehicle Part state'
);
select extensions.throws_ok($$select public.get_vehicle_part(
  current_setting('test.wheel_part_id')::uuid
)$$, 'P0002', null, 'another owner cannot load Vehicle Part detail');
select extensions.throws_ok($$select public.set_vehicle_part_lifecycle_status(
  current_setting('test.wheel_part_id')::uuid, 'owned'
)$$, 'P0002', null, 'another owner cannot change Part lifecycle');
select extensions.throws_ok($$select public.associate_vehicle_part_task(
  current_setting('test.wheel_part_id')::uuid,
  '9d333333-3333-4333-8333-333333333333',
  'required'
)$$, 'P0002', null, 'another owner cannot associate a foreign Vehicle Part');
select extensions.throws_ok($$select public.create_vehicle_part(
  '9aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Foreign Part'
)$$, 'P0002', null, 'another owner cannot create a Part for the Vehicle');
select extensions.throws_ok($$insert into public.parts (owner_id, name)
  values ('92222222-2222-4222-8222-222222222222', 'Direct Part')$$,
  '42501', null, 'client roles cannot bypass controlled Part creation');
select extensions.throws_ok($$insert into public.vehicle_parts (
  vehicle_id, part_id
) values (
  '9bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  '9eeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
)$$, '42501', null, 'client roles cannot write Vehicle Part state directly');
select extensions.lives_ok($$select public.create_vehicle_part(
  '9bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Other owner Part'
)$$, 'the other owner can manage their own Parts');

set local request.jwt.claim.sub = '91111111-1111-4111-8111-111111111111';
select extensions.is(
  (select count(*) from public.parts where name = 'Other owner Part'),
  0::bigint,
  'the first owner cannot read the second owner Part'
);

select * from extensions.finish(true);
rollback;
