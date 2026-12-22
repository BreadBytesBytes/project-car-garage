create table public.recommendations (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  context_type text not null check (
    context_type in ('work_plan', 'task', 'event', 'vehicle')
  ),
  context_id uuid not null,
  recommendation_type text not null check (
    recommendation_type in ('related_task')
  ),
  candidate_task_id uuid not null references public.tasks (id) on delete cascade,
  status text not null default 'active' check (status in ('active')),
  created_at timestamptz not null default now(),
  unique (context_type, context_id, recommendation_type, candidate_task_id)
);

create table public.recommendation_feedback (
  recommendation_id uuid not null references public.recommendations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (action in ('accepted', 'rejected', 'deferred')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (recommendation_id, user_id)
);

create index recommendations_vehicle_context_idx
on public.recommendations (vehicle_id, context_type, context_id, status);
create index recommendations_candidate_task_idx
on public.recommendations (candidate_task_id);

create trigger recommendation_feedback_set_updated_at
before update on public.recommendation_feedback
for each row execute function private.set_updated_at();

alter table public.recommendations enable row level security;
alter table public.recommendation_feedback enable row level security;
revoke all on table public.recommendations from anon, authenticated;
revoke all on table public.recommendation_feedback from anon, authenticated;
grant select on table public.recommendations to authenticated;
grant select on table public.recommendation_feedback to authenticated;

create policy "Owners can read recommendations" on public.recommendations
for select to authenticated using (
  exists (
    select 1 from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = recommendations.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read recommendation feedback"
on public.recommendation_feedback
for select to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.recommendations
    join public.vehicles on vehicles.id = recommendations.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where recommendations.id = recommendation_feedback.recommendation_id
      and garages.owner_id = (select auth.uid())
  )
);

create function private.assert_recommendation_owner(
  requested_recommendation_id uuid
)
returns public.recommendations language plpgsql security definer set search_path = ''
as $$
declare owned_recommendation public.recommendations;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select recommendations.* into owned_recommendation
  from public.recommendations
  join public.vehicles on vehicles.id = recommendations.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where recommendations.id = requested_recommendation_id
    and garages.owner_id = (select auth.uid());
  if owned_recommendation.id is null then
    raise no_data_found using message = 'Recommendation not found.';
  end if;
  return owned_recommendation;
end;
$$;
revoke all on function private.assert_recommendation_owner(uuid) from public;

create function public.get_work_plan_recommendation_candidates(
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
            and lower(trim(candidate.component_area)) = lower(trim(context_task.component_area))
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
    false,
    exists (
      select 1 from public.work_plan_tasks
      where work_plan_tasks.work_plan_id = owned_plan.id
        and (
          exists (
            select 1 from public.task_relations
            where (task_id = candidate.id and related_task_id = work_plan_tasks.task_id)
              or (task_id = work_plan_tasks.task_id and related_task_id = candidate.id)
          )
          or exists (
            select 1 from public.task_blockers
            where blocker_type = 'task'
              and (
                (task_id = candidate.id and related_task_id = work_plan_tasks.task_id)
                or (task_id = work_plan_tasks.task_id and related_task_id = candidate.id)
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
        join public.tasks context_task on context_task.id = work_plan_tasks.task_id
        where work_plan_tasks.work_plan_id = owned_plan.id
          and context_task.event_id = candidate.event_id
      )
    ),
    recommendation_feedback.action
  from public.recommendations
  join public.tasks candidate on candidate.id = recommendations.candidate_task_id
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

create function public.record_recommendation_feedback(
  requested_recommendation_id uuid,
  feedback_action text
)
returns public.recommendation_feedback
language plpgsql security definer set search_path = ''
as $$
declare saved_feedback public.recommendation_feedback;
begin
  perform private.assert_recommendation_owner(requested_recommendation_id);
  if feedback_action not in ('accepted', 'rejected', 'deferred') then
    raise check_violation using message = 'Invalid recommendation feedback.';
  end if;
  insert into public.recommendation_feedback (recommendation_id, user_id, action)
  values (requested_recommendation_id, (select auth.uid()), feedback_action)
  on conflict (recommendation_id, user_id) do update
  set action = excluded.action
  returning * into saved_feedback;
  return saved_feedback;
end;
$$;

create function public.accept_work_plan_recommendation(
  requested_recommendation_id uuid
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_recommendation public.recommendations;
declare owned_plan public.work_plans;
declare owned_task public.tasks;
declare insertion_sequence integer;
begin
  owned_recommendation := private.assert_recommendation_owner(
    requested_recommendation_id
  );
  if owned_recommendation.context_type <> 'work_plan'
    or owned_recommendation.recommendation_type <> 'related_task' then
    raise check_violation using message = 'Recommendation cannot be added to a Work Plan.';
  end if;
  owned_plan := private.assert_work_plan_owner(owned_recommendation.context_id);
  owned_task := private.assert_task_owner(owned_recommendation.candidate_task_id);
  if owned_task.vehicle_id <> owned_plan.vehicle_id
    or owned_task.status in ('completed', 'canceled') then
    raise check_violation using message = 'Recommended Task is not available for this Work Plan.';
  end if;

  if not exists (
    select 1 from public.work_plan_tasks
    where work_plan_id = owned_plan.id and task_id = owned_task.id
  ) then
    select min(work_plan_tasks.sequence) into insertion_sequence
    from public.work_plan_tasks
    where work_plan_tasks.work_plan_id = owned_plan.id
      and (
        exists (
          select 1 from public.task_blockers
          where blocker_type = 'task' and resolved_at is null
            and task_id = work_plan_tasks.task_id
            and related_task_id = owned_task.id
        )
        or exists (
          select 1 from public.task_relations
          where relation_type = 'blocks'
            and task_id = owned_task.id
            and related_task_id = work_plan_tasks.task_id
        )
      );
    if insertion_sequence is null then
      select coalesce(max(sequence), 0) + 1 into insertion_sequence
      from public.work_plan_tasks where work_plan_id = owned_plan.id;
    end if;
    update public.work_plan_tasks set sequence = sequence + 1
    where work_plan_id = owned_plan.id and sequence >= insertion_sequence;
    insert into public.work_plan_tasks (work_plan_id, task_id, sequence)
    values (owned_plan.id, owned_task.id, insertion_sequence);
    perform private.assert_work_plan_order(owned_plan.id);
  end if;

  perform public.record_recommendation_feedback(
    requested_recommendation_id, 'accepted'
  );
  return public.get_work_plan_detail(owned_plan.id);
end;
$$;

revoke all on function public.get_work_plan_recommendation_candidates(uuid) from public;
revoke all on function public.record_recommendation_feedback(uuid, text) from public;
revoke all on function public.accept_work_plan_recommendation(uuid) from public;

grant execute on function public.get_work_plan_recommendation_candidates(uuid) to authenticated;
grant execute on function public.record_recommendation_feedback(uuid, text) to authenticated;
grant execute on function public.accept_work_plan_recommendation(uuid) to authenticated;
