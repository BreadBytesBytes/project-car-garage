create function private.valid_maintenance_schedule(schedule jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  trigger_key text;
  trigger_value jsonb;
  amount numeric;
begin
  if schedule is null or jsonb_typeof(schedule) <> 'object' then return false; end if;
  if exists (select 1 from jsonb_object_keys(schedule) as key
    where key not in ('mode', 'mileage', 'elapsedTime', 'eventCount')) then return false; end if;
  if schedule ->> 'mode' = 'manual' then
    return not (schedule ?| array['mileage', 'elapsedTime', 'eventCount']);
  end if;
  if (schedule ->> 'mode') is distinct from 'interval'
    or not (schedule ?| array['mileage', 'elapsedTime', 'eventCount']) then return false; end if;
  foreach trigger_key in array array['mileage', 'elapsedTime', 'eventCount'] loop
    if not (schedule ? trigger_key) then continue; end if;
    trigger_value := schedule -> trigger_key;
    if trigger_key = 'eventCount' then
      if jsonb_typeof(trigger_value) <> 'number' then return false; end if;
      amount := trigger_value::numeric;
    else
      if jsonb_typeof(trigger_value) <> 'object' then return false; end if;
      if (select count(*) from jsonb_object_keys(trigger_value)) <> 2
        or jsonb_typeof(trigger_value -> 'amount') is distinct from 'number'
        or jsonb_typeof(trigger_value -> 'unit') is distinct from 'string' then return false; end if;
      amount := (trigger_value ->> 'amount')::numeric;
      if trigger_key = 'mileage' and (trigger_value ->> 'unit') not in ('mi', 'km') then return false; end if;
      if trigger_key = 'elapsedTime' then
        if (trigger_value ->> 'unit') not in ('days', 'months') then return false; end if;
        if amount > (case when trigger_value ->> 'unit' = 'months' then 120000 else 3650000 end) then return false; end if;
      end if;
    end if;
    if amount < 1 or amount > 2147483647 or trunc(amount) <> amount then return false; end if;
  end loop;
  return true;
end;
$$;

alter table public.vehicle_components add constraint vehicle_components_vehicle_id_id_key unique (vehicle_id, id);

create table public.maintenance_rules (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  component_id uuid,
  title text not null check (length(trim(title)) between 1 and 200),
  kind text not null check (kind in ('service', 'inspection')),
  origin text not null check (origin in ('manufacturer', 'motorsport', 'modification_related', 'platform_knowledge', 'user_custom')),
  source_label text not null check (length(trim(source_label)) between 1 and 200),
  source_url text check (source_url is null or (length(source_url) <= 2048 and source_url ~ '^https?://[^[:space:]]+$')),
  source_version text not null check (length(trim(source_version)) between 1 and 100),
  source_schedule jsonb not null check (private.valid_maintenance_schedule(source_schedule)),
  schedule jsonb not null check (private.valid_maintenance_schedule(schedule)),
  version integer not null default 1 check (version > 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (vehicle_id, component_id) references public.vehicle_components (vehicle_id, id)
);

create table public.maintenance_instances (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.maintenance_rules (id) on delete cascade,
  rule_snapshot jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'canceled')),
  last_service_at timestamptz,
  last_service_mileage integer check (last_service_mileage >= 0),
  last_service_mileage_unit text check (last_service_mileage_unit in ('mi', 'km')),
  manual_due boolean not null default false,
  completed_at timestamptz,
  work_record_id uuid references public.work_records (id) on delete cascade,
  inspection_outcome text check (inspection_outcome in ('good', 'monitor', 'needs_attention')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((last_service_mileage is null) = (last_service_mileage_unit is null)),
  check ((status = 'completed') = (completed_at is not null)),
  check ((status = 'completed') = (work_record_id is not null)),
  check (inspection_outcome is null or status = 'completed')
);

create index maintenance_rules_vehicle_idx on public.maintenance_rules (vehicle_id);
create index maintenance_rules_component_idx on public.maintenance_rules (vehicle_id, component_id) where component_id is not null;
create unique index maintenance_instances_one_pending on public.maintenance_instances (rule_id) where status = 'pending';
create index maintenance_instances_rule_idx on public.maintenance_instances (rule_id, created_at);
create index maintenance_instances_work_record_idx on public.maintenance_instances (work_record_id) where work_record_id is not null;

create function private.snapshot_maintenance_rule()
returns trigger language plpgsql set search_path = '' as $$
declare rule public.maintenance_rules;
begin
  select * into strict rule from public.maintenance_rules where id = new.rule_id;
  new.rule_snapshot := jsonb_build_object(
    'version', rule.version, 'origin', rule.origin,
    'source', jsonb_build_object('label', rule.source_label, 'url', rule.source_url, 'version', rule.source_version),
    'sourceSchedule', rule.source_schedule, 'schedule', rule.schedule
  );
  return new;
end;
$$;

create trigger maintenance_instances_snapshot_rule before insert on public.maintenance_instances
for each row execute function private.snapshot_maintenance_rule();
create trigger maintenance_rules_set_updated_at before update on public.maintenance_rules
for each row execute function private.set_updated_at();
create trigger maintenance_instances_set_updated_at before update on public.maintenance_instances
for each row execute function private.set_updated_at();

alter table public.maintenance_rules enable row level security;
alter table public.maintenance_instances enable row level security;
revoke all on table public.maintenance_rules, public.maintenance_instances from anon, authenticated;
grant select on table public.maintenance_rules, public.maintenance_instances to authenticated;

create policy maintenance_rules_owner_read on public.maintenance_rules for select to authenticated
using (exists (select 1 from public.vehicles v join public.garages g on g.id = v.garage_id
  where v.id = maintenance_rules.vehicle_id and g.owner_id = (select auth.uid())));
create policy maintenance_instances_owner_read on public.maintenance_instances for select to authenticated
using (exists (select 1 from public.maintenance_rules r where r.id = maintenance_instances.rule_id));

create function private.maintenance_item(requested_instance_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('rule', to_jsonb(r), 'instance', to_jsonb(i))
  from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
  where i.id = requested_instance_id;
$$;

create function public.create_maintenance_rule(
  requested_vehicle_id uuid, rule_title text, rule_kind text, rule_origin text,
  rule_source_label text, rule_source_url text, rule_source_version text,
  rule_schedule jsonb, rule_component_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  created_rule_id uuid;
  created_instance_id uuid;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  -- Lock the selected component so a concurrent configuration replacement cannot change its applicability mid-create.
  if rule_component_id is not null then
    perform 1 from public.vehicle_components
    where id = rule_component_id and vehicle_id = requested_vehicle_id and is_current for share;
    if not found then raise check_violation using message = 'Choose a current component of this Vehicle.'; end if;
  end if;
  insert into public.maintenance_rules (
    vehicle_id, component_id, title, kind, origin,
    source_label, source_url, source_version, source_schedule, schedule
  ) values (
    requested_vehicle_id, rule_component_id, trim(rule_title), rule_kind, rule_origin,
    trim(rule_source_label), nullif(trim(rule_source_url), ''), trim(rule_source_version), rule_schedule, rule_schedule
  ) returning id into created_rule_id;
  insert into public.maintenance_instances (rule_id) values (created_rule_id) returning id into created_instance_id;
  return private.maintenance_item(created_instance_id);
end;
$$;

create function public.get_vehicle_maintenance_instances(requested_vehicle_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  return coalesce((select jsonb_agg(private.maintenance_item(i.id) order by i.created_at, i.id)
    from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
    where r.vehicle_id = requested_vehicle_id), '[]'::jsonb);
end;
$$;

revoke all on function private.valid_maintenance_schedule(jsonb) from public, anon, authenticated;
revoke all on function private.snapshot_maintenance_rule() from public, anon, authenticated;
revoke all on function private.maintenance_item(uuid) from public, anon, authenticated;
revoke all on function public.create_maintenance_rule(uuid, text, text, text, text, text, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.get_vehicle_maintenance_instances(uuid) from public, anon, authenticated;
grant execute on function public.create_maintenance_rule(uuid, text, text, text, text, text, text, jsonb, uuid) to authenticated;
grant execute on function public.get_vehicle_maintenance_instances(uuid) to authenticated;
