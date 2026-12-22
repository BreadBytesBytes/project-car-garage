create table public.work_plans (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  status text not null default 'draft' check (
    status in ('draft', 'planned', 'in_progress', 'completed')
  ),
  planned_date date,
  available_time_bucket text check (
    available_time_bucket is null or available_time_bucket in (
      'under_1_hour', '1_to_2_hours', 'half_day', 'full_day', 'multi_day'
    )
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.work_plan_tasks (
  work_plan_id uuid not null references public.work_plans (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete restrict,
  sequence integer not null check (sequence > 0),
  created_at timestamptz not null default now(),
  primary key (work_plan_id, task_id),
  unique (work_plan_id, sequence) deferrable initially deferred
);

create table public.work_plan_checklist_items (
  id uuid primary key default gen_random_uuid(),
  work_plan_id uuid not null references public.work_plans (id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 500),
  sequence integer not null check (sequence > 0),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (work_plan_id, sequence) deferrable initially deferred
);

create index work_plans_vehicle_status_idx
on public.work_plans (vehicle_id, status, planned_date, created_at);
create index work_plan_tasks_task_idx on public.work_plan_tasks (task_id);

create trigger work_plans_set_updated_at
before update on public.work_plans
for each row execute function private.set_updated_at();

alter table public.work_plans enable row level security;
alter table public.work_plan_tasks enable row level security;
alter table public.work_plan_checklist_items enable row level security;
revoke all on table public.work_plans from anon, authenticated;
revoke all on table public.work_plan_tasks from anon, authenticated;
revoke all on table public.work_plan_checklist_items from anon, authenticated;
grant select on table public.work_plans to authenticated;
grant select on table public.work_plan_tasks to authenticated;
grant select on table public.work_plan_checklist_items to authenticated;

create policy "Owners can read work plans" on public.work_plans
for select to authenticated using (
  exists (
    select 1 from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = work_plans.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);
create policy "Owners can read work plan tasks" on public.work_plan_tasks
for select to authenticated using (
  exists (
    select 1 from public.work_plans
    join public.vehicles on vehicles.id = work_plans.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where work_plans.id = work_plan_tasks.work_plan_id
      and garages.owner_id = (select auth.uid())
  )
);
create policy "Owners can read work plan checklist" on public.work_plan_checklist_items
for select to authenticated using (
  exists (
    select 1 from public.work_plans
    join public.vehicles on vehicles.id = work_plans.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where work_plans.id = work_plan_checklist_items.work_plan_id
      and garages.owner_id = (select auth.uid())
  )
);

create function private.assert_work_plan_owner(requested_work_plan_id uuid)
returns public.work_plans language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select work_plans.* into owned_plan from public.work_plans
  join public.vehicles on vehicles.id = work_plans.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where work_plans.id = requested_work_plan_id
    and garages.owner_id = (select auth.uid());
  if owned_plan.id is null then
    raise no_data_found using message = 'Work Plan not found.';
  end if;
  return owned_plan;
end;
$$;
revoke all on function private.assert_work_plan_owner(uuid) from public;

create function private.assert_work_plan_order(requested_work_plan_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.task_blockers blocker
    join public.work_plan_tasks dependent
      on dependent.work_plan_id = requested_work_plan_id
      and dependent.task_id = blocker.task_id
    join public.work_plan_tasks dependency
      on dependency.work_plan_id = requested_work_plan_id
      and dependency.task_id = blocker.related_task_id
    where blocker.blocker_type = 'task' and blocker.resolved_at is null
      and dependency.sequence >= dependent.sequence
  ) or exists (
    select 1 from public.task_relations relation
    join public.work_plan_tasks dependency
      on dependency.work_plan_id = requested_work_plan_id
      and dependency.task_id = relation.task_id
    join public.work_plan_tasks dependent
      on dependent.work_plan_id = requested_work_plan_id
      and dependent.task_id = relation.related_task_id
    where relation.relation_type = 'blocks'
      and dependency.sequence >= dependent.sequence
  ) then
    raise check_violation using message = 'Task dependencies must appear before the work they block.';
  end if;
end;
$$;
revoke all on function private.assert_work_plan_order(uuid) from public;

create function public.create_work_plan(
  requested_vehicle_id uuid,
  plan_title text,
  requested_task_ids uuid[],
  plan_date date default null,
  plan_time_bucket text default null
)
returns public.work_plans language plpgsql security definer set search_path = ''
as $$
declare created_plan public.work_plans;
declare task_id uuid;
declare owned_task public.tasks;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  if cardinality(requested_task_ids) is null
    or cardinality(requested_task_ids) < 1
    or cardinality(requested_task_ids) > 50 then
    raise check_violation using message = 'A Work Plan requires one to fifty Tasks.';
  end if;
  if (select count(*) from unnest(requested_task_ids) ids(id)) <>
    (select count(distinct id) from unnest(requested_task_ids) ids(id)) then
    raise check_violation using message = 'A Task can appear only once in a Work Plan.';
  end if;
  foreach task_id in array requested_task_ids loop
    owned_task := private.assert_task_owner(task_id);
    if owned_task.vehicle_id <> requested_vehicle_id then
      raise check_violation using message = 'Work Plan Tasks must share a Vehicle.';
    end if;
    if owned_task.status in ('completed', 'canceled') then
      raise check_violation using message = 'Closed Tasks cannot be added to a Work Plan.';
    end if;
  end loop;
  insert into public.work_plans (
    vehicle_id, title, planned_date, available_time_bucket
  ) values (
    requested_vehicle_id, trim(plan_title), plan_date, plan_time_bucket
  ) returning * into created_plan;
  insert into public.work_plan_tasks (work_plan_id, task_id, sequence)
  select created_plan.id, id, ordinal::integer
  from unnest(requested_task_ids) with ordinality ids(id, ordinal);
  perform private.assert_work_plan_order(created_plan.id);
  return created_plan;
end;
$$;

create function public.get_work_plans(
  requested_vehicle_id uuid default null,
  include_completed boolean default false
)
returns setof public.work_plans language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  if requested_vehicle_id is not null then
    perform private.assert_vehicle_owner(requested_vehicle_id);
  end if;
  return query select work_plans.* from public.work_plans
  join public.vehicles on vehicles.id = work_plans.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where garages.owner_id = (select auth.uid())
    and (requested_vehicle_id is null or work_plans.vehicle_id = requested_vehicle_id)
    and (include_completed or work_plans.status <> 'completed')
  order by work_plans.planned_date nulls last, work_plans.created_at, work_plans.id;
end;
$$;

create function public.get_work_plan_detail(requested_work_plan_id uuid)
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
      where work_plan_id = requested_work_plan_id), '[]'::jsonb)
  );
end;
$$;

create function public.set_work_plan_status(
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
  update public.work_plans set status = requested_status
  where id = requested_work_plan_id returning * into owned_plan;
  return owned_plan;
end;
$$;

create function public.add_work_plan_task(
  requested_work_plan_id uuid,
  requested_task_id uuid
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare owned_plan public.work_plans;
declare owned_task public.tasks;
begin
  owned_plan := private.assert_work_plan_owner(requested_work_plan_id);
  owned_task := private.assert_task_owner(requested_task_id);
  if owned_task.vehicle_id <> owned_plan.vehicle_id then
    raise check_violation using message = 'Work Plan Tasks must share a Vehicle.';
  end if;
  if owned_task.status in ('completed', 'canceled') then
    raise check_violation using message = 'Closed Tasks cannot be added to a Work Plan.';
  end if;
  insert into public.work_plan_tasks (work_plan_id, task_id, sequence)
  select requested_work_plan_id, requested_task_id, coalesce(max(sequence), 0) + 1
  from public.work_plan_tasks where work_plan_id = requested_work_plan_id;
  perform private.assert_work_plan_order(requested_work_plan_id);
  return public.get_work_plan_detail(requested_work_plan_id);
end;
$$;

create function public.remove_work_plan_task(
  requested_work_plan_id uuid,
  requested_task_id uuid
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_work_plan_owner(requested_work_plan_id);
  if (select count(*) from public.work_plan_tasks
    where work_plan_id = requested_work_plan_id) <= 1 then
    raise check_violation using message = 'A Work Plan requires at least one Task.';
  end if;
  delete from public.work_plan_tasks
  where work_plan_id = requested_work_plan_id and task_id = requested_task_id;
  if not found then raise no_data_found using message = 'Work Plan Task not found.'; end if;
  with reordered as (
    select task_id, row_number() over (order by sequence)::integer new_sequence
    from public.work_plan_tasks where work_plan_id = requested_work_plan_id
  )
  update public.work_plan_tasks set sequence = reordered.new_sequence
  from reordered where work_plan_tasks.work_plan_id = requested_work_plan_id
    and work_plan_tasks.task_id = reordered.task_id;
  return public.get_work_plan_detail(requested_work_plan_id);
end;
$$;

create function public.set_work_plan_task_order(
  requested_work_plan_id uuid,
  ordered_task_ids uuid[]
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_work_plan_owner(requested_work_plan_id);
  if cardinality(ordered_task_ids) <> (select count(*) from public.work_plan_tasks
    where work_plan_id = requested_work_plan_id)
    or (select count(distinct id) from unnest(ordered_task_ids) ids(id)) <> cardinality(ordered_task_ids)
    or exists (
      select task_id from public.work_plan_tasks where work_plan_id = requested_work_plan_id
      except select id from unnest(ordered_task_ids) ids(id)
    ) then
    raise check_violation using message = 'Task order must include every Work Plan Task exactly once.';
  end if;
  update public.work_plan_tasks set sequence = ordered.ordinal::integer
  from unnest(ordered_task_ids) with ordinality ordered(id, ordinal)
  where work_plan_tasks.work_plan_id = requested_work_plan_id
    and work_plan_tasks.task_id = ordered.id;
  perform private.assert_work_plan_order(requested_work_plan_id);
  return public.get_work_plan_detail(requested_work_plan_id);
end;
$$;

create function public.add_work_plan_checklist_item(
  requested_work_plan_id uuid,
  item_body text
)
returns public.work_plan_checklist_items language plpgsql security definer set search_path = ''
as $$
declare created_item public.work_plan_checklist_items;
begin
  perform private.assert_work_plan_owner(requested_work_plan_id);
  insert into public.work_plan_checklist_items (work_plan_id, body, sequence)
  select requested_work_plan_id, trim(item_body), coalesce(max(sequence), 0) + 1
  from public.work_plan_checklist_items where work_plan_id = requested_work_plan_id
  returning * into created_item;
  return created_item;
end;
$$;

create function public.toggle_work_plan_checklist_item(
  requested_work_plan_id uuid,
  requested_item_id uuid,
  completed boolean
)
returns public.work_plan_checklist_items language plpgsql security definer set search_path = ''
as $$
declare updated_item public.work_plan_checklist_items;
begin
  perform private.assert_work_plan_owner(requested_work_plan_id);
  update public.work_plan_checklist_items
  set completed_at = case when completed then coalesce(completed_at, now()) else null end
  where id = requested_item_id and work_plan_id = requested_work_plan_id
  returning * into updated_item;
  if updated_item.id is null then
    raise no_data_found using message = 'Checklist item not found.';
  end if;
  return updated_item;
end;
$$;

revoke all on function public.create_work_plan(uuid, text, uuid[], date, text) from public;
revoke all on function public.get_work_plans(uuid, boolean) from public;
revoke all on function public.get_work_plan_detail(uuid) from public;
revoke all on function public.set_work_plan_status(uuid, text) from public;
revoke all on function public.add_work_plan_task(uuid, uuid) from public;
revoke all on function public.remove_work_plan_task(uuid, uuid) from public;
revoke all on function public.set_work_plan_task_order(uuid, uuid[]) from public;
revoke all on function public.add_work_plan_checklist_item(uuid, text) from public;
revoke all on function public.toggle_work_plan_checklist_item(uuid, uuid, boolean) from public;

grant execute on function public.create_work_plan(uuid, text, uuid[], date, text) to authenticated;
grant execute on function public.get_work_plans(uuid, boolean) to authenticated;
grant execute on function public.get_work_plan_detail(uuid) to authenticated;
grant execute on function public.set_work_plan_status(uuid, text) to authenticated;
grant execute on function public.add_work_plan_task(uuid, uuid) to authenticated;
grant execute on function public.remove_work_plan_task(uuid, uuid) to authenticated;
grant execute on function public.set_work_plan_task_order(uuid, uuid[]) to authenticated;
grant execute on function public.add_work_plan_checklist_item(uuid, text) to authenticated;
grant execute on function public.toggle_work_plan_checklist_item(uuid, uuid, boolean) to authenticated;
