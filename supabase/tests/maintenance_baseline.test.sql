begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;

select plan(9);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'baseline-a@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'baseline-b@example.com');

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select lives_ok(
  $$select public.create_vehicle(
    vehicle_year => 1992::smallint,
    vehicle_make => 'Nissan',
    vehicle_model => '240SX',
    vehicle_configuration_state => 'swapped',
    vehicle_mileage => 150000,
    vehicle_mileage_unit => 'mi',
    vehicle_usage_modes => array['street'],
    vehicle_primary_usage_mode => 'street',
    vehicle_nickname => 'Baseline S13'
  )$$,
  'User A creates a vehicle for the baseline'
);

select lives_ok(
  $$select public.save_vehicle_maintenance_baseline(
    requested_vehicle_id => (select id from public.vehicles where nickname = 'Baseline S13'),
    baseline_item_key => 'engine_oil',
    baseline_label => 'Engine oil',
    baseline_status => 'unknown'
  )$$,
  'User A stores unknown service history'
);
select results_eq(
  $$select status from public.get_vehicle_maintenance_baseline(
    (select id from public.vehicles where nickname = 'Baseline S13')
  )$$,
  array['unknown'::text],
  'unknown remains a distinct baseline status'
);
select ok(
  not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'maintenance_baseline_entries'
      and column_name in ('due_at', 'due_status', 'overdue')
  ),
  'the placeholder cannot silently convert unknown into due or overdue'
);
select lives_ok(
  $$select public.save_vehicle_maintenance_baseline(
    requested_vehicle_id => (select id from public.vehicles where nickname = 'Baseline S13'),
    baseline_item_key => 'engine_oil',
    baseline_label => 'Engine oil',
    baseline_status => 'known',
    baseline_notes => 'Changed recently'
  )$$,
  'User A can progressively update baseline knowledge'
);
select results_eq(
  $$select status, notes from public.maintenance_baseline_entries$$,
  $$values ('known'::text, 'Changed recently'::text)$$,
  'the same baseline item is updated without duplication'
);

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select is(
  (select count(*) from public.maintenance_baseline_entries),
  0::bigint,
  'User B cannot read User A baseline rows'
);
select throws_ok(
  $$select public.get_vehicle_maintenance_baseline(
    (select id from public.vehicles where nickname = 'Baseline S13')
  )$$,
  'P0002',
  null,
  'User B cannot load User A baseline'
);
select throws_ok(
  $$select public.save_vehicle_maintenance_baseline(
    requested_vehicle_id => (select id from public.vehicles where nickname = 'Baseline S13'),
    baseline_item_key => 'brake_fluid',
    baseline_label => 'Brake fluid',
    baseline_status => 'needs_attention'
  )$$,
  'P0002',
  null,
  'User B cannot change User A baseline'
);

select * from finish(true);
rollback;
