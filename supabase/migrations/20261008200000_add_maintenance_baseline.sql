create table public.maintenance_baseline_entries (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  item_key text not null check (length(trim(item_key)) between 1 and 100),
  label text not null check (length(trim(label)) between 1 and 200),
  status text not null check (
    status in ('known', 'unknown', 'needs_attention', 'not_applicable')
  ),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vehicle_id, item_key)
);

create index maintenance_baseline_entries_vehicle_id_idx
on public.maintenance_baseline_entries (vehicle_id);

create trigger maintenance_baseline_entries_set_updated_at
before update on public.maintenance_baseline_entries
for each row execute function private.set_updated_at();

alter table public.maintenance_baseline_entries enable row level security;
revoke all on table public.maintenance_baseline_entries from anon, authenticated;
grant select on table public.maintenance_baseline_entries to authenticated;

create policy "Owners can read maintenance baselines"
on public.maintenance_baseline_entries
for select
to authenticated
using (
  exists (
    select 1
    from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = maintenance_baseline_entries.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);

create function public.get_vehicle_maintenance_baseline(requested_vehicle_id uuid)
returns setof public.maintenance_baseline_entries
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);

  return query
  select baseline.*
  from public.maintenance_baseline_entries as baseline
  where baseline.vehicle_id = requested_vehicle_id
  order by baseline.created_at, baseline.item_key;
end;
$$;

create function public.save_vehicle_maintenance_baseline(
  requested_vehicle_id uuid,
  baseline_item_key text,
  baseline_label text,
  baseline_status text,
  baseline_notes text default null
)
returns public.maintenance_baseline_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_entry public.maintenance_baseline_entries;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);

  if trim(coalesce(baseline_item_key, '')) = ''
    or trim(coalesce(baseline_label, '')) = '' then
    raise check_violation using message = 'Baseline key and label are required.';
  end if;
  if baseline_status not in (
    'known', 'unknown', 'needs_attention', 'not_applicable'
  ) then
    raise check_violation using message = 'Invalid maintenance history status.';
  end if;

  insert into public.maintenance_baseline_entries (
    vehicle_id,
    item_key,
    label,
    status,
    notes
  ) values (
    requested_vehicle_id,
    trim(baseline_item_key),
    trim(baseline_label),
    baseline_status,
    nullif(trim(baseline_notes), '')
  )
  on conflict (vehicle_id, item_key) do update
  set
    label = excluded.label,
    status = excluded.status,
    notes = excluded.notes
  returning * into saved_entry;

  return saved_entry;
end;
$$;

revoke all on function public.get_vehicle_maintenance_baseline(uuid) from public;
revoke all on function public.save_vehicle_maintenance_baseline(uuid, text, text, text, text) from public;

grant execute on function public.get_vehicle_maintenance_baseline(uuid) to authenticated;
grant execute on function public.save_vehicle_maintenance_baseline(uuid, text, text, text, text) to authenticated;
