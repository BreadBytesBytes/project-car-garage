-- Acceptance must serialize with completion; an old suggestion cannot edit completed work.
alter function public.accept_work_plan_recommendation(uuid) set schema private;
revoke all on function private.accept_work_plan_recommendation(uuid) from public,anon,authenticated;
create function public.accept_work_plan_recommendation(requested_recommendation_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.recommendations; p public.work_plans;
begin
  r:=private.assert_recommendation_owner(requested_recommendation_id);
  p:=private.assert_work_plan_owner(r.context_id);
  perform pg_advisory_xact_lock(hashtextextended(p.id::text,0));
  select * into p from public.work_plans where id=p.id;
  if p.status='completed' then
    if exists(select 1 from public.work_plan_tasks where work_plan_id=p.id and task_id=r.candidate_task_id)
      and exists(select 1 from public.recommendation_feedback where recommendation_id=r.id
        and user_id=(select auth.uid()) and action='accepted') then
      return public.get_work_plan_detail(p.id);
    end if;
    raise check_violation using message='Completed Work Plans cannot accept new work.';
  end if;
  return private.accept_work_plan_recommendation(r.id);
end;
$$;
revoke all on function public.accept_work_plan_recommendation(uuid) from public,anon,authenticated;
grant execute on function public.accept_work_plan_recommendation(uuid) to authenticated;

create or replace function public.get_work_plan_knowledge_candidates(requested_work_plan_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.work_plans;
begin
  p:=private.assert_work_plan_owner(requested_work_plan_id);
  if p.status='completed' then
    return jsonb_build_object('vehicle_id',p.vehicle_id,'candidates','[]'::jsonb);
  end if;
  return jsonb_build_object('vehicle_id',p.vehicle_id,'candidates',coalesce((
    select jsonb_agg(to_jsonb(candidate)||jsonb_build_object('knowledge',
      private.related_knowledge(p.id,(candidate.candidate_task->>'id')::uuid)))
    from public.get_work_plan_recommendation_candidates(p.id) candidate
  ),'[]'::jsonb));
end;
$$;
