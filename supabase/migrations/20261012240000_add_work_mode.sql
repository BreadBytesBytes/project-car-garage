alter table public.work_plans
add column session_started_at timestamptz,
add column session_ended_at timestamptz,
add column last_session_outcome text check (
  last_session_outcome is null or last_session_outcome in ('partial', 'blocked')
);

create function public.start_work_plan_session(requested_work_plan_id uuid)
returns public.work_plans language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);
  if owned_plan.status = 'completed' then
    raise check_violation using message = 'A completed Work Plan cannot be started again.';
  end if;
  if owned_plan.status = 'in_progress' then
    return owned_plan;
  end if;
  update public.work_plans set
    status = 'in_progress',
    session_started_at = now(),
    session_ended_at = null,
    last_session_outcome = null
  where id = requested_work_plan_id returning * into owned_plan;
  return owned_plan;
end;
$$;

create function public.finish_work_plan_session(
  requested_work_plan_id uuid,
  session_outcome text
)
returns public.work_plans language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);
  if session_outcome is null or session_outcome not in ('partial', 'blocked') then
    raise check_violation using message = 'Session outcome must be partial or blocked.';
  end if;
  if owned_plan.status <> 'in_progress' then
    raise check_violation using message = 'Only an active Work Plan session can be ended.';
  end if;
  update public.work_plans set
    status = 'planned',
    session_ended_at = now(),
    last_session_outcome = session_outcome
  where id = requested_work_plan_id returning * into owned_plan;
  return owned_plan;
end;
$$;

create or replace function public.set_work_plan_status(
  requested_work_plan_id uuid,
  requested_status text
)
returns public.work_plans language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);
  if requested_status not in ('draft', 'planned') then
    raise check_violation using message = 'Work Mode controls active and completed states.';
  end if;
  if owned_plan.status = 'in_progress' then
    raise check_violation using message = 'End the active garage session from Work Mode.';
  end if;
  update public.work_plans set status = requested_status
  where id = requested_work_plan_id returning * into owned_plan;
  return owned_plan;
end;
$$;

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
  owned_plan public.work_plans;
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

  if context_work_plan_id is not null then
    owned_plan := private.assert_work_plan_owner(context_work_plan_id);
    if context_vehicle_id is not null and owned_plan.vehicle_id <> context_vehicle_id then
      raise check_violation using message = 'Work Plan does not belong to the selected Vehicle.';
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
    select 1 from public.attachments
    where attachments.id = any(capture_attachment_ids)
      and attachments.owner_id <> (select auth.uid())
  ) then
    raise insufficient_privilege using message = 'Attachment belongs to another user.';
  end if;
  if exists (
    select 1 from public.attachments
    where attachments.id = any(capture_attachment_ids)
  ) then
    raise unique_violation using message = 'Attachment is already assigned to an Inbox item.';
  end if;

  insert into public.inbox_items (
    garage_id, vehicle_id, event_id, work_plan_id, raw_text,
    attachment_ids, saved_url
  ) values (
    owned_garage_id, context_vehicle_id, context_event_id,
    context_work_plan_id, nullif(trim(capture_raw_text), ''),
    coalesce(capture_attachment_ids, '{}'::uuid[]),
    nullif(trim(capture_saved_url), '')
  ) returning * into created_item;

  return created_item;
end;
$$;

revoke all on function public.start_work_plan_session(uuid) from public;
revoke all on function public.finish_work_plan_session(uuid, text) from public;
grant execute on function public.start_work_plan_session(uuid) to authenticated;
grant execute on function public.finish_work_plan_session(uuid, text) to authenticated;
