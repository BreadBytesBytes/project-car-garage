-- Append configuration snapshots; current configuration remains independently editable.
create table public.vehicle_configuration_events (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  entity_id uuid not null,
  title text not null,
  previous_value jsonb,
  recorded_value jsonb not null,
  occurred_at timestamptz not null default clock_timestamp()
);
create index vehicle_configuration_events_vehicle_idx
on public.vehicle_configuration_events(vehicle_id, occurred_at desc, id);

create table public.work_record_corrections (
  id uuid primary key default gen_random_uuid(),
  work_record_id uuid not null references public.work_records(id) on delete cascade,
  reason text not null check (length(trim(reason)) between 1 and 1000),
  previous_value jsonb not null,
  corrected_value jsonb not null,
  occurred_at timestamptz not null default clock_timestamp()
);
create index work_record_corrections_record_idx
on public.work_record_corrections(work_record_id, occurred_at, id);

alter table public.vehicle_configuration_events enable row level security;
alter table public.work_record_corrections enable row level security;
revoke all on public.vehicle_configuration_events, public.work_record_corrections
from anon, authenticated;
grant select on public.vehicle_configuration_events, public.work_record_corrections
to authenticated;
create policy "Owners can read configuration history"
on public.vehicle_configuration_events for select to authenticated using (
  exists (select 1 from public.vehicles v join public.garages g on g.id = v.garage_id
    where v.id = vehicle_id and g.owner_id = (select auth.uid()))
);
create policy "Owners can read Work Record corrections"
on public.work_record_corrections for select to authenticated using (
  exists (select 1 from public.work_records r
    join public.vehicles v on v.id = r.vehicle_id
    join public.garages g on g.id = v.garage_id
    where r.id = work_record_id and g.owner_id = (select auth.uid()))
);

create function private.record_configuration_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare previous_snapshot jsonb;
declare current_snapshot jsonb;
declare event_title text;
begin
  current_snapshot := to_jsonb(new) - 'created_at' - 'updated_at';
  if tg_op = 'UPDATE' then
    previous_snapshot := to_jsonb(old) - 'created_at' - 'updated_at';
    if current_snapshot = previous_snapshot then return new; end if;
  end if;
  if tg_table_name = 'vehicle_components' then
    event_title := initcap(new.component_type) || case when new.is_current
      then ' configuration recorded' else ' configuration ended' end;
  else
    event_title := 'Modification: ' || new.name || ' (' || new.status || ')';
  end if;
  insert into public.vehicle_configuration_events (
    vehicle_id, entity_id, title, previous_value, recorded_value
  ) values (new.vehicle_id, new.id, event_title, previous_snapshot, current_snapshot);
  return new;
end;
$$;
revoke all on function private.record_configuration_history() from public;
create trigger vehicle_components_record_history
after insert or update on public.vehicle_components
for each row execute function private.record_configuration_history();
create trigger modifications_record_history
after insert or update on public.modifications
for each row execute function private.record_configuration_history();

-- Existing rows are labeled as snapshots, never fabricated as dated changes.
insert into public.vehicle_configuration_events (
  vehicle_id, entity_id, title, recorded_value, occurred_at
)
select vehicle_id, id, initcap(component_type) || ' configuration snapshot',
  to_jsonb(c) - 'created_at' - 'updated_at', updated_at
from public.vehicle_components c;
insert into public.vehicle_configuration_events (
  vehicle_id, entity_id, title, recorded_value, occurred_at
)
select vehicle_id, id, 'Modification snapshot: ' || name || ' (' || status || ')',
  to_jsonb(m) - 'created_at' - 'updated_at', updated_at
from public.modifications m;

create function private.record_configuration_state_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.configuration_state is distinct from old.configuration_state then
    insert into public.vehicle_configuration_events (
      vehicle_id, entity_id, title, previous_value, recorded_value
    ) values (new.id, new.id, 'Configuration: ' || new.configuration_state,
      jsonb_build_object('configuration_state', old.configuration_state),
      jsonb_build_object('configuration_state', new.configuration_state));
  end if;
  return new;
end;
$$;
revoke all on function private.record_configuration_state_history() from public;
create trigger vehicles_record_configuration_state
after update of configuration_state on public.vehicles
for each row execute function private.record_configuration_state_history();

create function public.get_vehicle_history(
  requested_vehicle_id uuid, requested_type text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  if requested_type is not null and requested_type not in ('work', 'issue', 'part', 'configuration') then
    raise check_violation using message = 'Invalid history filter.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', h.id, 'type', h.kind, 'entityId', h.entity_id,
    'title', h.title, 'occurredAt', h.occurred_at, 'occurredOn', h.occurred_on, 'details', h.details
  ) order by h.occurred_at desc, h.recorded_at desc, h.kind, h.id) from (
    select r.id, 'work'::text as kind, r.id as entity_id,
      r.title, r.completed_at as occurred_at, null::date as occurred_on, r.notes as details,
      r.created_at as recorded_at
    from public.work_records r where r.vehicle_id = requested_vehicle_id
    union all
    select h.id, 'issue', i.id, i.title || ': ' || replace(h.event_type, '_', ' '),
      case when h.event_type = 'observed' then i.observed_date::timestamp at time zone 'UTC'
        else h.occurred_at end,
      case when h.event_type = 'observed' then i.observed_date else null end, h.details, h.occurred_at
    from public.issue_history h join public.issues i on i.id = h.issue_id
    where i.vehicle_id = requested_vehicle_id and h.event_type <> 'note_added'
    union all
    select e.id, 'part', vp.id, p.name || ': ' || e.status,
      e.occurred_on::timestamp at time zone 'UTC', e.occurred_on,
      case when e.mileage is null then null else 'Mileage: ' || e.mileage::text end, e.occurred_at
    from public.vehicle_part_lifecycle_events e
    join public.vehicle_parts vp on vp.id = e.vehicle_part_id
    join public.parts p on p.id = vp.part_id
    where vp.vehicle_id = requested_vehicle_id
    union all
    select e.id, 'configuration', e.entity_id, e.title, e.occurred_at, null::date,
      concat_ws(' · ', e.recorded_value ->> 'manufacturer', e.recorded_value ->> 'family',
        e.recorded_value ->> 'model', e.recorded_value ->> 'origin', e.recorded_value ->> 'notes'), e.occurred_at
    from public.vehicle_configuration_events e where e.vehicle_id = requested_vehicle_id
  ) h where requested_type is null or h.kind = requested_type), '[]'::jsonb);
end;
$$;

-- Corrections change descriptive metadata only, preserving completed Tasks,
-- Part snapshots, mileage history, completion identity, and all media links.
create function public.correct_work_record(
  requested_work_record_id uuid, corrected_title text,
  corrected_notes text, corrected_duration_minutes integer, correction_reason text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare previous_record public.work_records;
declare corrected_record public.work_records;
begin
  perform private.assert_history_entity_owner('work_record', requested_work_record_id);
  if corrected_title is null or length(trim(corrected_title)) not between 1 and 200
    or correction_reason is null or length(trim(correction_reason)) not between 1 and 1000
    or corrected_duration_minutes < 0 then
    raise check_violation using message = 'Invalid Work Record correction.';
  end if;
  select * into previous_record from public.work_records
  where id = requested_work_record_id for update;
  update public.work_records set title = trim(corrected_title),
    notes = nullif(trim(corrected_notes), ''),
    actual_duration_minutes = corrected_duration_minutes
  where id = requested_work_record_id returning * into corrected_record;
  if to_jsonb(previous_record) is distinct from to_jsonb(corrected_record) then
    insert into public.work_record_corrections (
      work_record_id, reason, previous_value, corrected_value
    ) values (requested_work_record_id, trim(correction_reason),
      to_jsonb(previous_record), to_jsonb(corrected_record));
  end if;
  return public.get_work_record_detail(requested_work_record_id);
end;
$$;
revoke all on function public.get_vehicle_history(uuid, text) from public;
revoke all on function public.correct_work_record(uuid, text, text, integer, text) from public;
grant execute on function public.get_vehicle_history(uuid, text) to authenticated;
grant execute on function public.correct_work_record(uuid, text, text, integer, text) to authenticated;
