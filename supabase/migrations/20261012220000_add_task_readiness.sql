create function private.refresh_task_readiness(
  requested_task_id uuid,
  promote_when_clear boolean default false
)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare refreshed_task public.tasks;
declare is_blocked boolean;
begin
  select * into refreshed_task from public.tasks where id = requested_task_id;
  if refreshed_task.id is null then
    raise no_data_found using message = 'Task not found.';
  end if;
  if refreshed_task.status in ('completed', 'canceled') then return refreshed_task; end if;

  update public.task_blockers set resolved_at = now()
  where task_id = requested_task_id and blocker_type = 'task' and resolved_at is null
    and exists (
      select 1 from public.tasks dependency
      where dependency.id = task_blockers.related_task_id
        and dependency.status = 'completed'
    );

  is_blocked := exists (
    select 1 from public.task_blockers
    where task_id = requested_task_id and resolved_at is null
  ) or exists (
    select 1 from public.task_relations
    join public.tasks dependency on dependency.id = task_relations.task_id
    where task_relations.related_task_id = requested_task_id
      and task_relations.relation_type = 'blocks'
      and dependency.status <> 'completed'
  ) or exists (
    select 1 from public.task_part_requirements
    where task_id = requested_task_id and requirement_type = 'required'
  );

  if is_blocked then
    update public.tasks set status = 'blocked', completed_at = null
    where id = requested_task_id returning * into refreshed_task;
  elsif promote_when_clear and refreshed_task.status = 'blocked' then
    update public.tasks set status = 'ready'
    where id = requested_task_id returning * into refreshed_task;
  else
    select * into refreshed_task from public.tasks where id = requested_task_id;
  end if;
  return refreshed_task;
end;
$$;
revoke all on function private.refresh_task_readiness(uuid, boolean) from public;

create or replace function public.get_task_detail(requested_task_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  return jsonb_build_object(
    'task', to_jsonb(owned_task),
    'blockers', coalesce((select jsonb_agg(to_jsonb(task_blockers) order by created_at, id)
      from public.task_blockers where task_id = requested_task_id), '[]'::jsonb),
    'relations', coalesce((select jsonb_agg(to_jsonb(task_relations) order by created_at)
      from public.task_relations where task_id = requested_task_id), '[]'::jsonb),
    'part_requirements', coalesce((select jsonb_agg(to_jsonb(task_part_requirements) order by created_at)
      from public.task_part_requirements where task_id = requested_task_id), '[]'::jsonb),
    'related_tasks', coalesce((select jsonb_agg(to_jsonb(tasks) order by created_at, id)
      from public.tasks where id in (
        select related_task_id from public.task_relations where task_id = requested_task_id
        union select related_task_id from public.task_blockers
          where task_id = requested_task_id and related_task_id is not null
      )), '[]'::jsonb),
    'blocking_tasks', coalesce((select jsonb_agg(to_jsonb(tasks) order by created_at, id)
      from public.tasks where id in (
        select task_id from public.task_relations
        where related_task_id = requested_task_id and relation_type = 'blocks'
      )), '[]'::jsonb)
  );
end;
$$;

create or replace function public.set_task_status(
  requested_task_id uuid,
  requested_status text
)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
declare dependent_task_id uuid;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  if requested_status not in ('backlog', 'planned', 'blocked', 'ready', 'in_progress', 'completed', 'canceled') then
    raise check_violation using message = 'Invalid Task status.';
  end if;
  perform private.refresh_task_readiness(requested_task_id, false);
  if requested_status <> 'blocked' and (
    exists (select 1 from public.task_blockers
      where task_id = requested_task_id and resolved_at is null)
    or exists (
      select 1 from public.task_relations
      join public.tasks dependency on dependency.id = task_relations.task_id
      where task_relations.related_task_id = requested_task_id
        and task_relations.relation_type = 'blocks'
        and dependency.status <> 'completed'
    )
    or exists (select 1 from public.task_part_requirements
      where task_id = requested_task_id and requirement_type = 'required')
  ) then
    raise check_violation using message = 'Resolve known readiness blockers first.';
  end if;
  update public.tasks set status = requested_status,
    completed_at = case when requested_status = 'completed' then now() else null end
  where id = requested_task_id returning * into owned_task;

  for dependent_task_id in
    select task_id from public.task_blockers
      where related_task_id = requested_task_id and resolved_at is null
    union
    select related_task_id from public.task_relations
      where task_id = requested_task_id and relation_type = 'blocks'
  loop
    perform private.refresh_task_readiness(
      dependent_task_id,
      requested_status = 'completed'
    );
  end loop;
  return owned_task;
end;
$$;

create or replace function public.add_task_blocker(
  requested_task_id uuid, requested_blocker_type text,
  blocker_details text default null, requested_related_task_id uuid default null
)
returns public.task_blockers language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
declare related_task public.tasks;
declare created_blocker public.task_blockers;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  if owned_task.status in ('completed', 'canceled') then
    raise check_violation using message = 'Closed Tasks cannot be blocked.';
  end if;
  if requested_related_task_id is not null then
    related_task := private.assert_task_owner(requested_related_task_id);
    if related_task.vehicle_id <> owned_task.vehicle_id then
      raise check_violation using message = 'Related Tasks must share a Vehicle.';
    end if;
    if requested_blocker_type = 'task' and related_task.status = 'completed' then
      raise check_violation using message = 'A completed Task cannot be an active blocker.';
    end if;
  end if;
  insert into public.task_blockers (task_id, blocker_type, details, related_task_id)
  values (requested_task_id, requested_blocker_type,
    nullif(trim(blocker_details), ''), requested_related_task_id)
  returning * into created_blocker;
  perform private.refresh_task_readiness(requested_task_id, false);
  return created_blocker;
end;
$$;

create or replace function public.resolve_task_blocker(
  requested_task_id uuid,
  requested_blocker_id uuid
)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  update public.task_blockers set resolved_at = coalesce(resolved_at, now())
  where id = requested_blocker_id and task_id = requested_task_id;
  if not found then
    raise no_data_found using message = 'Task blocker not found.';
  end if;
  return private.refresh_task_readiness(requested_task_id, true);
end;
$$;

create or replace function public.add_task_relation(
  requested_task_id uuid,
  requested_related_task_id uuid,
  requested_relation_type text
)
returns public.task_relations language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
declare related_task public.tasks;
declare created_relation public.task_relations;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  related_task := private.assert_task_owner(requested_related_task_id);
  if owned_task.vehicle_id <> related_task.vehicle_id then
    raise check_violation using message = 'Related Tasks must share a Vehicle.';
  end if;
  insert into public.task_relations (task_id, related_task_id, relation_type)
  values (requested_task_id, requested_related_task_id, requested_relation_type)
  on conflict (task_id, related_task_id, relation_type)
    do update set relation_type = excluded.relation_type
  returning * into created_relation;
  if requested_relation_type = 'blocks' then
    perform private.refresh_task_readiness(requested_related_task_id, false);
  end if;
  return created_relation;
end;
$$;

create or replace function public.add_task_part_requirement(
  requested_task_id uuid,
  requested_part_id uuid,
  requested_requirement_type text
)
returns public.task_part_requirements language plpgsql security definer set search_path = ''
as $$
declare created_requirement public.task_part_requirements;
begin
  perform private.assert_task_owner(requested_task_id);
  insert into public.task_part_requirements (task_id, part_id, requirement_type)
  values (requested_task_id, requested_part_id, requested_requirement_type)
  on conflict (task_id, part_id)
    do update set requirement_type = excluded.requirement_type
  returning * into created_requirement;
  perform private.refresh_task_readiness(requested_task_id, false);
  return created_requirement;
end;
$$;
