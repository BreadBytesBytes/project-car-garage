create table public.maintenance_inspection_observations (
  id uuid primary key,
  instance_id uuid not null references public.maintenance_instances (id) on delete cascade,
  rule_title text not null,
  rule_snapshot jsonb not null,
  observed_at timestamptz not null,
  observed_on date not null,
  mileage integer not null check (mileage >= 0),
  mileage_unit text not null check (mileage_unit in ('mi', 'km')),
  outcome text not null check (outcome in ('good', 'monitor', 'needs_attention')),
  notes text check (length(notes) <= 10000)
);
create index maintenance_inspection_instance_idx on public.maintenance_inspection_observations (instance_id, observed_at desc, id);
alter table public.maintenance_inspection_observations enable row level security;
revoke all on table public.maintenance_inspection_observations from anon, authenticated;
grant select on table public.maintenance_inspection_observations to authenticated;
create policy maintenance_inspection_owner_read on public.maintenance_inspection_observations
for select to authenticated using (exists (
  select 1 from public.maintenance_instances i where i.id = maintenance_inspection_observations.instance_id
));

create function private.maintenance_inspection_observation(requested_observation_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'instanceId', o.instance_id, 'ruleId', r.id, 'vehicleId', r.vehicle_id,
    'ruleTitle', o.rule_title, 'ruleSnapshot', o.rule_snapshot, 'observedAt', o.observed_at,
    'observedOn', o.observed_on, 'mileage', o.mileage, 'mileageUnit', o.mileage_unit,
    'outcome', o.outcome, 'notes', o.notes
  ) from public.maintenance_inspection_observations o
  join public.maintenance_instances i on i.id = o.instance_id
  join public.maintenance_rules r on r.id = i.rule_id where o.id = requested_observation_id;
$$;

create or replace function private.maintenance_item(requested_instance_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('rule', to_jsonb(r), 'instance', to_jsonb(i),
    'latest_inspection', (select private.maintenance_inspection_observation(o.id)
      from public.maintenance_inspection_observations o
      join public.maintenance_instances source_instance on source_instance.id = o.instance_id
      where source_instance.rule_id = r.id order by o.observed_at desc, o.id desc limit 1))
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
  where i.id = requested_instance_id;
$$;

create function public.get_maintenance_inspection_observation(requested_observation_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.maintenance_inspection_observations o
  join public.maintenance_instances i on i.id = o.instance_id join public.maintenance_rules r on r.id = i.rule_id
  join public.vehicles v on v.id = r.vehicle_id join public.garages g on g.id = v.garage_id
  where o.id = requested_observation_id and g.owner_id = (select auth.uid());
  if not found then raise no_data_found using message = 'Inspection observation not found.'; end if;
  return private.maintenance_inspection_observation(requested_observation_id);
end;
$$;

create function public.record_maintenance_inspection_observation(
  requested_instance_id uuid, requested_observation_id uuid, inspection_outcome text, inspection_notes text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pending_instance public.maintenance_instances;
  linked_rule public.maintenance_rules;
  existing_observation public.maintenance_inspection_observations;
  owned_vehicle public.vehicles;
  owner_time_zone text;
  observation_time timestamptz;
begin
  if requested_observation_id is null or inspection_outcome is null
    or inspection_outcome not in ('good', 'monitor', 'needs_attention') or length(inspection_notes) > 10000 then
    raise check_violation using message = 'Check the inspection outcome and notes.';
  end if;
  -- Verify ownership before accepting an idempotent retry, including after the instance was replaced.
  select r.* into linked_rule from public.maintenance_rules r
  join public.maintenance_instances i on i.rule_id = r.id
  join public.vehicles v on v.id = r.vehicle_id join public.garages g on g.id = v.garage_id
  where i.id = requested_instance_id and g.owner_id = (select auth.uid());
  if not found then raise no_data_found using message = 'Maintenance instance not found.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(linked_rule.vehicle_id::text, 0));
  select * into existing_observation from public.maintenance_inspection_observations where id = requested_observation_id;
  if found then
    if existing_observation.instance_id <> requested_instance_id or existing_observation.outcome <> inspection_outcome
      or existing_observation.notes is distinct from nullif(trim(inspection_notes), '') then
      raise exception using errcode = 'P0001', message = 'This inspection save was already used. Reload before editing.';
    end if;
    return private.maintenance_inspection_observation(requested_observation_id);
  end if;
  pending_instance := private.assert_pending_maintenance_instance(requested_instance_id);
  if linked_rule.kind <> 'inspection' then raise check_violation using message = 'Choose an inspection routine.'; end if;
  owned_vehicle := private.assert_vehicle_owner(linked_rule.vehicle_id);
  select time_zone into owner_time_zone from public.profiles where id = (select auth.uid());
  if not exists (select 1 from pg_timezone_names where name = owner_time_zone) then
    raise check_violation using message = 'Check your account timezone.';
  end if;
  observation_time := clock_timestamp();
  insert into public.maintenance_inspection_observations (
    id, instance_id, rule_title, rule_snapshot, observed_at, observed_on, mileage, mileage_unit, outcome, notes
  ) values (
    requested_observation_id, requested_instance_id, linked_rule.title, pending_instance.rule_snapshot,
    observation_time, (observation_time at time zone owner_time_zone)::date,
    owned_vehicle.current_mileage, owned_vehicle.mileage_unit, inspection_outcome, nullif(trim(inspection_notes), '')
  );
  return private.maintenance_inspection_observation(requested_observation_id);
end;
$$;

revoke all on function private.maintenance_inspection_observation(uuid) from public, anon, authenticated;
revoke all on function private.maintenance_item(uuid) from public, anon, authenticated;
revoke all on function public.get_maintenance_inspection_observation(uuid) from public, anon, authenticated;
revoke all on function public.record_maintenance_inspection_observation(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.get_maintenance_inspection_observation(uuid) to authenticated;
grant execute on function public.record_maintenance_inspection_observation(uuid, uuid, text, text) to authenticated;
