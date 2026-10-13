alter table public.work_records
add column completion_request_id uuid;

create unique index work_records_completion_request_idx
on public.work_records (completion_request_id)
where completion_request_id is not null;

create unique index work_records_work_plan_unique_idx
on public.work_records (work_plan_id)
where work_plan_id is not null;

create or replace function public.get_work_plan_detail(requested_work_plan_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);
  return jsonb_build_object(
    'plan', to_jsonb(owned_plan),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
      'task', to_jsonb(tasks), 'sequence', work_plan_tasks.sequence
    ) order by work_plan_tasks.sequence)
      from public.work_plan_tasks join public.tasks on tasks.id = work_plan_tasks.task_id
      where work_plan_tasks.work_plan_id = requested_work_plan_id), '[]'::jsonb),
    'checklist', coalesce((select jsonb_agg(to_jsonb(work_plan_checklist_items)
      order by sequence, id) from public.work_plan_checklist_items
      where work_plan_id = requested_work_plan_id), '[]'::jsonb),
    'installable_parts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'vehicle_part_id', candidates.vehicle_part_id,
        'part_name', candidates.part_name,
        'task_ids', candidates.task_ids
      ) order by candidates.part_name, candidates.vehicle_part_id)
      from (
        select vehicle_parts.id vehicle_part_id, parts.name part_name,
          jsonb_agg(task_part_requirements.task_id order by task_part_requirements.task_id) task_ids
        from public.work_plan_tasks
        join public.task_part_requirements
          on task_part_requirements.task_id = work_plan_tasks.task_id
        join public.vehicle_parts
          on vehicle_parts.id = task_part_requirements.part_id
        join public.parts on parts.id = vehicle_parts.part_id
        where work_plan_tasks.work_plan_id = requested_work_plan_id
          and vehicle_parts.status = 'owned'
        group by vehicle_parts.id, parts.name
      ) candidates
    ), '[]'::jsonb)
  );
end;
$$;

create function public.complete_work_plan(
  requested_work_plan_id uuid,
  requested_completion_id uuid,
  completed_task_ids uuid[],
  installed_vehicle_part_ids uuid[] default '{}'::uuid[],
  completion_mileage integer default null,
  completion_notes text default null,
  completion_actual_duration_minutes integer default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
declare owned_vehicle public.vehicles;
declare created_record public.work_records;
declare completed_at_value timestamptz := clock_timestamp();
declare effective_mileage integer;
declare dependent_task_id uuid;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);
  perform pg_advisory_xact_lock(hashtextextended(requested_work_plan_id::text, 0));

  select work_records.* into created_record
  from public.work_records
  join public.vehicles on vehicles.id = work_records.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where garages.owner_id = (select auth.uid())
    and (
      work_records.completion_request_id = requested_completion_id
      or work_records.work_plan_id = requested_work_plan_id
    )
  order by (work_records.completion_request_id = requested_completion_id) desc
  limit 1;
  if created_record.id is not null then
    if created_record.work_plan_id <> requested_work_plan_id then
      raise unique_violation using message = 'Completion request was already used.';
    end if;
    return public.get_work_record_detail(created_record.id);
  end if;

  if requested_completion_id is null then
    raise not_null_violation using message = 'Completion request ID is required.';
  end if;
  if owned_plan.status <> 'in_progress' then
    raise check_violation using message = 'Only an active Work Plan can be completed.';
  end if;
  if completed_task_ids is null
    or cardinality(completed_task_ids) not between 1 and 50
    or array_position(completed_task_ids, null) is not null
    or (select count(distinct id) from unnest(completed_task_ids) ids(id))
      <> cardinality(completed_task_ids) then
    raise check_violation using message = 'Choose one or more unique completed Tasks.';
  end if;
  if installed_vehicle_part_ids is null
    or cardinality(installed_vehicle_part_ids) > 100
    or array_position(installed_vehicle_part_ids, null) is not null
    or (select count(distinct id) from unnest(installed_vehicle_part_ids) ids(id))
      <> cardinality(installed_vehicle_part_ids) then
    raise check_violation using message = 'Installed Parts must be unique.';
  end if;
  if completion_mileage is not null and completion_mileage < 0 then
    raise check_violation using message = 'Mileage cannot be negative.';
  end if;
  if completion_actual_duration_minutes is not null
    and completion_actual_duration_minutes < 0 then
    raise check_violation using message = 'Actual duration cannot be negative.';
  end if;
  if nullif(trim(completion_notes), '') is not null
    and length(trim(completion_notes)) > 10000 then
    raise check_violation using message = 'Completion notes are too long.';
  end if;
  if exists (
    select id from unnest(completed_task_ids) ids(id)
    except
    select tasks.id from public.work_plan_tasks
    join public.tasks on tasks.id = work_plan_tasks.task_id
    where work_plan_tasks.work_plan_id = requested_work_plan_id
      and tasks.vehicle_id = owned_plan.vehicle_id
      and tasks.status not in ('completed', 'canceled')
  ) then
    raise check_violation using message = 'Completed Tasks must be open Tasks in this Work Plan.';
  end if;
  if exists (
    select id from unnest(installed_vehicle_part_ids) ids(id)
    except
    select vehicle_parts.id
    from public.vehicle_parts
    join public.task_part_requirements
      on task_part_requirements.part_id = vehicle_parts.id
    where vehicle_parts.vehicle_id = owned_plan.vehicle_id
      and vehicle_parts.status = 'owned'
      and task_part_requirements.task_id = any(completed_task_ids)
  ) then
    raise check_violation using message = 'Installed Parts must be Owned and linked to a completed Task.';
  end if;

  select * into owned_vehicle from public.vehicles
  where id = owned_plan.vehicle_id;
  effective_mileage := coalesce(completion_mileage, owned_vehicle.current_mileage);
  if completion_mileage is not null
    and completion_mileage is distinct from owned_vehicle.current_mileage then
    perform public.update_vehicle_mileage(
      owned_plan.vehicle_id, completion_mileage, completed_at_value
    );
  end if;

  insert into public.work_records (
    vehicle_id, work_plan_id, completion_request_id, title, completed_at,
    mileage, notes, actual_duration_minutes
  ) values (
    owned_plan.vehicle_id, owned_plan.id, requested_completion_id,
    owned_plan.title, completed_at_value, effective_mileage,
    nullif(trim(completion_notes), ''), completion_actual_duration_minutes
  ) returning * into created_record;

  insert into public.work_record_tasks (work_record_id, task_id, task_title)
  select created_record.id, tasks.id, tasks.title
  from public.tasks where tasks.id = any(completed_task_ids);

  insert into public.work_record_parts (
    work_record_id, vehicle_part_id, part_name, action, occurred_on, mileage
  )
  select created_record.id, vehicle_parts.id, parts.name,
    'installed', completed_at_value::date, effective_mileage
  from public.vehicle_parts
  join public.parts on parts.id = vehicle_parts.part_id
  where vehicle_parts.id = any(installed_vehicle_part_ids);

  insert into public.notes (owner_id, vehicle_id, entity_type, entity_id, body)
  select (select auth.uid()), owned_plan.vehicle_id,
    'work_record', created_record.id, inbox_items.raw_text
  from public.inbox_items
  where inbox_items.work_plan_id = requested_work_plan_id
    and inbox_items.raw_text is not null;

  update public.attachments set
    entity_type = 'work_record', entity_id = created_record.id,
    vehicle_id = owned_plan.vehicle_id
  where owner_id = (select auth.uid())
    and inbox_item_id in (
      select id from public.inbox_items
      where work_plan_id = requested_work_plan_id
    );

  update public.tasks set status = 'completed', completed_at = completed_at_value
  where id = any(completed_task_ids);

  update public.vehicle_parts set
    status = 'installed',
    installed_date = completed_at_value::date,
    installed_mileage = effective_mileage
  where id = any(installed_vehicle_part_ids);

  update public.vehicle_part_lifecycle_events set work_record_id = created_record.id
  where id in (
    select distinct on (vehicle_part_id) id
    from public.vehicle_part_lifecycle_events
    where vehicle_part_id = any(installed_vehicle_part_ids)
      and status = 'installed'
    order by vehicle_part_id, occurred_at desc, id desc
  );

  for dependent_task_id in
    select task_id from public.task_blockers
    where related_task_id = any(completed_task_ids) and resolved_at is null
    union
    select related_task_id from public.task_relations
    where task_id = any(completed_task_ids) and relation_type = 'blocks'
  loop
    perform private.refresh_task_readiness(dependent_task_id, true);
  end loop;

  update public.work_plans set
    status = 'completed',
    session_ended_at = completed_at_value,
    last_session_outcome = null
  where id = requested_work_plan_id;

  return public.get_work_record_detail(created_record.id);
end;
$$;

revoke all on function public.complete_work_plan(
  uuid, uuid, uuid[], uuid[], integer, text, integer
) from public;
grant execute on function public.complete_work_plan(
  uuid, uuid, uuid[], uuid[], integer, text, integer
) to authenticated;
