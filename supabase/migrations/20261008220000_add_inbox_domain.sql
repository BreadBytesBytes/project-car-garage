create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  garage_id uuid not null references public.garages (id) on delete cascade,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  event_id uuid,
  work_plan_id uuid,
  raw_text text check (
    raw_text is null or length(trim(raw_text)) between 1 and 10000
  ),
  attachment_ids uuid[] not null default '{}'::uuid[] check (
    array_position(attachment_ids, null) is null
  ),
  saved_url text check (
    saved_url is null
    or (
      length(trim(saved_url)) between 1 and 2048
      and saved_url ~* '^https?://'
    )
  ),
  suggested_type text check (
    suggested_type in ('issue', 'task', 'part', 'research', 'note')
  ),
  suggested_component_area text check (
    suggested_component_area is null
    or length(trim(suggested_component_area)) between 1 and 100
  ),
  classification_confidence numeric(4, 3) check (
    classification_confidence between 0 and 1
  ),
  classification_method text not null default 'none' check (
    classification_method in ('none', 'rules', 'ai')
  ),
  status text not null default 'active' check (
    status in ('active', 'processed', 'dismissed')
  ),
  processed_destination_type text check (
    processed_destination_type in ('issue', 'task', 'part', 'research', 'note')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_at timestamptz,
  check (
    raw_text is not null
    or saved_url is not null
    or cardinality(attachment_ids) > 0
  ),
  check (
    (status = 'active' and processed_at is null and processed_destination_type is null)
    or (status = 'processed' and processed_at is not null and processed_destination_type is not null)
    or (status = 'dismissed' and processed_at is not null and processed_destination_type is null)
  )
);

create index inbox_items_active_garage_idx
on public.inbox_items (garage_id, created_at desc)
where status = 'active';

create index inbox_items_vehicle_id_idx
on public.inbox_items (vehicle_id)
where vehicle_id is not null;

create trigger inbox_items_set_updated_at
before update on public.inbox_items
for each row execute function private.set_updated_at();

alter table public.inbox_items enable row level security;
revoke all on table public.inbox_items from anon, authenticated;
grant select on table public.inbox_items to authenticated;

create policy "Owners can read inbox items"
on public.inbox_items
for select
to authenticated
using (
  exists (
    select 1
    from public.garages
    where garages.id = inbox_items.garage_id
      and garages.owner_id = (select auth.uid())
  )
);

create function private.assert_inbox_item_owner(requested_inbox_item_id uuid)
returns public.inbox_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned_item public.inbox_items;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;

  select inbox_items.* into owned_item
  from public.inbox_items
  join public.garages on garages.id = inbox_items.garage_id
  where inbox_items.id = requested_inbox_item_id
    and garages.owner_id = (select auth.uid());

  if owned_item.id is null then
    raise no_data_found using message = 'Inbox item not found.';
  end if;

  return owned_item;
end;
$$;

revoke all on function private.assert_inbox_item_owner(uuid) from public;

create function public.capture_inbox_item(
  capture_raw_text text default null,
  context_vehicle_id uuid default null,
  context_event_id uuid default null,
  context_work_plan_id uuid default null,
  capture_saved_url text default null,
  capture_attachment_ids uuid[] default '{}'::uuid[]
)
returns public.inbox_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned_garage_id uuid;
  owned_vehicle public.vehicles;
  created_item public.inbox_items;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;

  select garages.id into owned_garage_id
  from public.garages
  where garages.owner_id = (select auth.uid())
    and garages.archived_at is null;

  if owned_garage_id is null then
    raise no_data_found using message = 'Active garage not found.';
  end if;

  if context_vehicle_id is not null then
    owned_vehicle := private.assert_vehicle_owner(context_vehicle_id);
    if owned_vehicle.garage_id <> owned_garage_id then
      raise insufficient_privilege using message = 'Vehicle belongs to another garage.';
    end if;
  end if;

  if nullif(trim(capture_raw_text), '') is null
    and nullif(trim(capture_saved_url), '') is null
    and coalesce(cardinality(capture_attachment_ids), 0) = 0 then
    raise check_violation using message = 'Add text, a URL, or an attachment.';
  end if;
  if capture_saved_url is not null
    and trim(capture_saved_url) !~* '^https?://' then
    raise check_violation using message = 'Saved URL must use HTTP or HTTPS.';
  end if;
  if array_position(capture_attachment_ids, null) is not null then
    raise check_violation using message = 'Attachment IDs cannot be null.';
  end if;

  -- ponytail: validate these IDs against owner-scoped tables when those tables exist.
  insert into public.inbox_items (
    garage_id,
    vehicle_id,
    event_id,
    work_plan_id,
    raw_text,
    attachment_ids,
    saved_url
  ) values (
    owned_garage_id,
    context_vehicle_id,
    context_event_id,
    context_work_plan_id,
    nullif(trim(capture_raw_text), ''),
    coalesce(capture_attachment_ids, '{}'::uuid[]),
    nullif(trim(capture_saved_url), '')
  ) returning * into created_item;

  return created_item;
end;
$$;

create function public.get_inbox_items(include_completed boolean default false)
returns setof public.inbox_items
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;

  return query
  select inbox_items.*
  from public.inbox_items
  join public.garages on garages.id = inbox_items.garage_id
  where garages.owner_id = (select auth.uid())
    and (include_completed or inbox_items.status = 'active')
  order by inbox_items.created_at desc, inbox_items.id;
end;
$$;

create function public.process_inbox_item(
  requested_inbox_item_id uuid,
  destination_type text
)
returns public.inbox_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned_item public.inbox_items;
begin
  owned_item := private.assert_inbox_item_owner(requested_inbox_item_id);

  if owned_item.status <> 'active' then
    raise check_violation using message = 'Only active Inbox items can be processed.';
  end if;
  if destination_type not in ('issue', 'task', 'part', 'research', 'note') then
    raise check_violation using message = 'Invalid Inbox destination.';
  end if;

  update public.inbox_items
  set
    status = 'processed',
    processed_destination_type = destination_type,
    processed_at = now()
  where id = requested_inbox_item_id
  returning * into owned_item;

  return owned_item;
end;
$$;

create function public.dismiss_inbox_item(requested_inbox_item_id uuid)
returns public.inbox_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned_item public.inbox_items;
begin
  owned_item := private.assert_inbox_item_owner(requested_inbox_item_id);

  if owned_item.status <> 'active' then
    raise check_violation using message = 'Only active Inbox items can be dismissed.';
  end if;

  update public.inbox_items
  set
    status = 'dismissed',
    processed_at = now()
  where id = requested_inbox_item_id
  returning * into owned_item;

  return owned_item;
end;
$$;

revoke all on function public.capture_inbox_item(text, uuid, uuid, uuid, text, uuid[]) from public;
revoke all on function public.get_inbox_items(boolean) from public;
revoke all on function public.process_inbox_item(uuid, text) from public;
revoke all on function public.dismiss_inbox_item(uuid) from public;

grant execute on function public.capture_inbox_item(text, uuid, uuid, uuid, text, uuid[]) to authenticated;
grant execute on function public.get_inbox_items(boolean) to authenticated;
grant execute on function public.process_inbox_item(uuid, text) to authenticated;
grant execute on function public.dismiss_inbox_item(uuid) to authenticated;
