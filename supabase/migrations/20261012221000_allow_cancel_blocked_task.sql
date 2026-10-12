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
  if requested_status not in ('blocked', 'canceled') and (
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
