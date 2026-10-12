begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;

select plan(15);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'configuration-a@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'configuration-b@example.com');

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

select lives_ok(
  $$select public.create_vehicle(
    vehicle_year => 1992::smallint,
    vehicle_make => 'Nissan',
    vehicle_model => '240SX',
    vehicle_configuration_state => 'stock',
    vehicle_mileage => 150000,
    vehicle_mileage_unit => 'mi',
    vehicle_usage_modes => array['street'],
    vehicle_primary_usage_mode => 'street',
    vehicle_nickname => 'S13',
    vehicle_vin => 'JN1MS36P0NW123456'
  )$$,
  'User A creates the original vehicle identity'
);

select lives_ok(
  $$select public.update_vehicle_configuration(
    (select id from public.vehicles where nickname = 'S13'),
    '[
      {"componentType":"chassis","origin":"original","model":"S13"},
      {"componentType":"engine","origin":"original","model":"KA24DE","installedOn":"1992-01-01","installedMileage":0}
    ]'::jsonb
  )$$,
  'User A records the original independent configuration'
);

select lives_ok(
  $$select public.save_vehicle_configuration(
    requested_vehicle_id => (select id from public.vehicles where nickname = 'S13'),
    new_configuration_state => 'swapped',
    current_components => '[
      {"componentType":"chassis","origin":"original","model":"S13"},
      {"componentType":"engine","origin":"swapped","manufacturer":"BMW","model":"M50","installedOn":"2026-09-01","installedMileage":150100}
    ]'::jsonb,
    saved_modifications => '[{"category":"powertrain","name":"BMW M50 swap","status":"installed","installedOn":"2026-09-01","installedMileage":150100}]'::jsonb,
    selected_usage_modes => array['street', 'track'],
    selected_primary_usage_mode => 'track'
  )$$,
  'User A saves the swapped current configuration'
);

select results_eq(
  $$select make, model, vin, configuration_state from public.vehicles$$,
  $$values ('Nissan'::text, '240SX'::text, 'JN1MS36P0NW123456'::text, 'swapped'::text)$$,
  'current configuration does not overwrite original VIN identity'
);
select results_eq(
  $$select model from public.vehicle_components where component_type = 'chassis' and is_current$$,
  array['S13'::text],
  'S13 chassis remains independently current'
);
select results_eq(
  $$select model from public.vehicle_components where component_type = 'engine' and is_current$$,
  array['M50'::text],
  'M50 engine is independently current'
);
select results_eq(
  $$select model from public.vehicle_components where component_type = 'engine' and not is_current$$,
  array['KA24DE'::text],
  'the original engine remains in history'
);
select results_eq(
  $$select installed_on, installed_mileage from public.vehicle_components where model = 'M50'$$,
  $$values ('2026-09-01'::date, 150100)$$,
  'component installation history fields are stored'
);
select results_eq(
  $$select usage_mode from public.vehicle_usage_profiles where is_primary$$,
  array['track'::text],
  'the edited primary usage is stored'
);
select results_eq(
  $$select name, installed_on, installed_mileage from public.modifications$$,
  $$values ('BMW M50 swap'::text, '2026-09-01'::date, 150100)$$,
  'modification history fields are stored'
);

select lives_ok(
  $$select public.save_vehicle_configuration(
    requested_vehicle_id => (select id from public.vehicles where nickname = 'S13'),
    new_configuration_state => 'swapped',
    current_components => '[
      {"componentType":"chassis","origin":"original","model":"S13"},
      {"componentType":"engine","origin":"swapped","manufacturer":"BMW","model":"M50","installedOn":"2026-09-01","installedMileage":150100}
    ]'::jsonb,
    saved_modifications => '[]'::jsonb,
    selected_usage_modes => array['street', 'track'],
    selected_primary_usage_mode => 'track'
  )$$,
  'saving an unchanged configuration succeeds'
);
select is(
  (select count(*) from public.vehicle_components),
  3::bigint,
  'saving unchanged components does not duplicate history'
);
select is(
  (select public.get_vehicle_configuration(
    (select id from public.vehicles where nickname = 'S13')
  ) #>> '{components,1,model}'),
  'M50',
  'the configuration reload contains the swapped engine'
);

set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select throws_ok(
  $$select public.get_vehicle_configuration(
    (select id from public.vehicles where nickname = 'S13')
  )$$,
  'P0002',
  null,
  'User B cannot load User A configuration'
);
select throws_ok(
  $$select public.save_vehicle_configuration(
    requested_vehicle_id => (select id from public.vehicles where nickname = 'S13'),
    new_configuration_state => 'stock',
    current_components => '[]'::jsonb,
    saved_modifications => '[]'::jsonb,
    selected_usage_modes => array['street']
  )$$,
  'P0002',
  null,
  'User B cannot change User A configuration'
);

select * from finish(true);
rollback;
