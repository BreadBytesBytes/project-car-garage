-- Retain the original request separately from later Work Record corrections.
alter table public.maintenance_instances add column completion_input jsonb
  check (completion_input is null or status = 'completed');
create unique index maintenance_instances_work_record_unique
on public.maintenance_instances(work_record_id) where work_record_id is not null;

create or replace function public.get_work_record_detail(requested_work_record_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare owned_record public.work_records;
begin
  perform private.assert_history_entity_owner('work_record', requested_work_record_id);
  select * into owned_record from public.work_records where id = requested_work_record_id;
  return jsonb_build_object(
    'record', to_jsonb(owned_record),
    'maintenance', (select jsonb_build_object(
      'instanceId', i.id, 'ruleTitle', owned_record.title, 'kind', r.kind,
      'ruleSnapshot', i.rule_snapshot, 'inspectionOutcome', i.inspection_outcome,
      'mileageUnit', i.completion_input ->> 'mileageUnit'
    ) from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
      where i.work_record_id = requested_work_record_id),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by task_title, task_id)
      from public.work_record_tasks t where work_record_id = requested_work_record_id), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(to_jsonb(p) order by part_name, vehicle_part_id)
      from public.work_record_parts p where work_record_id = requested_work_record_id), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by created_at, id)
      from public.notes n where entity_type = 'work_record' and entity_id = requested_work_record_id
      and owner_id = (select auth.uid())), '[]'::jsonb),
    'attachments', coalesce((select jsonb_agg(to_jsonb(a) order by created_at, id)
      from public.attachments a where entity_type = 'work_record' and entity_id = requested_work_record_id
      and owner_id = (select auth.uid())), '[]'::jsonb)
  );
end;
$$;

create function public.complete_maintenance(
  requested_instance_id uuid, requested_completion_id uuid,
  completion_mileage integer, completion_mileage_unit text,
  completion_inspection_outcome text default null,
  installed_vehicle_part_ids uuid[] default '{}'::uuid[], completion_notes text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  linked_rule public.maintenance_rules;
  pending_instance public.maintenance_instances;
  owned_vehicle public.vehicles;
  created_record public.work_records;
  completion_time timestamptz;
  completion_day date;
  owner_time_zone text;
  submitted_input jsonb;
begin
  if requested_completion_id is null or completion_mileage is null or completion_mileage < 0
    or completion_mileage_unit is null or completion_mileage_unit not in ('mi', 'km')
    or (completion_inspection_outcome is not null and completion_inspection_outcome not in ('good', 'monitor', 'needs_attention'))
    or length(completion_notes) > 10000
    or installed_vehicle_part_ids is null or cardinality(installed_vehicle_part_ids) > 100
    or array_position(installed_vehicle_part_ids, null) is not null
    or (select count(distinct id) from unnest(installed_vehicle_part_ids) ids(id)) <> cardinality(installed_vehicle_part_ids) then
    raise check_violation using message = 'Check the completion mileage, outcome, Parts and notes.';
  end if;
  select r.* into linked_rule from public.maintenance_rules r
  join public.maintenance_instances i on i.rule_id = r.id
  join public.vehicles v on v.id = r.vehicle_id join public.garages g on g.id = v.garage_id
  where i.id = requested_instance_id and g.owner_id = (select auth.uid());
  if not found then raise no_data_found using message = 'Maintenance instance not found.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(linked_rule.vehicle_id::text, 0));
  submitted_input := jsonb_build_object(
    'mileage', completion_mileage, 'mileageUnit', completion_mileage_unit,
    'outcome', completion_inspection_outcome, 'notes', nullif(trim(completion_notes), ''),
    'parts', coalesce((select jsonb_agg(id order by id) from unnest(installed_vehicle_part_ids) ids(id)), '[]'::jsonb)
  );
  select * into pending_instance from public.maintenance_instances where id = requested_instance_id;
  if pending_instance.status = 'completed' then
    select * into created_record from public.work_records where id = pending_instance.work_record_id;
    if created_record.completion_request_id is distinct from requested_completion_id
      or pending_instance.completion_input is distinct from submitted_input then
      raise exception using errcode = 'P0001', message = 'Maintenance was already completed. Reload before editing.';
    end if;
    return public.get_work_record_detail(created_record.id);
  end if;
  if exists (select 1 from public.work_records where completion_request_id = requested_completion_id) then
    raise exception using errcode = 'P0001', message = 'Completion request was already used.';
  end if;
  pending_instance := private.assert_pending_maintenance_instance(requested_instance_id);
  select * into linked_rule from public.maintenance_rules where id = pending_instance.rule_id;
  owned_vehicle := private.assert_vehicle_owner(linked_rule.vehicle_id);
  select * into owned_vehicle from public.vehicles where id = linked_rule.vehicle_id for update;
  if completion_mileage_unit <> owned_vehicle.mileage_unit or completion_mileage < owned_vehicle.current_mileage then
    raise exception using errcode = 'P0001', message = 'Vehicle mileage changed. Reload before completing maintenance.';
  end if;
  if (linked_rule.kind = 'inspection') <> (completion_inspection_outcome is not null) then
    raise check_violation using message = 'Only inspections require an inspection outcome.';
  end if;
  -- Lock selected Parts against concurrent lifecycle edits as well as completion.
  perform 1 from public.vehicle_parts where vehicle_id = linked_rule.vehicle_id
    and id = any(installed_vehicle_part_ids) order by id for update;
  if exists (select id from unnest(installed_vehicle_part_ids) ids(id) except
    select id from public.vehicle_parts where vehicle_id = linked_rule.vehicle_id and status = 'owned') then
    raise check_violation using message = 'Installed Parts must be Owned by this Vehicle.';
  end if;
  select time_zone into owner_time_zone from public.profiles where id = (select auth.uid());
  if not exists (select 1 from pg_timezone_names where name = owner_time_zone) then
    raise check_violation using message = 'Check your account timezone.';
  end if;
  completion_time := clock_timestamp();
  completion_day := (completion_time at time zone owner_time_zone)::date;
  if completion_mileage <> owned_vehicle.current_mileage then
    perform public.update_vehicle_mileage(linked_rule.vehicle_id, completion_mileage, completion_time);
  end if;
  insert into public.work_records (vehicle_id, completion_request_id, title, completed_at, mileage, notes)
  values (linked_rule.vehicle_id, requested_completion_id, linked_rule.title, completion_time,
    completion_mileage, nullif(trim(completion_notes), '')) returning * into created_record;
  insert into public.work_record_parts (work_record_id, vehicle_part_id, part_name, action, occurred_on, mileage)
  select created_record.id, vp.id, p.name, 'installed', completion_day, completion_mileage
  from public.vehicle_parts vp join public.parts p on p.id = vp.part_id where vp.id = any(installed_vehicle_part_ids);
  update public.vehicle_parts set status = 'installed', installed_date = completion_day,
    installed_mileage = completion_mileage where id = any(installed_vehicle_part_ids);
  update public.vehicle_part_lifecycle_events set work_record_id = created_record.id
  where id in (select distinct on (vehicle_part_id) id from public.vehicle_part_lifecycle_events
    where vehicle_part_id = any(installed_vehicle_part_ids) and status = 'installed'
    order by vehicle_part_id, occurred_at desc, id desc);
  if linked_rule.kind = 'inspection' then
    -- Completion is a new explicit observation; previous attention is never silently reused or cleared.
    insert into public.maintenance_inspection_observations (
      id, instance_id, rule_title, rule_snapshot, observed_at, observed_on, mileage, mileage_unit, outcome, notes
    ) values (gen_random_uuid(), pending_instance.id, linked_rule.title, pending_instance.rule_snapshot,
      completion_time, completion_day, completion_mileage, completion_mileage_unit,
      completion_inspection_outcome, nullif(trim(completion_notes), ''));
  end if;
  update public.maintenance_instances set status = 'completed', completed_at = completion_time,
    work_record_id = created_record.id, inspection_outcome = completion_inspection_outcome,
    completion_input = submitted_input where id = pending_instance.id;
  insert into public.maintenance_instances (
    rule_id, last_service_at, last_service_on, last_service_mileage, last_service_mileage_unit, last_service_notes
  ) values (linked_rule.id, completion_time, completion_day, completion_mileage, completion_mileage_unit,
    nullif(trim(completion_notes), ''));
  update public.maintenance_baseline_entries set status = 'known'
    where id = linked_rule.baseline_entry_id and status <> 'known';
  return public.get_work_record_detail(created_record.id);
end;
$$;

revoke all on function public.complete_maintenance(uuid, uuid, integer, text, text, uuid[], text) from public, anon, authenticated;
grant execute on function public.complete_maintenance(uuid, uuid, integer, text, text, uuid[], text) to authenticated;

-- A request ID from maintenance must not be accepted as a Work Plan completion.
do $$
declare definition text;
begin
  select pg_get_functiondef('public.complete_work_plan(uuid,uuid,uuid[],uuid[],integer,text,integer)'::regprocedure) into definition;
  if position('created_record.work_plan_id <> requested_work_plan_id' in definition) = 0 then
    raise exception 'Expected Work Plan retry guard was not found.';
  end if;
  execute replace(definition, 'created_record.work_plan_id <> requested_work_plan_id',
    'created_record.work_plan_id is distinct from requested_work_plan_id');
end;
$$;
