alter table public.work_plans add column event_id uuid references public.events(id) on delete set null;
create index work_plans_event_idx on public.work_plans(event_id) where event_id is not null;
create trigger work_plans_validate_event_context before insert or update of event_id, vehicle_id on public.work_plans
for each row execute function private.validate_event_context();

create function public.create_event_work_plan(
  requested_event_id uuid, requested_vehicle_id uuid, plan_title text, requested_task_ids uuid[],
  plan_date date default null, plan_time_bucket text default null
)
returns public.work_plans language plpgsql security definer set search_path = '' as $$
declare e public.events; p public.work_plans;
begin
  e := private.lock_event(requested_event_id);
  if e.vehicle_id <> requested_vehicle_id or e.status <> 'planned' then
    raise check_violation using message = 'Choose a planned Event belonging to this Vehicle.';
  end if;
  p := public.create_work_plan(requested_vehicle_id, plan_title, requested_task_ids, plan_date, plan_time_bucket);
  update public.work_plans set event_id = e.id where id = p.id returning * into p;
  return p;
end;
$$;
revoke all on function public.create_event_work_plan(uuid,uuid,text,uuid[],date,text) from public, anon, authenticated;
grant execute on function public.create_event_work_plan(uuid,uuid,text,uuid[],date,text) to authenticated;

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
    exists (
      select 1 from public.events e
      where e.status = 'planned' and e.event_on >= private.event_today()
        and (
          (e.id = owned_plan.event_id and (
            candidate.event_id = e.id or exists (
              select 1 from public.event_checklist_items c
              where c.event_id = e.id and c.source = 'task'
                and c.source_entity_id = candidate.id and c.is_blocker
            )
          ))
          or (owned_plan.event_id is null and candidate.event_id = e.id and (
            candidate.event_blocker_confirmed or exists (
              select 1 from public.work_plan_tasks
              join public.tasks context_task on context_task.id = work_plan_tasks.task_id
              where work_plan_tasks.work_plan_id = owned_plan.id and context_task.event_id = e.id
            )
          ))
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
