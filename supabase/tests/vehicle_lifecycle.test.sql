begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;

select plan(11);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'lifecycle-a@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'lifecycle-b@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, nickname,
  configuration_state, current_mileage, mileage_unit
)
select
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  garages.id,
  1992,
  'Nissan',
  '240SX',
  'Lifecycle S13',
  'stock',
  150000,
  'mi'
from public.garages
where owner_id = '11111111-1111-1111-1111-111111111111';

insert into public.vehicle_mileage_history (vehicle_id, mileage, mileage_unit)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 150000, 'mi');

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select lives_ok(
  $$select public.archive_vehicle(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  )$$,
  'the owner archives through the controlled operation'
);
select ok(
  (select archived_at is not null from public.vehicles where nickname = 'Lifecycle S13'),
  'archive marks rather than deletes the vehicle'
);
select is(
  (select count(*) from public.vehicle_mileage_history),
  1::bigint,
  'archive preserves vehicle history'
);
select is(
  (select count(*) from public.vehicles where nickname = 'Lifecycle S13'),
  1::bigint,
  'the archived vehicle remains retrievable by its owner'
);
select throws_ok(
  $$delete from public.vehicles where nickname = 'Lifecycle S13'$$,
  '42501',
  null,
  'raw vehicle deletion is not exposed to the client'
);
select throws_ok(
  $$select public.delete_vehicle(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'NO'
  )$$,
  '23514',
  null,
  'permanent deletion rejects a missing confirmation token'
);

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select throws_ok(
  $$select public.archive_vehicle(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  )$$,
  'P0002',
  null,
  'another user cannot archive the vehicle'
);
select throws_ok(
  $$select public.delete_vehicle(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'DELETE'
  )$$,
  'P0002',
  null,
  'another user cannot permanently delete the vehicle'
);

set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select lives_ok(
  $$select public.delete_vehicle(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'DELETE'
  )$$,
  'the owner permanently deletes through the controlled operation'
);

set local role postgres;
select is(
  (select count(*) from public.vehicles where nickname = 'Lifecycle S13'),
  0::bigint,
  'permanent deletion removes the vehicle'
);
select is(
  (select count(*) from public.vehicle_mileage_history
    where vehicle_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  0::bigint,
  'permanent deletion cascades to vehicle history'
);

select * from finish(true);
rollback;
