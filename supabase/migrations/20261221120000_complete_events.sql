create table public.vehicle_usage_records (
  id uuid primary key,
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  event_id uuid not null unique references public.events(id) on delete cascade,
  occurred_on date not null check (occurred_on between date '0001-01-01' and date '9999-12-30'),
  occurred_at timestamptz not null,
  motorsport boolean not null,
  notes text check (length(notes) <= 10000),
  event_snapshot jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create index vehicle_usage_records_vehicle_date_idx on public.vehicle_usage_records(vehicle_id, occurred_at, id);
alter table public.vehicle_usage_records enable row level security;
revoke all on public.vehicle_usage_records from anon, authenticated;
grant select on public.vehicle_usage_records to authenticated;
create policy usage_owner_read on public.vehicle_usage_records for select to authenticated using (
  exists(select 1 from public.vehicles v join public.garages g on g.id=v.garage_id where v.id=vehicle_id and g.owner_id=(select auth.uid()))
);

create function public.complete_event(
  requested_event_id uuid, requested_completion_id uuid, expected_revision integer,
  actual_event_on date, motorsport_usage boolean, completion_notes text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events; u public.vehicle_usage_records; zone text;
begin
  e := private.lock_event(requested_event_id);
  if requested_completion_id is null or actual_event_on is null or motorsport_usage is null
    or actual_event_on not between date '0001-01-01' and private.event_today()
    or length(completion_notes)>10000 or (e.type='show_meet' and motorsport_usage) then
    raise check_violation using message='Check the actual Event date, activity and notes.';
  end if;
  select * into u from public.vehicle_usage_records where event_id=e.id;
  if found then
    if u.id is distinct from requested_completion_id or u.occurred_on is distinct from actual_event_on
      or u.motorsport is distinct from motorsport_usage or u.notes is distinct from nullif(trim(completion_notes),'') then
      raise exception using errcode='P0001',message='Event already completed. Reload to review its usage record.';
    end if;
    return private.event_detail(e.id);
  end if;
  if e.status<>'planned' or e.revision is distinct from expected_revision then
    raise exception using errcode='P0001',message='Event changed. Reload before completing it.';
  end if;
  if exists(select 1 from public.vehicle_usage_records where id=requested_completion_id)
    or exists(select 1 from public.work_records where completion_request_id=requested_completion_id) then
    raise exception using errcode='P0001',message='Completion request was already used.';
  end if;
  select time_zone into zone from public.profiles where id=(select auth.uid());
  -- A date-only usage anchor never claims an exact driving time or distance.
  insert into public.vehicle_usage_records(id,vehicle_id,event_id,occurred_on,occurred_at,motorsport,notes,event_snapshot)
  values(requested_completion_id,e.vehicle_id,e.id,actual_event_on,actual_event_on::timestamp at time zone zone,
    motorsport_usage,nullif(trim(completion_notes),''),private.event_json(e));
  update public.events set status='completed',completed_at=clock_timestamp(),revision=revision+1 where id=e.id;
  return private.event_detail(e.id);
end;
$$;

create function public.set_event_checklist_status(
  requested_event_id uuid, requested_item_id uuid, expected_revision integer, item_status text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events; c public.event_checklist_items;
begin
  e := private.lock_event(requested_event_id);
  select * into c from public.event_checklist_items where id=requested_item_id and event_id=e.id;
  if not found or c.source='task' or item_status is null or item_status not in ('pending','completed','skipped') then
    raise check_violation using message='Choose an editable checklist item and status.';
  end if;
  if c.status=item_status then return private.event_detail(e.id); end if;
  if (e.status<>'planned' and not(e.status='completed' and c.phase='post_event'))
    or e.revision is distinct from expected_revision then
    raise exception using errcode='P0001',message='Event changed. Reload before updating the checklist.';
  end if;
  update public.event_checklist_items set status=item_status where id=c.id;
  update public.events set revision=revision+1 where id=e.id;
  return private.event_detail(e.id);
end;
$$;

create or replace function private.event_detail(requested_event_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('event', private.event_json(e)||jsonb_build_object('completedAt',e.completed_at),
    'usage',(select jsonb_build_object('id',u.id,'eventId',u.event_id,'vehicleId',u.vehicle_id,
      'occurredOn',u.occurred_on,'motorsport',u.motorsport,'notes',u.notes,'recordedAt',u.created_at,
      'eventSnapshot',u.event_snapshot) from public.vehicle_usage_records u where u.event_id=e.id),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'eventId',c.event_id,'title',c.title,
      'source',c.source,'sourceEntityId',c.source_entity_id,'phase',c.phase,'targetPhase',c.target_phase,
      'targetOn',c.target_on,'status',c.status,'isBlocker',c.is_blocker) order by c.target_on,c.id)
      from public.event_checklist_items c where c.event_id=e.id),'[]'::jsonb),
    'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'status',t.status,'eventId',t.event_id) order by t.title,t.id)
      from public.tasks t where t.vehicle_id=e.vehicle_id and (t.status not in ('completed','canceled') or exists(
        select 1 from public.event_checklist_items c where c.event_id=e.id and c.source='task' and c.source_entity_id=t.id))),'[]'::jsonb)
  ) from public.events e where e.id=requested_event_id;
$$;

create or replace function public.get_vehicle_maintenance_status(requested_vehicle_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  return jsonb_build_object(
    'items',coalesce((select jsonb_agg(private.maintenance_item(i.id) order by r.created_at,r.id)
      from public.maintenance_instances i join public.maintenance_rules r on r.id=i.rule_id
      where r.vehicle_id=requested_vehicle_id and i.status='pending'),'[]'::jsonb),
    'context',jsonb_build_object('vehicleId',requested_vehicle_id,'now',now(),
      'mileage',(select jsonb_build_object('amount',current_mileage,'unit',mileage_unit) from public.vehicles where id=requested_vehicle_id),
      'currentComponentIds',coalesce((select jsonb_agg(id) from public.vehicle_components where vehicle_id=requested_vehicle_id and is_current),'[]'::jsonb),
      'completedEvents',coalesce((select jsonb_agg(jsonb_build_object('id',u.event_id,'vehicleId',u.vehicle_id,'completedAt',u.occurred_at) order by u.occurred_at,u.id)
        from public.vehicle_usage_records u where u.vehicle_id=requested_vehicle_id and u.motorsport),'[]'::jsonb)));
end;
$$;
revoke all on function public.complete_event(uuid,uuid,integer,date,boolean,text), public.set_event_checklist_status(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.complete_event(uuid,uuid,integer,date,boolean,text), public.set_event_checklist_status(uuid,uuid,integer,text) to authenticated;

create or replace function public.get_vehicle_history(
  requested_vehicle_id uuid, requested_type text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  if requested_type is not null and requested_type not in ('work', 'issue', 'part', 'configuration', 'event') then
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
    union all
    select u.id, 'event', u.event_id, (u.event_snapshot ->> 'name') || ': completed',
      u.occurred_at, u.occurred_on, u.notes, u.created_at
    from public.vehicle_usage_records u where u.vehicle_id=requested_vehicle_id
  ) h where requested_type is null or h.kind = requested_type), '[]'::jsonb);
end;
$$;

