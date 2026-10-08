insert into storage.buckets (id, name, public, file_size_limit)
values ('garage-media', 'garage-media', false, 20971520)
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit;

create table public.attachments (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  inbox_item_id uuid not null references public.inbox_items (id) on delete cascade,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  attachment_type text not null check (attachment_type in ('photo', 'audio')),
  storage_path text not null unique check (length(trim(storage_path)) between 1 and 1024),
  mime_type text not null check (
    (attachment_type = 'photo' and mime_type like 'image/%')
    or (attachment_type = 'audio' and mime_type like 'audio/%')
  ),
  size_bytes bigint check (size_bytes is null or size_bytes between 0 and 20971520),
  created_at timestamptz not null default now()
);

create index attachments_inbox_item_id_idx
on public.attachments (inbox_item_id, created_at);

alter table public.attachments enable row level security;
revoke all on table public.attachments from anon, authenticated;
grant select on table public.attachments to authenticated;

create policy "Owners can read attachments"
on public.attachments
for select
to authenticated
using (owner_id = (select auth.uid()));

create policy "Owners can upload garage media"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'garage-media'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "Owners can read garage media"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'garage-media'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "Owners can replace garage media"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'garage-media'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'garage-media'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create policy "Owners can delete garage media"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'garage-media'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

create function public.register_inbox_attachment(
  requested_attachment_id uuid,
  requested_inbox_item_id uuid,
  requested_attachment_type text,
  requested_storage_path text,
  requested_mime_type text,
  requested_size_bytes bigint default null
)
returns public.attachments
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned_item public.inbox_items;
  registered_attachment public.attachments;
begin
  owned_item := private.assert_inbox_item_owner(requested_inbox_item_id);

  if not requested_attachment_id = any(owned_item.attachment_ids) then
    raise check_violation using message = 'Attachment is not referenced by this Inbox item.';
  end if;
  if requested_attachment_type not in ('photo', 'audio') then
    raise check_violation using message = 'Invalid attachment type.';
  end if;
  if requested_mime_type is null
    or not (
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
    id,
    owner_id,
    inbox_item_id,
    vehicle_id,
    attachment_type,
    storage_path,
    mime_type,
    size_bytes
  ) values (
    requested_attachment_id,
    (select auth.uid()),
    requested_inbox_item_id,
    owned_item.vehicle_id,
    requested_attachment_type,
    requested_storage_path,
    requested_mime_type,
    requested_size_bytes
  ) returning * into registered_attachment;

  return registered_attachment;
end;
$$;

revoke all on function public.register_inbox_attachment(uuid, uuid, text, text, text, bigint) from public;
grant execute on function public.register_inbox_attachment(uuid, uuid, text, text, text, bigint) to authenticated;

create or replace function public.capture_inbox_item(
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
  if exists (
    select 1
    from public.attachments
    where attachments.id = any(capture_attachment_ids)
      and attachments.owner_id <> (select auth.uid())
  ) then
    raise insufficient_privilege using message = 'Attachment belongs to another user.';
  end if;
  if exists (
    select 1
    from public.attachments
    where attachments.id = any(capture_attachment_ids)
  ) then
    raise unique_violation using message = 'Attachment is already assigned to an Inbox item.';
  end if;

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
