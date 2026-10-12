create table public.issues (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  source_inbox_item_id uuid unique references public.inbox_items (id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 200),
  description text check (
    description is null or length(trim(description)) between 1 and 10000
  ),
  severity text not null default 'unassessed' check (
    severity in ('unassessed', 'low', 'medium', 'high', 'safety_critical')
  ),
  status text not null default 'needs_review' check (
    status in ('needs_review', 'monitoring', 'action_planned', 'resolved', 'dismissed')
  ),
  observed_date date not null default current_date,
  observed_mileage integer check (observed_mileage is null or observed_mileage >= 0),
  component_area text check (
    component_area is null or length(trim(component_area)) between 1 and 100
  ),
  source text not null default 'manual' check (source in ('manual', 'inbox')),
  monitoring_on date,
  monitoring_mileage integer check (
    monitoring_mileage is null or monitoring_mileage >= 0
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (
    (status in ('resolved', 'dismissed') and resolved_at is not null)
    or (status not in ('resolved', 'dismissed') and resolved_at is null)
  ),
  check (
    (source = 'inbox' and source_inbox_item_id is not null)
    or (source = 'manual' and source_inbox_item_id is null)
  )
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  issue_id uuid references public.issues (id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 200),
  description text check (
    description is null or length(trim(description)) between 1 and 10000
  ),
  type text not null default 'other' check (
    type in ('inspection', 'repair', 'research', 'other')
  ),
  status text not null default 'backlog' check (
    status in ('backlog', 'planned', 'blocked', 'ready', 'in_progress', 'completed', 'canceled')
  ),
  priority text not null default 'whenever' check (
    priority in ('urgent', 'soon', 'before_next_event', 'whenever')
  ),
  component_area text check (
    component_area is null or length(trim(component_area)) between 1 and 100
  ),
  estimated_duration_bucket text,
  target_date date,
  event_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (
    (status = 'completed' and completed_at is not null)
    or (status <> 'completed' and completed_at is null)
  )
);

create table public.issue_notes (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues (id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 10000),
  created_at timestamptz not null default now()
);

create table public.issue_history (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues (id) on delete cascade,
  event_type text not null check (
    event_type in ('observed', 'monitoring_started', 'action_planned', 'resolved', 'dismissed', 'note_added')
  ),
  status text not null check (
    status in ('needs_review', 'monitoring', 'action_planned', 'resolved', 'dismissed')
  ),
  details text check (details is null or length(trim(details)) between 1 and 10000),
  occurred_at timestamptz not null default now()
);

alter table public.attachments
add column issue_id uuid references public.issues (id) on delete set null;

create index issues_vehicle_status_idx
on public.issues (vehicle_id, status, observed_date desc);
create index tasks_issue_id_idx on public.tasks (issue_id, created_at);
create index tasks_vehicle_status_idx on public.tasks (vehicle_id, status, created_at);
create index issue_notes_issue_id_idx on public.issue_notes (issue_id, created_at);
create index issue_history_issue_id_idx on public.issue_history (issue_id, occurred_at);
create index attachments_issue_id_idx on public.attachments (issue_id, created_at)
where issue_id is not null;

create trigger issues_set_updated_at
before update on public.issues
for each row execute function private.set_updated_at();
create trigger tasks_set_updated_at
before update on public.tasks
for each row execute function private.set_updated_at();

alter table public.issues enable row level security;
alter table public.tasks enable row level security;
alter table public.issue_notes enable row level security;
alter table public.issue_history enable row level security;

revoke all on table public.issues from anon, authenticated;
revoke all on table public.tasks from anon, authenticated;
revoke all on table public.issue_notes from anon, authenticated;
revoke all on table public.issue_history from anon, authenticated;
grant select on table public.issues to authenticated;
grant select on table public.tasks to authenticated;
grant select on table public.issue_notes to authenticated;
grant select on table public.issue_history to authenticated;

create policy "Owners can read issues"
on public.issues for select to authenticated
using (
  exists (
    select 1 from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = issues.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read tasks"
on public.tasks for select to authenticated
using (
  exists (
    select 1 from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = tasks.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read issue notes"
on public.issue_notes for select to authenticated
using (
  exists (
    select 1 from public.issues
    join public.vehicles on vehicles.id = issues.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where issues.id = issue_notes.issue_id
      and garages.owner_id = (select auth.uid())
  )
);

create policy "Owners can read issue history"
on public.issue_history for select to authenticated
using (
  exists (
    select 1 from public.issues
    join public.vehicles on vehicles.id = issues.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where issues.id = issue_history.issue_id
      and garages.owner_id = (select auth.uid())
  )
);

create function private.assert_issue_owner(requested_issue_id uuid)
returns public.issues
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select issues.* into owned_issue
  from public.issues
  join public.vehicles on vehicles.id = issues.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where issues.id = requested_issue_id
    and garages.owner_id = (select auth.uid());
  if owned_issue.id is null then
    raise no_data_found using message = 'Issue not found.';
  end if;
  return owned_issue;
end;
$$;

revoke all on function private.assert_issue_owner(uuid) from public;

create function public.create_issue(
  requested_vehicle_id uuid,
  issue_title text,
  issue_description text default null,
  issue_severity text default 'unassessed',
  issue_observed_date date default current_date,
  issue_observed_mileage integer default null,
  issue_component_area text default null,
  requested_inbox_item_id uuid default null
)
returns public.issues
language plpgsql security definer set search_path = ''
as $$
declare owned_vehicle public.vehicles;
declare owned_item public.inbox_items;
declare created_issue public.issues;
begin
  owned_vehicle := private.assert_vehicle_owner(requested_vehicle_id);
  if requested_inbox_item_id is not null then
    owned_item := private.assert_inbox_item_owner(requested_inbox_item_id);
    if owned_item.status <> 'active' then
      raise check_violation using message = 'Only active Inbox items can become Issues.';
    end if;
    if owned_item.vehicle_id is not null and owned_item.vehicle_id <> requested_vehicle_id then
      raise check_violation using message = 'Inbox and Issue vehicles must match.';
    end if;
  end if;

  insert into public.issues (
    vehicle_id, source_inbox_item_id, title, description, severity,
    observed_date, observed_mileage, component_area, source
  ) values (
    requested_vehicle_id, requested_inbox_item_id, trim(issue_title),
    nullif(trim(issue_description), ''), issue_severity,
    issue_observed_date, issue_observed_mileage,
    nullif(trim(issue_component_area), ''),
    case when requested_inbox_item_id is null then 'manual' else 'inbox' end
  ) returning * into created_issue;

  insert into public.issue_history (issue_id, event_type, status, details)
  values (created_issue.id, 'observed', created_issue.status, 'Issue observed.');

  if requested_inbox_item_id is not null then
    update public.inbox_items
    set status = 'processed', processed_destination_type = 'issue', processed_at = now()
    where id = requested_inbox_item_id;
    update public.attachments set issue_id = created_issue.id
    where inbox_item_id = requested_inbox_item_id;
  end if;
  return created_issue;
end;
$$;

create function public.get_issues(
  requested_vehicle_id uuid default null,
  include_closed boolean default false
)
returns setof public.issues
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  if requested_vehicle_id is not null then
    perform private.assert_vehicle_owner(requested_vehicle_id);
  end if;
  return query
  select issues.* from public.issues
  join public.vehicles on vehicles.id = issues.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where garages.owner_id = (select auth.uid())
    and (requested_vehicle_id is null or issues.vehicle_id = requested_vehicle_id)
    and (include_closed or issues.status not in ('resolved', 'dismissed'))
  order by issues.observed_date desc, issues.created_at desc, issues.id;
end;
$$;

create function public.get_issue_detail(requested_issue_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
begin
  owned_issue := private.assert_issue_owner(requested_issue_id);
  return jsonb_build_object(
    'issue', to_jsonb(owned_issue),
    'notes', coalesce((select jsonb_agg(to_jsonb(issue_notes) order by created_at, id)
      from public.issue_notes where issue_id = requested_issue_id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(to_jsonb(issue_history) order by occurred_at, id)
      from public.issue_history where issue_id = requested_issue_id), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(tasks) order by created_at, id)
      from public.tasks where issue_id = requested_issue_id), '[]'::jsonb),
    'source_inbox_item', (select to_jsonb(inbox_items) from public.inbox_items
      where id = owned_issue.source_inbox_item_id),
    'attachment_ids', coalesce((select to_jsonb(attachment_ids) from public.inbox_items
      where id = owned_issue.source_inbox_item_id), '[]'::jsonb)
  );
end;
$$;

create function public.set_issue_monitoring(
  requested_issue_id uuid,
  follow_up_date date default null,
  follow_up_mileage integer default null
)
returns public.issues
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
begin
  owned_issue := private.assert_issue_owner(requested_issue_id);
  if owned_issue.status in ('resolved', 'dismissed') then
    raise check_violation using message = 'Closed Issues cannot be monitored.';
  end if;
  if follow_up_date is null and follow_up_mileage is null then
    raise check_violation using message = 'Choose a follow-up date or mileage.';
  end if;
  update public.issues set status = 'monitoring', monitoring_on = follow_up_date,
    monitoring_mileage = follow_up_mileage
  where id = requested_issue_id returning * into owned_issue;
  insert into public.issue_history (issue_id, event_type, status, details)
  values (requested_issue_id, 'monitoring_started', 'monitoring', 'Monitoring follow-up set.');
  return owned_issue;
end;
$$;

create function public.add_issue_note(requested_issue_id uuid, note_body text)
returns public.issue_notes
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
declare created_note public.issue_notes;
begin
  owned_issue := private.assert_issue_owner(requested_issue_id);
  insert into public.issue_notes (issue_id, body)
  values (requested_issue_id, trim(note_body)) returning * into created_note;
  insert into public.issue_history (issue_id, event_type, status, details)
  values (requested_issue_id, 'note_added', owned_issue.status, 'Note added.');
  return created_note;
end;
$$;

create function public.create_task_from_issue(
  requested_issue_id uuid,
  task_title text,
  task_description text default null
)
returns public.tasks
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
declare created_task public.tasks;
begin
  owned_issue := private.assert_issue_owner(requested_issue_id);
  if owned_issue.status in ('resolved', 'dismissed') then
    raise check_violation using message = 'Closed Issues cannot create Tasks.';
  end if;
  insert into public.tasks (vehicle_id, issue_id, title, description)
  values (owned_issue.vehicle_id, requested_issue_id, trim(task_title),
    nullif(trim(task_description), '')) returning * into created_task;
  update public.issues set status = 'action_planned', monitoring_on = null,
    monitoring_mileage = null where id = requested_issue_id;
  insert into public.issue_history (issue_id, event_type, status, details)
  values (requested_issue_id, 'action_planned', 'action_planned', 'Task created: ' || created_task.title);
  return created_task;
end;
$$;

create function public.resolve_issue(requested_issue_id uuid)
returns public.issues
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
begin
  owned_issue := private.assert_issue_owner(requested_issue_id);
  if owned_issue.status in ('resolved', 'dismissed') then
    raise check_violation using message = 'Issue is already closed.';
  end if;
  update public.issues set status = 'resolved', resolved_at = now(),
    monitoring_on = null, monitoring_mileage = null
  where id = requested_issue_id returning * into owned_issue;
  insert into public.issue_history (issue_id, event_type, status, details)
  values (requested_issue_id, 'resolved', 'resolved', 'Issue resolved.');
  return owned_issue;
end;
$$;

create function public.dismiss_issue(requested_issue_id uuid)
returns public.issues
language plpgsql security definer set search_path = ''
as $$
declare owned_issue public.issues;
begin
  owned_issue := private.assert_issue_owner(requested_issue_id);
  if owned_issue.status in ('resolved', 'dismissed') then
    raise check_violation using message = 'Issue is already closed.';
  end if;
  update public.issues set status = 'dismissed', resolved_at = now(),
    monitoring_on = null, monitoring_mileage = null
  where id = requested_issue_id returning * into owned_issue;
  insert into public.issue_history (issue_id, event_type, status, details)
  values (requested_issue_id, 'dismissed', 'dismissed', 'Issue dismissed.');
  return owned_issue;
end;
$$;

revoke all on function public.create_issue(uuid, text, text, text, date, integer, text, uuid) from public;
revoke all on function public.get_issues(uuid, boolean) from public;
revoke all on function public.get_issue_detail(uuid) from public;
revoke all on function public.set_issue_monitoring(uuid, date, integer) from public;
revoke all on function public.add_issue_note(uuid, text) from public;
revoke all on function public.create_task_from_issue(uuid, text, text) from public;
revoke all on function public.resolve_issue(uuid) from public;
revoke all on function public.dismiss_issue(uuid) from public;

grant execute on function public.create_issue(uuid, text, text, text, date, integer, text, uuid) to authenticated;
grant execute on function public.get_issues(uuid, boolean) to authenticated;
grant execute on function public.get_issue_detail(uuid) to authenticated;
grant execute on function public.set_issue_monitoring(uuid, date, integer) to authenticated;
grant execute on function public.add_issue_note(uuid, text) to authenticated;
grant execute on function public.create_task_from_issue(uuid, text, text) to authenticated;
grant execute on function public.resolve_issue(uuid) to authenticated;
grant execute on function public.dismiss_issue(uuid) to authenticated;
