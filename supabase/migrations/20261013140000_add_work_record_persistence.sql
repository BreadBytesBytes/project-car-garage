create table public.work_records (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  work_plan_id uuid references public.work_plans (id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 200),
  completed_at timestamptz not null,
  mileage integer check (mileage is null or mileage >= 0),
  notes text check (notes is null or length(trim(notes)) between 1 and 10000),
  actual_duration_minutes integer check (
    actual_duration_minutes is null or actual_duration_minutes >= 0
  ),
  created_at timestamptz not null default now()
);

create table public.work_record_tasks (
  work_record_id uuid not null
    references public.work_records (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete restrict,
  task_title text not null check (length(trim(task_title)) between 1 and 200),
  primary key (work_record_id, task_id)
);

create table public.work_record_parts (
  work_record_id uuid not null
    references public.work_records (id) on delete cascade,
  vehicle_part_id uuid not null
    references public.vehicle_parts (id) on delete restrict,
  part_name text not null check (length(trim(part_name)) between 1 and 200),
  action text not null check (action in ('installed', 'removed')),
  occurred_on date not null,
  mileage integer check (mileage is null or mileage >= 0),
  primary key (work_record_id, vehicle_part_id, action)
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  entity_type text not null check (
    entity_type in (
      'inbox_item', 'issue', 'task', 'work_plan',
      'work_record', 'vehicle', 'vehicle_part'
    )
  ),
  entity_id uuid not null,
  body text check (body is null or length(trim(body)) between 1 and 10000),
  audio_attachment_id uuid references public.attachments (id) on delete restrict,
  transcript text check (
    transcript is null or length(trim(transcript)) between 1 and 50000
  ),
  transcription_status text not null default 'not_requested' check (
    transcription_status in ('not_requested', 'pending', 'completed', 'failed')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (body is not null or audio_attachment_id is not null),
  check (
    (transcription_status = 'completed' and transcript is not null)
    or transcription_status <> 'completed'
  )
);

create table public.vehicle_part_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  vehicle_part_id uuid not null
    references public.vehicle_parts (id) on delete cascade,
  previous_status text,
  status text not null,
  occurred_at timestamptz not null default now(),
  occurred_on date not null,
  mileage integer check (mileage is null or mileage >= 0),
  work_record_id uuid references public.work_records (id) on delete set null,
  check (previous_status is null or previous_status <> status)
);

create index work_records_vehicle_completed_idx
on public.work_records (vehicle_id, completed_at desc, id);
create index work_records_plan_idx
on public.work_records (work_plan_id) where work_plan_id is not null;
create index work_record_tasks_task_idx on public.work_record_tasks (task_id);
create index work_record_parts_part_idx
on public.work_record_parts (vehicle_part_id);
create index notes_entity_idx
on public.notes (entity_type, entity_id, created_at, id);
create index notes_vehicle_idx
on public.notes (vehicle_id, created_at desc) where vehicle_id is not null;
create index vehicle_part_lifecycle_events_part_idx
on public.vehicle_part_lifecycle_events (vehicle_part_id, occurred_at, id);

create trigger notes_set_updated_at
before update on public.notes
for each row execute function private.set_updated_at();

alter table public.work_records enable row level security;
alter table public.work_record_tasks enable row level security;
alter table public.work_record_parts enable row level security;
alter table public.notes enable row level security;
alter table public.vehicle_part_lifecycle_events enable row level security;

revoke all on table public.work_records from anon, authenticated;
revoke all on table public.work_record_tasks from anon, authenticated;
revoke all on table public.work_record_parts from anon, authenticated;
revoke all on table public.notes from anon, authenticated;
revoke all on table public.vehicle_part_lifecycle_events
from anon, authenticated;

grant select on table public.work_records to authenticated;
grant select on table public.work_record_tasks to authenticated;
grant select on table public.work_record_parts to authenticated;
grant select on table public.notes to authenticated;
grant select on table public.vehicle_part_lifecycle_events to authenticated;

create policy "Owners can read work records" on public.work_records
for select to authenticated using (
  exists (
    select 1 from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = work_records.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read work record tasks" on public.work_record_tasks
for select to authenticated using (
  exists (
    select 1 from public.work_records
    join public.vehicles on vehicles.id = work_records.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where work_records.id = work_record_tasks.work_record_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read work record parts" on public.work_record_parts
for select to authenticated using (
  exists (
    select 1 from public.work_records
    join public.vehicles on vehicles.id = work_records.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where work_records.id = work_record_parts.work_record_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read notes" on public.notes
for select to authenticated using (owner_id = (select auth.uid()));

create policy "Owners can read Part lifecycle events"
on public.vehicle_part_lifecycle_events
for select to authenticated using (
  exists (
    select 1 from public.vehicle_parts
    join public.vehicles on vehicles.id = vehicle_parts.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where vehicle_parts.id = vehicle_part_lifecycle_events.vehicle_part_id
      and garages.owner_id = (select auth.uid())
  )
);

alter table public.attachments
add column entity_type text,
add column entity_id uuid;

update public.attachments set
  entity_type = case when issue_id is null then 'inbox_item' else 'issue' end,
  entity_id = coalesce(issue_id, inbox_item_id);

do $$
declare attachment_check record;
begin
  for attachment_check in
    select conname
    from pg_constraint
    where conrelid = 'public.attachments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%attachment_type%'
      and pg_get_constraintdef(oid) like '%photo%'
      and pg_get_constraintdef(oid) like '%audio%'
  loop
    execute format(
      'alter table public.attachments drop constraint %I',
      attachment_check.conname
    );
  end loop;
end;
$$;

alter table public.attachments
alter column entity_type set not null,
alter column entity_id set not null,
alter column inbox_item_id drop not null,
drop constraint attachments_inbox_item_id_fkey,
add constraint attachments_inbox_item_id_fkey
  foreign key (inbox_item_id) references public.inbox_items (id)
  on delete set null,
add constraint attachments_attachment_type_check check (
  attachment_type in ('photo', 'audio', 'document', 'receipt', 'other')
),
add constraint attachments_mime_type_check check (
  (attachment_type = 'photo' and mime_type like 'image/%')
  or (attachment_type = 'audio' and mime_type like 'audio/%')
  or attachment_type in ('document', 'receipt', 'other')
),
add constraint attachments_entity_type_check check (
  entity_type in (
    'inbox_item', 'issue', 'task', 'work_plan',
    'work_record', 'vehicle', 'vehicle_part'
  )
);

create index attachments_entity_idx
on public.attachments (entity_type, entity_id, created_at, id);

create function private.assert_history_entity_owner(
  requested_entity_type text,
  requested_entity_id uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare owned_vehicle_id uuid;
declare entity_found boolean := false;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;

  case requested_entity_type
    when 'inbox_item' then
      select inbox_items.vehicle_id, true
      into owned_vehicle_id, entity_found
      from public.inbox_items
      join public.garages on garages.id = inbox_items.garage_id
      where inbox_items.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    when 'issue' then
      select issues.vehicle_id, true into owned_vehicle_id, entity_found
      from public.issues
      join public.vehicles on vehicles.id = issues.vehicle_id
      join public.garages on garages.id = vehicles.garage_id
      where issues.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    when 'task' then
      select tasks.vehicle_id, true into owned_vehicle_id, entity_found
      from public.tasks
      join public.vehicles on vehicles.id = tasks.vehicle_id
      join public.garages on garages.id = vehicles.garage_id
      where tasks.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    when 'work_plan' then
      select work_plans.vehicle_id, true into owned_vehicle_id, entity_found
      from public.work_plans
      join public.vehicles on vehicles.id = work_plans.vehicle_id
      join public.garages on garages.id = vehicles.garage_id
      where work_plans.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    when 'work_record' then
      select work_records.vehicle_id, true into owned_vehicle_id, entity_found
      from public.work_records
      join public.vehicles on vehicles.id = work_records.vehicle_id
      join public.garages on garages.id = vehicles.garage_id
      where work_records.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    when 'vehicle' then
      select vehicles.id, true into owned_vehicle_id, entity_found
      from public.vehicles
      join public.garages on garages.id = vehicles.garage_id
      where vehicles.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    when 'vehicle_part' then
      select vehicle_parts.vehicle_id, true into owned_vehicle_id, entity_found
      from public.vehicle_parts
      join public.vehicles on vehicles.id = vehicle_parts.vehicle_id
      join public.garages on garages.id = vehicles.garage_id
      where vehicle_parts.id = requested_entity_id
        and garages.owner_id = (select auth.uid());
    else
      raise check_violation using message = 'Unsupported history entity type.';
  end case;

  if not entity_found then
    raise no_data_found using message = 'History entity not found.';
  end if;
  return owned_vehicle_id;
end;
$$;

revoke all on function private.assert_history_entity_owner(text, uuid)
from public;

create or replace function public.register_inbox_attachment(
  requested_attachment_id uuid,
  requested_inbox_item_id uuid,
  requested_attachment_type text,
  requested_storage_path text,
  requested_mime_type text,
  requested_size_bytes bigint default null
)
returns public.attachments
language plpgsql security definer set search_path = ''
as $$
declare owned_item public.inbox_items;
declare registered_attachment public.attachments;
begin
  owned_item := private.assert_inbox_item_owner(requested_inbox_item_id);
  if not requested_attachment_id = any(owned_item.attachment_ids) then
    raise check_violation using message = 'Attachment is not referenced by this Inbox item.';
  end if;
  if requested_attachment_type not in ('photo', 'audio') then
    raise check_violation using message = 'Invalid attachment type.';
  end if;
  if requested_mime_type is null or not (
    (requested_attachment_type = 'photo' and requested_mime_type like 'image/%')
    or (requested_attachment_type = 'audio' and requested_mime_type like 'audio/%')
  ) then
    raise check_violation using message = 'Attachment MIME type does not match its type.';
  end if;
  if requested_size_bytes is not null
    and requested_size_bytes not between 0 and 20971520 then
    raise check_violation using message = 'Attachment exceeds the 20 MB limit.';
  end if;
  if requested_storage_path not like (
    (select auth.uid())::text || '/' || requested_attachment_id::text || '/%'
  ) or requested_storage_path like '%..%' then
    raise insufficient_privilege using message = 'Invalid attachment storage path.';
  end if;

  select attachments.* into registered_attachment
  from public.attachments
  where attachments.id = requested_attachment_id
    and attachments.owner_id = (select auth.uid());
  if registered_attachment.id is not null then
    return registered_attachment;
  end if;

  insert into public.attachments (
    id, owner_id, inbox_item_id, vehicle_id, entity_type, entity_id,
    attachment_type, storage_path, mime_type, size_bytes
  ) values (
    requested_attachment_id, (select auth.uid()), requested_inbox_item_id,
    owned_item.vehicle_id, 'inbox_item', requested_inbox_item_id,
    requested_attachment_type, requested_storage_path,
    requested_mime_type, requested_size_bytes
  ) returning * into registered_attachment;
  return registered_attachment;
end;
$$;

create function public.link_attachment_to_entity(
  requested_attachment_id uuid,
  requested_entity_type text,
  requested_entity_id uuid
)
returns public.attachments
language plpgsql security definer set search_path = ''
as $$
declare owned_attachment public.attachments;
declare target_vehicle_id uuid;
begin
  target_vehicle_id := private.assert_history_entity_owner(
    requested_entity_type,
    requested_entity_id
  );
  select * into owned_attachment from public.attachments
  where id = requested_attachment_id
    and owner_id = (select auth.uid());
  if owned_attachment.id is null then
    raise no_data_found using message = 'Attachment not found.';
  end if;
  if owned_attachment.vehicle_id is not null
    and target_vehicle_id is not null
    and owned_attachment.vehicle_id <> target_vehicle_id then
    raise check_violation using message = 'Attachment and target vehicles must match.';
  end if;
  update public.attachments set
    entity_type = requested_entity_type,
    entity_id = requested_entity_id,
    vehicle_id = coalesce(vehicle_id, target_vehicle_id)
  where id = requested_attachment_id
  returning * into owned_attachment;
  return owned_attachment;
end;
$$;

create function private.sync_attachment_issue_entity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.issue_id is not null
    and new.issue_id is distinct from old.issue_id then
    new.entity_type := 'issue';
    new.entity_id := new.issue_id;
  end if;
  return new;
end;
$$;

create trigger attachments_sync_issue_entity
before update of issue_id on public.attachments
for each row execute function private.sync_attachment_issue_entity();

revoke all on function private.sync_attachment_issue_entity() from public;
revoke all on function public.link_attachment_to_entity(uuid, text, uuid)
from public;
grant execute on function public.link_attachment_to_entity(uuid, text, uuid)
to authenticated;

create function public.create_entity_note(
  requested_entity_type text,
  requested_entity_id uuid,
  note_body text default null,
  requested_audio_attachment_id uuid default null
)
returns public.notes language plpgsql security definer set search_path = ''
as $$
declare target_vehicle_id uuid;
declare owned_audio public.attachments;
declare created_note public.notes;
begin
  target_vehicle_id := private.assert_history_entity_owner(
    requested_entity_type,
    requested_entity_id
  );
  if nullif(trim(note_body), '') is null
    and requested_audio_attachment_id is null then
    raise check_violation using message = 'Add note text or an audio attachment.';
  end if;
  if requested_audio_attachment_id is not null then
    select * into owned_audio from public.attachments
    where id = requested_audio_attachment_id
      and owner_id = (select auth.uid())
      and attachment_type = 'audio';
    if owned_audio.id is null then
      raise no_data_found using message = 'Audio attachment not found.';
    end if;
    perform public.link_attachment_to_entity(
      requested_audio_attachment_id,
      requested_entity_type,
      requested_entity_id
    );
  end if;
  insert into public.notes (
    owner_id, vehicle_id, entity_type, entity_id, body, audio_attachment_id
  ) values (
    (select auth.uid()), target_vehicle_id,
    requested_entity_type, requested_entity_id,
    nullif(trim(note_body), ''), requested_audio_attachment_id
  ) returning * into created_note;
  return created_note;
end;
$$;

create function public.get_entity_notes(
  requested_entity_type text,
  requested_entity_id uuid
)
returns setof public.notes
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_history_entity_owner(
    requested_entity_type,
    requested_entity_id
  );
  return query
  select * from public.notes
  where entity_type = requested_entity_type
    and entity_id = requested_entity_id
    and owner_id = (select auth.uid())
  order by created_at, id;
end;
$$;

create function public.get_work_records(
  requested_vehicle_id uuid default null
)
returns setof public.work_records
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  if requested_vehicle_id is not null then
    perform private.assert_vehicle_owner(requested_vehicle_id);
  end if;
  return query
  select work_records.* from public.work_records
  join public.vehicles on vehicles.id = work_records.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where garages.owner_id = (select auth.uid())
    and (
      requested_vehicle_id is null
      or work_records.vehicle_id = requested_vehicle_id
    )
  order by completed_at desc, id;
end;
$$;

create function public.get_work_record_detail(requested_work_record_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_record public.work_records;
begin
  perform private.assert_history_entity_owner(
    'work_record',
    requested_work_record_id
  );
  select * into owned_record from public.work_records
  where id = requested_work_record_id;
  return jsonb_build_object(
    'record', to_jsonb(owned_record),
    'tasks', coalesce((
      select jsonb_agg(to_jsonb(work_record_tasks) order by task_title, task_id)
      from public.work_record_tasks
      where work_record_id = requested_work_record_id
    ), '[]'::jsonb),
    'parts', coalesce((
      select jsonb_agg(to_jsonb(work_record_parts) order by part_name, vehicle_part_id)
      from public.work_record_parts
      where work_record_id = requested_work_record_id
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(to_jsonb(notes) order by created_at, id)
      from public.notes
      where entity_type = 'work_record'
        and entity_id = requested_work_record_id
        and owner_id = (select auth.uid())
    ), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(to_jsonb(attachments) order by created_at, id)
      from public.attachments
      where entity_type = 'work_record'
        and entity_id = requested_work_record_id
        and owner_id = (select auth.uid())
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.create_entity_note(text, uuid, text, uuid)
from public;
revoke all on function public.get_entity_notes(text, uuid) from public;
revoke all on function public.get_work_records(uuid) from public;
revoke all on function public.get_work_record_detail(uuid) from public;

grant execute on function public.create_entity_note(text, uuid, text, uuid)
to authenticated;
grant execute on function public.get_entity_notes(text, uuid)
to authenticated;
grant execute on function public.get_work_records(uuid) to authenticated;
grant execute on function public.get_work_record_detail(uuid)
to authenticated;

create function private.record_vehicle_part_lifecycle_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare event_mileage integer;
declare event_date date;
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select current_mileage into event_mileage
  from public.vehicles where id = new.vehicle_id;
  event_date := case new.status
    when 'ordered' then coalesce(new.order_date, current_date)
    when 'owned' then coalesce(new.received_date, current_date)
    when 'installed' then coalesce(new.installed_date, current_date)
    when 'removed' then coalesce(new.removed_date, current_date)
    else current_date
  end;
  insert into public.vehicle_part_lifecycle_events (
    vehicle_part_id, previous_status, status,
    occurred_at, occurred_on, mileage
  ) values (
    new.id,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status,
    coalesce(new.updated_at, now()),
    event_date,
    case when new.status = 'installed'
      then coalesce(new.installed_mileage, event_mileage)
      else event_mileage
    end
  );
  return new;
end;
$$;

create trigger vehicle_parts_record_lifecycle
after insert or update on public.vehicle_parts
for each row execute function private.record_vehicle_part_lifecycle_event();

revoke all on function private.record_vehicle_part_lifecycle_event()
from public;

insert into public.vehicle_part_lifecycle_events (
  vehicle_part_id, previous_status, status,
  occurred_at, occurred_on, mileage
)
select
  vehicle_parts.id,
  null,
  vehicle_parts.status,
  vehicle_parts.updated_at,
  case vehicle_parts.status
    when 'ordered' then coalesce(vehicle_parts.order_date, vehicle_parts.created_at::date)
    when 'owned' then coalesce(vehicle_parts.received_date, vehicle_parts.created_at::date)
    when 'installed' then coalesce(vehicle_parts.installed_date, vehicle_parts.created_at::date)
    when 'removed' then coalesce(vehicle_parts.removed_date, vehicle_parts.created_at::date)
    else vehicle_parts.created_at::date
  end,
  case when vehicle_parts.status = 'installed'
    then coalesce(vehicle_parts.installed_mileage, vehicles.current_mileage)
    else vehicles.current_mileage
  end
from public.vehicle_parts
join public.vehicles on vehicles.id = vehicle_parts.vehicle_id;
