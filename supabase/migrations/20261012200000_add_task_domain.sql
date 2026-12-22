alter table public.tasks
add column event_blocker_confirmed boolean not null default false,
add column tools_supplies text[] not null default '{}'::text[] check (
  array_position(tools_supplies, null) is null
  and cardinality(tools_supplies) <= 50
  and length(array_to_string(tools_supplies, '')) <= 10000
);

alter table public.tasks
add constraint tasks_duration_bucket_check check (
  estimated_duration_bucket is null
  or estimated_duration_bucket in (
    'under_30_minutes', '30_to_60_minutes', '1_to_2_hours',
    'half_day', 'full_day', 'multi_day'
  )
);

create table public.task_blockers (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  blocker_type text not null check (
    blocker_type in (
      'waiting_for_part', 'tool', 'research', 'task',
      'unexpected_issue', 'time', 'other'
    )
  ),
  details text check (details is null or length(trim(details)) between 1 and 1000),
  related_task_id uuid references public.tasks (id) on delete cascade,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (blocker_type = 'task' and related_task_id is not null)
    or (blocker_type <> 'task' and related_task_id is null)
  ),
  check (task_id <> related_task_id)
);

create table public.task_relations (
  task_id uuid not null references public.tasks (id) on delete cascade,
  related_task_id uuid not null references public.tasks (id) on delete cascade,
  relation_type text not null check (
    relation_type in ('blocks', 'related', 'same_access_area', 'recommended_with')
  ),
  created_at timestamptz not null default now(),
  primary key (task_id, related_task_id, relation_type),
  check (task_id <> related_task_id)
);

-- Parts arrive in Phase 3; UUID placeholders preserve the Task contract without a premature Parts model.
create table public.task_part_requirements (
  task_id uuid not null references public.tasks (id) on delete cascade,
  part_id uuid not null,
  requirement_type text not null check (requirement_type in ('required', 'optional')),
  created_at timestamptz not null default now(),
  primary key (task_id, part_id)
);

create index task_blockers_active_idx on public.task_blockers (task_id, created_at)
where resolved_at is null;
create index task_relations_related_idx on public.task_relations (related_task_id);

alter table public.task_blockers enable row level security;
alter table public.task_relations enable row level security;
alter table public.task_part_requirements enable row level security;
revoke all on table public.task_blockers from anon, authenticated;
revoke all on table public.task_relations from anon, authenticated;
revoke all on table public.task_part_requirements from anon, authenticated;
grant select on table public.task_blockers to authenticated;
grant select on table public.task_relations to authenticated;
grant select on table public.task_part_requirements to authenticated;

create policy "Owners can read task blockers" on public.task_blockers
for select to authenticated using (
  exists (
    select 1 from public.tasks
    join public.vehicles on vehicles.id = tasks.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where tasks.id = task_blockers.task_id
      and garages.owner_id = (select auth.uid())
  )
);
create policy "Owners can read task relations" on public.task_relations
for select to authenticated using (
  exists (
    select 1 from public.tasks
    join public.vehicles on vehicles.id = tasks.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where tasks.id = task_relations.task_id
      and garages.owner_id = (select auth.uid())
  )
);
create policy "Owners can read task part requirements" on public.task_part_requirements
for select to authenticated using (
  exists (
    select 1 from public.tasks
    join public.vehicles on vehicles.id = tasks.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where tasks.id = task_part_requirements.task_id
      and garages.owner_id = (select auth.uid())
  )
);

create function private.assert_task_owner(requested_task_id uuid)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select tasks.* into owned_task from public.tasks
  join public.vehicles on vehicles.id = tasks.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where tasks.id = requested_task_id
    and garages.owner_id = (select auth.uid());
  if owned_task.id is null then raise no_data_found using message = 'Task not found.'; end if;
  return owned_task;
end;
$$;
revoke all on function private.assert_task_owner(uuid) from public;

create function public.create_task(
  requested_vehicle_id uuid,
  task_title text,
  task_description text default null,
  task_type text default 'other',
  task_priority text default 'whenever',
  task_component_area text default null,
  task_duration_bucket text default null,
  task_target_date date default null,
  requested_issue_id uuid default null,
  requested_event_id uuid default null,
  task_tools_supplies text[] default '{}'::text[]
)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
declare created_task public.tasks;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  if requested_issue_id is not null then
    owned_issue := private.assert_issue_owner(requested_issue_id);
    if owned_issue.vehicle_id <> requested_vehicle_id then
      raise check_violation using message = 'Issue and Task vehicles must match.';
    end if;
    if owned_issue.status in ('resolved', 'dismissed') then
      raise check_violation using message = 'Closed Issues cannot create Tasks.';
    end if;
  end if;
  insert into public.tasks (
    vehicle_id, issue_id, title, description, type, priority, component_area,
    estimated_duration_bucket, target_date, event_id, tools_supplies
  ) values (
    requested_vehicle_id, requested_issue_id, trim(task_title),
    nullif(trim(task_description), ''), task_type, task_priority,
    nullif(trim(task_component_area), ''), task_duration_bucket,
    task_target_date, requested_event_id, coalesce(task_tools_supplies, '{}'::text[])
  ) returning * into created_task;
  if requested_issue_id is not null then
    update public.issues set status = 'action_planned', monitoring_on = null,
      monitoring_mileage = null where id = requested_issue_id;
    insert into public.issue_history (issue_id, event_type, status, details)
    values (requested_issue_id, 'action_planned', 'action_planned',
      'Task created: ' || created_task.title);
  end if;
  return created_task;
end;
$$;

create function public.get_tasks(
  requested_vehicle_id uuid default null,
  include_closed boolean default false
)
returns setof public.tasks language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise insufficient_privilege using message = 'Authentication required.'; end if;
  if requested_vehicle_id is not null then perform private.assert_vehicle_owner(requested_vehicle_id); end if;
  return query select tasks.* from public.tasks
  join public.vehicles on vehicles.id = tasks.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where garages.owner_id = (select auth.uid())
    and (requested_vehicle_id is null or tasks.vehicle_id = requested_vehicle_id)
    and (include_closed or tasks.status not in ('completed', 'canceled'))
  order by case tasks.priority
    when 'urgent' then 1 when 'soon' then 2 when 'before_next_event' then 3 else 4 end,
    tasks.created_at, tasks.id;
end;
$$;

create function public.get_task_detail(requested_task_id uuid)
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
      )), '[]'::jsonb)
  );
end;
$$;

create function public.update_task(
  requested_task_id uuid,
  task_title text,
  task_description text default null,
  task_type text default 'other',
  task_priority text default 'whenever',
  task_component_area text default null,
  task_duration_bucket text default null,
  task_target_date date default null,
  task_tools_supplies text[] default '{}'::text[]
)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  update public.tasks set title = trim(task_title), description = nullif(trim(task_description), ''),
    type = task_type, priority = task_priority, component_area = nullif(trim(task_component_area), ''),
    estimated_duration_bucket = task_duration_bucket, target_date = task_target_date,
    tools_supplies = coalesce(task_tools_supplies, '{}'::text[])
  where id = requested_task_id returning * into owned_task;
  return owned_task;
end;
$$;

create function public.set_task_status(requested_task_id uuid, requested_status text)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  if requested_status not in ('backlog', 'planned', 'blocked', 'ready', 'in_progress', 'completed', 'canceled') then
    raise check_violation using message = 'Invalid Task status.';
  end if;
  if requested_status <> 'blocked' and exists (
    select 1 from public.task_blockers where task_id = requested_task_id and resolved_at is null
  ) then raise check_violation using message = 'Resolve active blockers first.'; end if;
  update public.tasks set status = requested_status,
    completed_at = case when requested_status = 'completed' then now() else null end
  where id = requested_task_id returning * into owned_task;
  return owned_task;
end;
$$;

create function public.set_task_priority(requested_task_id uuid, requested_priority text)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  if requested_priority not in ('urgent', 'soon', 'before_next_event', 'whenever') then
    raise check_violation using message = 'Invalid Task priority.';
  end if;
  update public.tasks set priority = requested_priority where id = requested_task_id returning * into owned_task;
  return owned_task;
end;
$$;

create function public.add_task_blocker(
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
  if owned_task.status in ('completed', 'canceled') then raise check_violation using message = 'Closed Tasks cannot be blocked.'; end if;
  if requested_related_task_id is not null then
    related_task := private.assert_task_owner(requested_related_task_id);
    if related_task.vehicle_id <> owned_task.vehicle_id then raise check_violation using message = 'Related Tasks must share a Vehicle.'; end if;
  end if;
  insert into public.task_blockers (task_id, blocker_type, details, related_task_id)
  values (requested_task_id, requested_blocker_type, nullif(trim(blocker_details), ''), requested_related_task_id)
  returning * into created_blocker;
  update public.tasks set status = 'blocked' where id = requested_task_id;
  return created_blocker;
end;
$$;

create function public.resolve_task_blocker(requested_task_id uuid, requested_blocker_id uuid)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  update public.task_blockers set resolved_at = coalesce(resolved_at, now())
  where id = requested_blocker_id and task_id = requested_task_id;
  if not found then raise no_data_found using message = 'Task blocker not found.'; end if;
  if owned_task.status = 'blocked' and not exists (
    select 1 from public.task_blockers where task_id = requested_task_id and resolved_at is null
  ) then update public.tasks set status = 'backlog' where id = requested_task_id; end if;
  select * into owned_task from public.tasks where id = requested_task_id;
  return owned_task;
end;
$$;

create function public.add_task_relation(
  requested_task_id uuid, requested_related_task_id uuid, requested_relation_type text
)
returns public.task_relations language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
declare related_task public.tasks;
declare created_relation public.task_relations;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  related_task := private.assert_task_owner(requested_related_task_id);
  if owned_task.vehicle_id <> related_task.vehicle_id then raise check_violation using message = 'Related Tasks must share a Vehicle.'; end if;
  insert into public.task_relations (task_id, related_task_id, relation_type)
  values (requested_task_id, requested_related_task_id, requested_relation_type)
  on conflict (task_id, related_task_id, relation_type) do update set relation_type = excluded.relation_type
  returning * into created_relation;
  return created_relation;
end;
$$;

create function public.set_task_event_blocker(requested_task_id uuid, confirmed boolean)
returns public.tasks language plpgsql security definer set search_path = ''
as $$
declare owned_task public.tasks;
begin
  owned_task := private.assert_task_owner(requested_task_id);
  update public.tasks set event_blocker_confirmed = confirmed
  where id = requested_task_id returning * into owned_task;
  return owned_task;
end;
$$;

create function public.add_task_part_requirement(
  requested_task_id uuid, requested_part_id uuid, requested_requirement_type text
)
returns public.task_part_requirements language plpgsql security definer set search_path = ''
as $$
declare created_requirement public.task_part_requirements;
begin
  perform private.assert_task_owner(requested_task_id);
  insert into public.task_part_requirements (task_id, part_id, requirement_type)
  values (requested_task_id, requested_part_id, requested_requirement_type)
  on conflict (task_id, part_id) do update set requirement_type = excluded.requirement_type
  returning * into created_requirement;
  return created_requirement;
end;
$$;

revoke all on function public.create_task(uuid, text, text, text, text, text, text, date, uuid, uuid, text[]) from public;
revoke all on function public.get_tasks(uuid, boolean) from public;
revoke all on function public.get_task_detail(uuid) from public;
revoke all on function public.update_task(uuid, text, text, text, text, text, text, date, text[]) from public;
revoke all on function public.set_task_status(uuid, text) from public;
revoke all on function public.set_task_priority(uuid, text) from public;
revoke all on function public.add_task_blocker(uuid, text, text, uuid) from public;
revoke all on function public.resolve_task_blocker(uuid, uuid) from public;
revoke all on function public.add_task_relation(uuid, uuid, text) from public;
revoke all on function public.set_task_event_blocker(uuid, boolean) from public;
revoke all on function public.add_task_part_requirement(uuid, uuid, text) from public;

grant execute on function public.create_task(uuid, text, text, text, text, text, text, date, uuid, uuid, text[]) to authenticated;
grant execute on function public.get_tasks(uuid, boolean) to authenticated;
grant execute on function public.get_task_detail(uuid) to authenticated;
grant execute on function public.update_task(uuid, text, text, text, text, text, text, date, text[]) to authenticated;
grant execute on function public.set_task_status(uuid, text) to authenticated;
grant execute on function public.set_task_priority(uuid, text) to authenticated;
grant execute on function public.add_task_blocker(uuid, text, text, uuid) to authenticated;
grant execute on function public.resolve_task_blocker(uuid, uuid) to authenticated;
grant execute on function public.add_task_relation(uuid, uuid, text) to authenticated;
grant execute on function public.set_task_event_blocker(uuid, boolean) to authenticated;
grant execute on function public.add_task_part_requirement(uuid, uuid, text) to authenticated;
