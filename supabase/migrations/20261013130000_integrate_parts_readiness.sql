alter table public.task_part_requirements
validate constraint task_part_requirements_vehicle_part_fk;

create function private.task_has_unready_required_part(
  requested_task_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.task_part_requirements
    join public.vehicle_parts
      on vehicle_parts.id = task_part_requirements.part_id
    where task_part_requirements.task_id = requested_task_id
      and task_part_requirements.requirement_type = 'required'
      and vehicle_parts.status not in ('owned', 'installed')
  );
$$;

create function private.refresh_vehicle_part_tasks(
  requested_vehicle_part_id uuid,
  promote_when_clear boolean
)
returns void language plpgsql security definer set search_path = ''
as $$
declare linked_task_id uuid;
begin
  for linked_task_id in
    select task_id
    from public.task_part_requirements
    where part_id = requested_vehicle_part_id
      and requirement_type = 'required'
  loop
    perform private.refresh_task_readiness(
      linked_task_id,
      promote_when_clear
    );
  end loop;
end;
$$;

revoke all on function private.task_has_unready_required_part(uuid)
from public;
revoke all on function private.refresh_vehicle_part_tasks(uuid, boolean)
from public;

create or replace function private.refresh_task_readiness(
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
  if refreshed_task.status in ('completed', 'canceled') then
    return refreshed_task;
  end if;

  update public.task_blockers set resolved_at = now()
  where task_id = requested_task_id
    and blocker_type = 'task'
    and resolved_at is null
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
  ) or private.task_has_unready_required_part(requested_task_id);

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
  if requested_status not in (
    'backlog', 'planned', 'blocked', 'ready',
    'in_progress', 'completed', 'canceled'
  ) then
    raise check_violation using message = 'Invalid Task status.';
  end if;
  perform private.refresh_task_readiness(requested_task_id, false);
  if requested_status not in ('blocked', 'canceled') and (
    exists (
      select 1 from public.task_blockers
      where task_id = requested_task_id and resolved_at is null
    )
    or exists (
      select 1 from public.task_relations
      join public.tasks dependency on dependency.id = task_relations.task_id
      where task_relations.related_task_id = requested_task_id
        and task_relations.relation_type = 'blocks'
        and dependency.status <> 'completed'
    )
    or private.task_has_unready_required_part(requested_task_id)
  ) then
    raise check_violation using message = 'Resolve known readiness blockers first.';
  end if;
  update public.tasks set
    status = requested_status,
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

create or replace function public.get_task_detail(requested_task_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  return jsonb_build_object(
    'task', to_jsonb(owned_task),
    'blockers', coalesce((
      select jsonb_agg(to_jsonb(task_blockers) order by created_at, id)
      from public.task_blockers where task_id = requested_task_id
    ), '[]'::jsonb),
    'relations', coalesce((
      select jsonb_agg(to_jsonb(task_relations) order by created_at)
      from public.task_relations where task_id = requested_task_id
    ), '[]'::jsonb),
    'part_requirements', coalesce((
      select jsonb_agg(
        to_jsonb(task_part_requirements) || jsonb_build_object(
          'part_name', parts.name,
          'part_state', vehicle_parts.status
        )
        order by task_part_requirements.created_at, task_part_requirements.part_id
      )
      from public.task_part_requirements
      join public.vehicle_parts
        on vehicle_parts.id = task_part_requirements.part_id
      join public.parts on parts.id = vehicle_parts.part_id
      where task_part_requirements.task_id = requested_task_id
    ), '[]'::jsonb),
    'related_tasks', coalesce((
      select jsonb_agg(to_jsonb(tasks) order by created_at, id)
      from public.tasks where id in (
        select related_task_id from public.task_relations
        where task_id = requested_task_id
        union
        select related_task_id from public.task_blockers
        where task_id = requested_task_id and related_task_id is not null
      )
    ), '[]'::jsonb),
    'blocking_tasks', coalesce((
      select jsonb_agg(to_jsonb(tasks) order by created_at, id)
      from public.tasks where id in (
        select task_id from public.task_relations
        where related_task_id = requested_task_id
          and relation_type = 'blocks'
      )
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.set_vehicle_part_lifecycle_status(
  requested_vehicle_part_id uuid,
  requested_status text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  update public.vehicle_parts set status = requested_status
  where id = requested_vehicle_part_id;
  perform private.refresh_vehicle_part_tasks(
    requested_vehicle_part_id,
    requested_status in ('owned', 'installed')
  );
  return private.get_vehicle_part_detail(requested_vehicle_part_id);
end;
$$;

create or replace function public.mark_vehicle_part_received(
  requested_vehicle_part_id uuid,
  received_on date default current_date
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  if received_on > current_date then
    raise check_violation using message = 'Received date cannot be in the future.';
  end if;
  update public.vehicle_parts
  set status = 'owned', received_date = received_on
  where id = requested_vehicle_part_id;
  perform private.refresh_vehicle_part_tasks(
    requested_vehicle_part_id,
    true
  );
  return private.get_vehicle_part_detail(requested_vehicle_part_id);
end;
$$;

create or replace function public.get_work_plan_recommendation_candidates(
  requested_work_plan_id uuid
)
returns table (
  recommendation_id uuid,
  candidate_task jsonb,
  same_access_area boolean,
  maintenance_due boolean,
  owned_related_part boolean,
  known_task_relation boolean,
  high_severity_issue boolean,
  upcoming_event boolean,
  feedback_action text
)
language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);

  insert into public.recommendations (
    vehicle_id, context_type, context_id, recommendation_type, candidate_task_id
  )
  select owned_plan.vehicle_id, 'work_plan', owned_plan.id, 'related_task', tasks.id
  from public.tasks
  where tasks.vehicle_id = owned_plan.vehicle_id
    and tasks.status not in ('completed', 'canceled')
    and not exists (
      select 1 from public.work_plan_tasks
      where work_plan_id = owned_plan.id and task_id = tasks.id
    )
  on conflict (context_type, context_id, recommendation_type, candidate_task_id)
  do nothing;

  return query
  select
    recommendations.id,
    to_jsonb(candidate),
    exists (
      select 1 from public.work_plan_tasks
      join public.tasks context_task on context_task.id = work_plan_tasks.task_id
      where work_plan_tasks.work_plan_id = owned_plan.id
        and (
          (
            candidate.component_area is not null
            and context_task.component_area is not null
            and lower(trim(candidate.component_area)) =
              lower(trim(context_task.component_area))
          )
          or exists (
            select 1 from public.task_relations
            where relation_type = 'same_access_area'
              and (
                (task_id = candidate.id and related_task_id = context_task.id)
                or (task_id = context_task.id and related_task_id = candidate.id)
              )
          )
        )
    ),
    false,
    exists (
      select 1
      from public.task_part_requirements
      join public.vehicle_parts
        on vehicle_parts.id = task_part_requirements.part_id
      where task_part_requirements.task_id = candidate.id
        and vehicle_parts.status = 'owned'
    ),
    exists (
      select 1 from public.work_plan_tasks
      where work_plan_tasks.work_plan_id = owned_plan.id
        and (
          exists (
            select 1 from public.task_relations
            where (task_id = candidate.id
              and related_task_id = work_plan_tasks.task_id)
              or (task_id = work_plan_tasks.task_id
                and related_task_id = candidate.id)
          )
          or exists (
            select 1 from public.task_blockers
            where blocker_type = 'task'
              and (
                (task_id = candidate.id
                  and related_task_id = work_plan_tasks.task_id)
                or (task_id = work_plan_tasks.task_id
                  and related_task_id = candidate.id)
              )
          )
        )
    ),
    exists (
      select 1 from public.issues
      where issues.id = candidate.issue_id
        and issues.status not in ('resolved', 'dismissed')
        and issues.severity in ('high', 'safety_critical')
    ),
    candidate.event_id is not null and (
      candidate.event_blocker_confirmed
      or exists (
        select 1 from public.work_plan_tasks
        join public.tasks context_task
          on context_task.id = work_plan_tasks.task_id
        where work_plan_tasks.work_plan_id = owned_plan.id
          and context_task.event_id = candidate.event_id
      )
    ),
    recommendation_feedback.action
  from public.recommendations
  join public.tasks candidate
    on candidate.id = recommendations.candidate_task_id
  left join public.recommendation_feedback
    on recommendation_feedback.recommendation_id = recommendations.id
    and recommendation_feedback.user_id = (select auth.uid())
  where recommendations.context_type = 'work_plan'
    and recommendations.context_id = owned_plan.id
    and recommendations.status = 'active'
    and candidate.status not in ('completed', 'canceled')
    and not exists (
      select 1 from public.work_plan_tasks
      where work_plan_id = owned_plan.id and task_id = candidate.id
    );
end;
$$;
