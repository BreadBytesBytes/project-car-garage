create function private.event_item_schedule(event_on date, phase text, available_on date)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare target date; effective_phase text := phase;
begin
  if event_on is null or available_on is null or phase is null
    or phase not in ('prepare_now','week_before','day_before','event_day','post_event') then
    raise check_violation using message = 'Choose a valid Event date and checklist phase.';
  end if;
  target := case phase when 'prepare_now' then available_on when 'week_before' then event_on - 7
    when 'day_before' then event_on - 1 when 'post_event' then event_on + 1 else event_on end;
  if phase <> 'post_event' and (target < available_on or
    (target = available_on and phase in ('week_before','day_before'))) then effective_phase := 'prepare_now'; end if;
  return jsonb_build_object('targetPhase', effective_phase, 'targetOn', greatest(target, available_on));
end;
$$;
create function private.valid_event_template_items(items jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare item jsonb;
begin
  if items is null or jsonb_typeof(items) <> 'array' then return false; end if;
  if jsonb_array_length(items) not between 1 and 50 then return false; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'title') is distinct from 'string'
      or length(trim(item ->> 'title')) not between 1 and 200 or (item ->> 'phase') is null
      or (item ->> 'phase') not in ('week_before','day_before','event_day','post_event') then return false; end if;
  end loop;
  return true;
end;
$$;
create table public.event_templates (
  id uuid primary key, name text not null check (length(trim(name)) between 1 and 200),
  event_type text check (event_type in ('autocross','track_day','drift','drag','road_racing','show_meet','other')),
  version integer not null check (version > 0),
  items jsonb not null check (private.valid_event_template_items(items))
);
-- Workflow prompts only: no technical intervals, specifications, diagnosis or packing lists.
insert into public.event_templates(id, name, event_type, version, items) values
  ('e0000000-0000-4000-8000-000000000001', 'General Event preparation', null, 1,
   '[{"title":"Review organizer requirements and Event details","phase":"week_before"},{"title":"Review the work you want finished before the Event","phase":"day_before"},{"title":"Review Event notes and confirmed blockers","phase":"event_day"},{"title":"Record observations after the Event","phase":"post_event"}]'),
  ('e0000000-0000-4000-8000-000000000002', 'Track Day preparation', 'track_day', 1,
   '[{"title":"Review the organizer’s current rules and technical inspection requirements","phase":"week_before"},{"title":"Review open work and confirm which Tasks block participation","phase":"week_before"},{"title":"Review registration, venue and organizer instructions","phase":"day_before"},{"title":"Review confirmed blockers and organizer instructions","phase":"event_day"},{"title":"Record observations and work needed after the Event","phase":"post_event"}]'),
  ('e0000000-0000-4000-8000-000000000003', 'Autocross preparation', 'autocross', 1,
   '[{"title":"Review organizer rules and inspection requirements","phase":"week_before"},{"title":"Review open work and confirm which Tasks block participation","phase":"day_before"},{"title":"Review registration and organizer instructions","phase":"event_day"},{"title":"Record observations after the Event","phase":"post_event"}]');
create table public.events (
  id uuid primary key, vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  type text not null check (type in ('autocross','track_day','drift','drag','road_racing','show_meet','other')),
  name text not null check (length(trim(name)) between 1 and 200),
  event_on date not null check (event_on between date '0001-01-01' and date '9999-12-30'),
  venue text check (length(venue) between 1 and 200),
  event_url text check (length(event_url) <= 2048 and event_url ~ '^https?://[^[:space:]]+$'),
  notes text check (length(notes) <= 10000),
  status text not null default 'planned' check (status in ('planned','completed','canceled')),
  completed_at timestamptz,
  template_snapshot jsonb, creation_input jsonb not null, revision integer not null default 1,
  created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
  check ((status = 'completed') = (completed_at is not null))
);
create table public.event_checklist_items (
  id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  source text not null check (source in ('template','user','task')), source_entity_id uuid,
  phase text not null check (phase in ('prepare_now','week_before','day_before','event_day','post_event')),
  target_phase text not null check (target_phase in ('prepare_now','week_before','day_before','event_day','post_event')),
  target_on date not null, status text not null default 'pending' check (status in ('pending','completed','skipped')),
  is_blocker boolean not null default false,
  check (not is_blocker or source = 'task'),
  check ((source = 'user') = (source_entity_id is null))
);
create index events_vehicle_date_idx on public.events(vehicle_id, event_on, id);
create index event_checklist_event_idx on public.event_checklist_items(event_id, target_on, id);
create unique index event_checklist_task_unique on public.event_checklist_items(event_id, source_entity_id) where source = 'task';
create trigger events_set_updated_at before update on public.events for each row execute function private.set_updated_at();
alter table public.event_templates enable row level security;
alter table public.events enable row level security;
alter table public.event_checklist_items enable row level security;
revoke all on public.event_templates, public.events, public.event_checklist_items from anon, authenticated;
grant select on public.event_templates, public.events, public.event_checklist_items to authenticated;
create policy event_templates_read on public.event_templates for select to authenticated using (true);
create policy events_owner_read on public.events for select to authenticated using (
  exists (select 1 from public.vehicles v join public.garages g on g.id = v.garage_id where v.id = vehicle_id and g.owner_id = (select auth.uid()))
);
create policy event_checklist_owner_read on public.event_checklist_items for select to authenticated using (
  exists (select 1 from public.events e where e.id = event_id)
);

create function private.assert_event_owner(requested_event_id uuid)
returns public.events language plpgsql security definer set search_path = '' as $$
declare owned_event public.events;
begin
  select e.* into owned_event from public.events e join public.vehicles v on v.id = e.vehicle_id
  join public.garages g on g.id = v.garage_id where e.id = requested_event_id and g.owner_id = (select auth.uid());
  if not found then raise no_data_found using message = 'Event not found.'; end if;
  return owned_event;
end;
$$;
create function private.lock_event(requested_event_id uuid)
returns public.events language plpgsql set search_path = '' as $$
declare owned_event public.events;
begin
  owned_event := private.assert_event_owner(requested_event_id);
  perform pg_advisory_xact_lock(hashtextextended(owned_event.vehicle_id::text, 0));
  select * into strict owned_event from public.events where id = requested_event_id for update;
  return owned_event;
end;
$$;
create function private.event_today()
returns date language plpgsql stable set search_path = '' as $$
declare zone text;
begin
  select time_zone into zone from public.profiles where id = (select auth.uid());
  if not exists (select 1 from pg_timezone_names where name = zone) then raise check_violation using message = 'Check your account timezone.'; end if;
  return (now() at time zone zone)::date;
end;
$$;
create function private.event_json(e public.events)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'vehicleId', e.vehicle_id, 'type', e.type, 'name', e.name,
    'eventOn', e.event_on, 'venue', e.venue, 'url', e.event_url, 'notes', e.notes, 'status', e.status,
    'revision', e.revision, 'templateSnapshot', e.template_snapshot, 'createdAt', e.created_at, 'updatedAt', e.updated_at,
    'isUpcoming', e.status = 'planned' and e.event_on >= private.event_today());
$$;
create function private.event_detail(requested_event_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('event', private.event_json(e),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'eventId', c.event_id, 'title', c.title,
      'source', c.source, 'sourceEntityId', c.source_entity_id, 'phase', c.phase, 'targetPhase', c.target_phase,
      'targetOn', c.target_on, 'status', c.status, 'isBlocker', c.is_blocker) order by c.target_on, c.id)
      from public.event_checklist_items c where c.event_id = e.id), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status, 'eventId', t.event_id) order by t.title, t.id)
      from public.tasks t where t.vehicle_id = e.vehicle_id and (t.status not in ('completed','canceled') or exists (
        select 1 from public.event_checklist_items c where c.event_id = e.id and c.source = 'task' and c.source_entity_id = t.id))), '[]'::jsonb)
  ) from public.events e where e.id = requested_event_id;
$$;
create function public.get_event_templates()
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'eventType', event_type, 'version', version, 'items', items) order by name), '[]'::jsonb) from public.event_templates;
$$;
create function public.get_events(requested_vehicle_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise insufficient_privilege; end if;
  if requested_vehicle_id is not null then perform private.assert_vehicle_owner(requested_vehicle_id); end if;
  return coalesce((select jsonb_agg(private.event_json(e) order by e.event_on, e.id)
    from public.events e join public.vehicles v on v.id = e.vehicle_id join public.garages g on g.id = v.garage_id
    where g.owner_id = (select auth.uid()) and (requested_vehicle_id is null or e.vehicle_id = requested_vehicle_id)), '[]'::jsonb);
end;
$$;
create function public.get_event_detail(requested_event_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin perform private.assert_event_owner(requested_event_id); return private.event_detail(requested_event_id); end;
$$;
create function public.create_event(
  requested_event_id uuid, requested_vehicle_id uuid, event_name text, event_type text, event_on date,
  event_venue text default null, event_url text default null, event_notes text default null, requested_template_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing public.events; template public.event_templates; input jsonb; entry jsonb; schedule jsonb; today date;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  perform pg_advisory_xact_lock(hashtextextended(requested_vehicle_id::text, 0));
  input := jsonb_build_object('vehicleId', requested_vehicle_id, 'name', trim(event_name), 'type', event_type, 'eventOn', event_on,
    'venue', nullif(trim(event_venue), ''), 'url', nullif(trim(event_url), ''), 'notes', nullif(trim(event_notes), ''), 'templateId', requested_template_id);
  select * into existing from public.events where id = requested_event_id;
  if found then
    perform private.assert_event_owner(requested_event_id);
    if existing.creation_input is distinct from input then raise exception using errcode = 'P0001', message = 'Event creation request was already used.'; end if;
    return private.event_detail(requested_event_id);
  end if;
  today := private.event_today();
  if requested_template_id is not null then
    select * into template from public.event_templates where id = requested_template_id;
    if not found or (template.event_type is not null and template.event_type <> event_type) then raise check_violation using message = 'Choose a template for this Event type.'; end if;
  end if;
  insert into public.events(id, vehicle_id, type, name, event_on, venue, event_url, notes, creation_input, template_snapshot)
  values (requested_event_id, requested_vehicle_id, event_type, trim(event_name), event_on,
    nullif(trim(event_venue), ''), nullif(trim(event_url), ''), nullif(trim(event_notes), ''), input,
    case when template.id is not null then jsonb_build_object('id', template.id, 'name', template.name, 'eventType', template.event_type, 'version', template.version, 'items', template.items) end);
  if template.id is not null then
    for entry in select value from jsonb_array_elements(template.items) loop
      schedule := private.event_item_schedule(event_on, entry ->> 'phase', today);
      insert into public.event_checklist_items(event_id, title, source, source_entity_id, phase, target_phase, target_on)
      values (requested_event_id, entry ->> 'title', 'template', template.id, entry ->> 'phase', schedule ->> 'targetPhase', (schedule ->> 'targetOn')::date);
    end loop;
  end if;
  return private.event_detail(requested_event_id);
end;
$$;
create function public.update_event(
  requested_event_id uuid, expected_revision integer, event_name text, event_type text, event_on date,
  event_venue text default null, event_url text default null, event_notes text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events; today date;
begin
  e := private.lock_event(requested_event_id);
  if row(e.name, e.type, e.event_on, e.venue, e.event_url, e.notes) is not distinct from
    row(trim(event_name), event_type, event_on, nullif(trim(event_venue), ''), nullif(trim(event_url), ''), nullif(trim(event_notes), '')) then return private.event_detail(e.id); end if;
  if e.status <> 'planned' or expected_revision is distinct from e.revision then raise exception using errcode = 'P0001', message = 'Event changed. Reload before editing.'; end if;
  update public.events set name = trim(event_name), type = event_type, event_on = update_event.event_on,
    venue = nullif(trim(event_venue), ''), event_url = nullif(trim(update_event.event_url), ''), notes = nullif(trim(event_notes), ''), revision = revision + 1 where id = e.id;
  if e.event_on <> event_on then
    today := private.event_today();
    update public.event_checklist_items c set
      target_phase = private.event_item_schedule(event_on, c.phase, today) ->> 'targetPhase',
      target_on = (private.event_item_schedule(event_on, c.phase, today) ->> 'targetOn')::date
    where c.event_id = e.id and c.status = 'pending';
  end if;
  return private.event_detail(e.id);
end;
$$;
create function public.save_event_checklist_item(
  requested_event_id uuid, expected_revision integer, requested_item_id uuid, item_title text, item_phase text, item_status text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events; c public.event_checklist_items; schedule jsonb;
begin
  e := private.lock_event(requested_event_id);
  select * into c from public.event_checklist_items where id = requested_item_id;
  if found and (c.event_id <> e.id or c.source = 'task') then raise check_violation using message = 'Edit a checklist item belonging to this Event.'; end if;
  if c.id is not null and row(c.title,c.phase,c.status) is not distinct from row(trim(item_title),item_phase,item_status) then return private.event_detail(e.id); end if;
  if e.status <> 'planned' or expected_revision is distinct from e.revision then raise exception using errcode = 'P0001', message = 'Event changed. Reload before editing.'; end if;
  if c.id is null and (select count(*) from public.event_checklist_items where event_id = e.id) >= 100 then raise check_violation using message = 'An Event checklist can have at most 100 items.'; end if;
  schedule := private.event_item_schedule(e.event_on, item_phase, private.event_today());
  if c.id is null then
    insert into public.event_checklist_items(id,event_id,title,source,phase,target_phase,target_on,status)
    values(requested_item_id,e.id,trim(item_title),'user',item_phase,schedule ->> 'targetPhase',(schedule ->> 'targetOn')::date,item_status);
  else
    update public.event_checklist_items set title = trim(item_title), phase = item_phase, status = item_status,
      target_phase = case when c.phase = item_phase then c.target_phase else schedule ->> 'targetPhase' end,
      target_on = case when c.phase = item_phase then c.target_on else (schedule ->> 'targetOn')::date end where id = c.id;
  end if;
  update public.events set revision = revision + 1 where id = e.id;
  return private.event_detail(e.id);
end;
$$;
create function public.set_event_task_blocker(requested_event_id uuid, requested_task_id uuid, confirmed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events; t public.tasks; c public.event_checklist_items; schedule jsonb;
begin
  e := private.lock_event(requested_event_id);
  t := private.assert_task_owner(requested_task_id);
  select * into t from public.tasks where id = requested_task_id for update;
  if t.vehicle_id <> e.vehicle_id or confirmed is null then raise check_violation using message = 'Choose a Task for this Vehicle and confirm explicitly.'; end if;
  select * into c from public.event_checklist_items where event_id = e.id and source = 'task' and source_entity_id = t.id;
  if coalesce(c.is_blocker, false) = confirmed then return private.event_detail(e.id); end if;
  if e.status <> 'planned' or (confirmed and t.status in ('completed','canceled')) then raise exception using errcode = 'P0001', message = 'Event or Task is no longer open.'; end if;
  if c.id is null then
    if (select count(*) from public.event_checklist_items where event_id = e.id) >= 100 then raise check_violation using message = 'An Event checklist can have at most 100 items.'; end if;
    schedule := private.event_item_schedule(e.event_on, 'day_before', private.event_today());
    insert into public.event_checklist_items(event_id,title,source,source_entity_id,phase,target_phase,target_on,is_blocker)
    values(e.id,t.title,'task',t.id,'day_before',schedule ->> 'targetPhase',(schedule ->> 'targetOn')::date,confirmed);
  else update public.event_checklist_items set is_blocker = confirmed where id = c.id; end if;
  if t.event_id = e.id then update public.tasks set event_blocker_confirmed = confirmed where id = t.id; end if;
  update public.events set revision = revision + 1 where id = e.id;
  return private.event_detail(e.id);
end;
$$;
create function public.set_event_canceled(requested_event_id uuid, canceled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.events; desired text;
begin
  e := private.lock_event(requested_event_id);
  if canceled is null then raise check_violation; end if;
  desired := case when canceled then 'canceled' else 'planned' end;
  if e.status = desired then return private.event_detail(e.id); end if;
  if e.status = 'completed' then raise exception using errcode = 'P0001', message = 'Completed Events cannot be reopened or canceled.'; end if;
  update public.events set status = desired, revision = revision + 1 where id = e.id;
  return private.event_detail(e.id);
end;
$$;

-- Promote former Event UUID placeholders to owned, matching-Vehicle context for new writes.
alter table public.tasks add constraint tasks_event_fk foreign key(event_id) references public.events(id) on delete set null not valid;
alter table public.inbox_items add constraint inbox_event_fk foreign key(event_id) references public.events(id) on delete set null not valid;
create function private.validate_event_context()
returns trigger language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  if new.event_id is null then return new; end if;
  -- Controlled Vehicle deletion clears capture context through FK actions in either cascade order.
  if tg_op = 'UPDATE' and tg_table_name = 'inbox_items' and new.vehicle_id is null
    and old.vehicle_id is not null and not exists (select 1 from public.vehicles where id = old.vehicle_id) then
    new.event_id := null;
    return new;
  end if;
  e := private.assert_event_owner(new.event_id);
  if new.vehicle_id is not null and new.vehicle_id <> e.vehicle_id then raise check_violation using message = 'Event and Vehicle context must match.'; end if;
  if tg_table_name = 'inbox_items' then
    if new.work_plan_id is not null and not exists(select 1 from public.work_plans p where p.id = new.work_plan_id and p.vehicle_id = e.vehicle_id) then
      raise check_violation using message = 'Event and Work Plan context must match.';
    end if;
    new.vehicle_id := e.vehicle_id;
  end if;
  return new;
end;
$$;
create trigger tasks_validate_event_context before insert or update of event_id, vehicle_id on public.tasks
for each row execute function private.validate_event_context();
create trigger inbox_validate_event_context before insert or update of event_id, vehicle_id on public.inbox_items
for each row execute function private.validate_event_context();
create or replace function public.set_task_event_blocker(requested_task_id uuid, confirmed boolean)
returns public.tasks language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  t := private.assert_task_owner(requested_task_id);
  if t.event_id is null then raise check_violation using message = 'Choose the Event from Events before confirming a blocker.'; end if;
  perform public.set_event_task_blocker(t.event_id, t.id, confirmed);
  select * into t from public.tasks where id = requested_task_id;
  return t;
end;
$$;

revoke all on function private.event_item_schedule(date,text,date), private.valid_event_template_items(jsonb),
  private.assert_event_owner(uuid), private.lock_event(uuid), private.event_today(), private.event_json(public.events),
  private.event_detail(uuid), private.validate_event_context() from public, anon, authenticated;
revoke all on function public.get_event_templates(), public.get_events(uuid), public.get_event_detail(uuid),
  public.create_event(uuid,uuid,text,text,date,text,text,text,uuid), public.update_event(uuid,integer,text,text,date,text,text,text),
  public.save_event_checklist_item(uuid,integer,uuid,text,text,text), public.set_event_task_blocker(uuid,uuid,boolean),
  public.set_event_canceled(uuid,boolean) from public, anon, authenticated;
grant execute on function public.get_event_templates(), public.get_events(uuid), public.get_event_detail(uuid),
  public.create_event(uuid,uuid,text,text,date,text,text,text,uuid), public.update_event(uuid,integer,text,text,date,text,text,text),
  public.save_event_checklist_item(uuid,integer,uuid,text,text,text), public.set_event_task_blocker(uuid,uuid,boolean),
  public.set_event_canceled(uuid,boolean) to authenticated;
