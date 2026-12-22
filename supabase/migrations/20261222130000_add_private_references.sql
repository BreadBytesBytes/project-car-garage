create table public.private_references (
 id uuid primary key, garage_id uuid not null references public.garages(id) on delete cascade,
 vehicle_id uuid references public.vehicles(id) on delete set null, task_id uuid references public.tasks(id) on delete set null,
 source_inbox_item_id uuid unique references public.inbox_items(id) on delete set null,
 title text not null check(length(trim(title)) between 1 and 200),
 url text check(length(url)<=2048 and url ~ '^https?://[^[:space:]]+$'),
 notes text check(length(notes)<=10000), kind text not null default 'other' check(kind in ('forum','product','video','technical','other')),
 revision integer not null default 1 check(revision>0), archived_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index private_references_garage_idx on public.private_references(garage_id,created_at desc);
create index private_references_vehicle_idx on public.private_references(vehicle_id);
create index private_references_task_idx on public.private_references(task_id);
alter table public.private_references enable row level security;
revoke all on public.private_references from anon,authenticated;
grant select on public.private_references to authenticated;
create policy reference_owner_read on public.private_references for select to authenticated using(exists(select 1 from public.garages g where g.id=garage_id and g.owner_id=(select auth.uid())));
create trigger reference_updated before update on public.private_references for each row execute function private.set_updated_at();

-- Preserve legacy Research captures as private references; never publish them.
insert into public.private_references(id,garage_id,vehicle_id,source_inbox_item_id,title,url,notes,created_at,updated_at)
select id,garage_id,vehicle_id,id,left(coalesce(nullif(trim(raw_text),''),saved_url,'Research capture'),200),saved_url,raw_text,created_at,updated_at
from public.inbox_items where status='processed' and processed_destination_type='research';

create function public.save_private_reference(
 requested_reference_id uuid, reference_title text, reference_url text default null, reference_notes text default null,
 reference_kind text default 'other', context_vehicle_id uuid default null, context_task_id uuid default null,
 source_inbox_id uuid default null, expected_revision integer default null
)
returns public.private_references language plpgsql security definer set search_path='' as $$
declare garage uuid; r public.private_references; capture public.inbox_items; t public.tasks; vehicle uuid:=context_vehicle_id;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 select id into garage from public.garages where owner_id=(select auth.uid());
 if garage is null then raise no_data_found; end if;
 perform pg_advisory_xact_lock(hashtextextended(garage::text,1));
 if context_task_id is not null then t:=private.assert_task_owner(context_task_id); vehicle:=coalesce(vehicle,t.vehicle_id); if vehicle<>t.vehicle_id then raise check_violation; end if; end if;
 if source_inbox_id is not null then
  capture:=private.assert_inbox_item_owner(source_inbox_id);
  select * into capture from public.inbox_items where id=capture.id for update;
  if requested_reference_id is distinct from source_inbox_id then raise check_violation using message='Keep the capture identity when saving Research.'; end if;
  vehicle:=coalesce(vehicle,capture.vehicle_id);
  if capture.vehicle_id is not null and vehicle<>capture.vehicle_id then raise check_violation; end if;
  if capture.status<>'active' and not(capture.status='processed' and capture.processed_destination_type='research') then raise check_violation; end if;
 end if;
 if vehicle is not null then perform private.assert_vehicle_owner(vehicle); end if;
 select * into r from public.private_references where id=requested_reference_id for update;
 if found then
  if r.garage_id<>garage then raise no_data_found; end if;
  if r.archived_at is not null then raise check_violation using message='Restore this reference before editing.'; end if;
  if row(r.title,r.url,r.notes,r.kind,r.vehicle_id,r.task_id,r.source_inbox_item_id) is not distinct from
    row(trim(reference_title),nullif(trim(reference_url),''),nullif(trim(reference_notes),''),reference_kind,vehicle,context_task_id,source_inbox_id) then return r; end if;
  if r.revision is distinct from expected_revision then raise exception using errcode='P0001',message='Reference changed. Reload before editing.'; end if;
  if r.source_inbox_item_id is distinct from source_inbox_id then raise check_violation using message='Keep original capture provenance.'; end if;
  update public.private_references set title=trim(reference_title),url=nullif(trim(reference_url),''),notes=nullif(trim(reference_notes),''),kind=reference_kind,
   vehicle_id=vehicle,task_id=context_task_id,revision=revision+1 where id=r.id returning * into r;
 else
  if expected_revision is not null then raise no_data_found; end if;
  insert into public.private_references(id,garage_id,vehicle_id,task_id,source_inbox_item_id,title,url,notes,kind)
  values(requested_reference_id,garage,vehicle,context_task_id,source_inbox_id,trim(reference_title),nullif(trim(reference_url),''),nullif(trim(reference_notes),''),reference_kind) returning * into r;
 end if;
 if source_inbox_id is not null then update public.inbox_items set status='processed',processed_destination_type='research',processed_at=coalesce(processed_at,now()) where id=source_inbox_id; end if;
 return r;
end;
$$;
create function public.get_private_references(requested_vehicle_id uuid default null,requested_task_id uuid default null,include_archived boolean default false,search_text text default '')
returns setof public.private_references language plpgsql stable security definer set search_path='' as $$
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if requested_vehicle_id is not null then perform private.assert_vehicle_owner(requested_vehicle_id); end if;
 if requested_task_id is not null then perform private.assert_task_owner(requested_task_id); end if;
 if search_text is null or length(search_text)>200 then raise check_violation; end if;
 return query select r.* from public.private_references r join public.garages g on g.id=r.garage_id where g.owner_id=(select auth.uid())
 and (requested_vehicle_id is null or r.vehicle_id=requested_vehicle_id) and (requested_task_id is null or r.task_id=requested_task_id)
 and (include_archived or r.archived_at is null)
 and (trim(search_text)='' or to_tsvector('pg_catalog.english',r.title||' '||coalesce(r.notes,'')||' '||coalesce(r.url,'')) @@ websearch_to_tsquery('pg_catalog.english',search_text) or strpos(lower(r.title||' '||coalesce(r.notes,'')||' '||coalesce(r.url,'')),lower(trim(search_text)))>0)
 order by r.created_at desc,r.id;
end;
$$;
create function public.get_private_reference(requested_reference_id uuid)
returns public.private_references language plpgsql stable security definer set search_path='' as $$
declare r public.private_references;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 select r0.* into r from public.private_references r0 join public.garages g on g.id=r0.garage_id where r0.id=requested_reference_id and g.owner_id=(select auth.uid());
 if not found then raise no_data_found; end if; return r;
end;
$$;
create function public.set_private_reference_archived(requested_reference_id uuid,archive_reference boolean)
returns public.private_references language plpgsql security definer set search_path='' as $$
declare r public.private_references;
begin
 r:=public.get_private_reference(requested_reference_id);
 if archive_reference is null then raise check_violation; end if;
 update public.private_references set archived_at=case when archive_reference then coalesce(archived_at,now()) else null end,
 revision=revision+1 where id=r.id returning * into r; return r;
end;
$$;
create or replace function public.process_inbox_item(requested_inbox_item_id uuid,destination_type text)
returns public.inbox_items language plpgsql security definer set search_path='' as $$
declare i public.inbox_items;
begin
 i:=private.assert_inbox_item_owner(requested_inbox_item_id);
 if i.status<>'active' or destination_type is null or destination_type not in ('issue','task','part','research','note') then raise check_violation; end if;
 if destination_type='research' then
  perform public.save_private_reference(i.id,left(coalesce(nullif(trim(i.raw_text),''),i.saved_url,'Research capture'),200),i.saved_url,i.raw_text,'other',i.vehicle_id,null,i.id);
  select * into i from public.inbox_items where id=i.id;
 else
  update public.inbox_items set status='processed',processed_destination_type=destination_type,processed_at=now() where id=i.id returning * into i;
 end if;
 return i;
end;
$$;
revoke all on function public.save_private_reference(uuid,text,text,text,text,uuid,uuid,uuid,integer),public.get_private_references(uuid,uuid,boolean,text),public.get_private_reference(uuid),public.set_private_reference_archived(uuid,boolean) from public,anon,authenticated;
grant execute on function public.save_private_reference(uuid,text,text,text,text,uuid,uuid,uuid,integer),public.get_private_references(uuid,uuid,boolean,text),public.get_private_reference(uuid),public.set_private_reference_archived(uuid,boolean) to authenticated;
