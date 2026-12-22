create function private.link_uploaded_capture_media()
returns trigger language plpgsql security definer set search_path = '' as $$
declare capture_plan_id uuid;
declare capture_issue_id uuid;
declare completed_record public.work_records;
begin
  if new.inbox_item_id is null then return new; end if;
  select i.work_plan_id into capture_plan_id
  from public.inbox_items i join public.garages g on g.id = i.garage_id
  where i.id = new.inbox_item_id and g.owner_id = new.owner_id
  for update of i;
  if not found then
    raise insufficient_privilege using message = 'Attachment capture must belong to its owner.';
  end if;
  if capture_plan_id is not null then
    -- Use completion's lock so an upload cannot miss a concurrently created record.
    perform pg_advisory_xact_lock(hashtextextended(capture_plan_id::text, 0));
    select * into completed_record from public.work_records
    where work_plan_id = capture_plan_id;
  end if;
  select id into capture_issue_id from public.issues
  where source_inbox_item_id = new.inbox_item_id;
  new.issue_id := coalesce(new.issue_id, capture_issue_id);
  if completed_record.id is not null then
    new.entity_type := 'work_record';
    new.entity_id := completed_record.id;
    new.vehicle_id := completed_record.vehicle_id;
  elsif capture_issue_id is not null then
    new.entity_type := 'issue';
    new.entity_id := capture_issue_id;
  end if;
  return new;
end;
$$;
revoke all on function private.link_uploaded_capture_media() from public;
create trigger attachments_link_capture_media
before insert on public.attachments
for each row execute function private.link_uploaded_capture_media();

create or replace function private.sync_attachment_issue_entity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.issue_id is not null and new.issue_id is distinct from old.issue_id
    and new.entity_type <> 'work_record' then
    new.entity_type := 'issue';
    new.entity_id := new.issue_id;
  end if;
  return new;
end;
$$;

-- Repair already uploaded session media while retaining the original capture/Issue IDs.
update public.attachments a set
  entity_type = 'work_record', entity_id = r.id, vehicle_id = r.vehicle_id
from public.inbox_items i
join public.work_records r on r.work_plan_id = i.work_plan_id
join public.vehicles v on v.id = r.vehicle_id
join public.garages g on g.id = v.garage_id
where a.inbox_item_id = i.id and a.owner_id = g.owner_id
  and a.entity_type in ('inbox_item', 'issue');
