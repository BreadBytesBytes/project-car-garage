create or replace function private.assert_history_entity_owner(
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

  if not coalesce(entity_found, false) then
    raise no_data_found using message = 'History entity not found.';
  end if;
  return owned_vehicle_id;
end;
$$;

create or replace function public.delete_vehicle(
  requested_vehicle_id uuid,
  confirmation text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if confirmation is distinct from 'DELETE' then
    raise check_violation using message = 'Permanent deletion requires confirmation.';
  end if;

  perform private.assert_vehicle_owner(requested_vehicle_id);

  delete from public.notes
  where vehicle_id = requested_vehicle_id;

  delete from public.work_records
  where vehicle_id = requested_vehicle_id;

  delete from public.vehicles
  where id = requested_vehicle_id;
end;
$$;
