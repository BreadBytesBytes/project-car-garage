-- Curated relationships are product metadata; inferred work never becomes a Task automatically.
create table public.knowledge_work_relationships (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.knowledge_claims(id) on delete cascade,
  planned_area text not null check(length(trim(planned_area)) between 1 and 200),
  related_area text not null check(length(trim(related_area)) between 1 and 200),
  reason text not null check(length(trim(reason)) between 1 and 500),
  unique(claim_id, planned_area, related_area)
);
alter table public.knowledge_work_relationships enable row level security;
revoke all on public.knowledge_work_relationships from anon, authenticated;
grant select on public.knowledge_work_relationships to authenticated;
grant all on public.knowledge_work_relationships to service_role;
create policy knowledge_work_relationships_read on public.knowledge_work_relationships
  for select to authenticated using(exists(
    select 1 from public.knowledge_claims c where c.id=claim_id
  ));
create trigger knowledge_work_relationship_guard before insert or update or delete
  on public.knowledge_work_relationships for each row execute function private.guard_knowledge_relation();
create function private.inherit_knowledge_work_relationships()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.knowledge_work_relationships(claim_id,planned_area,related_area,reason)
    select new.id,planned_area,related_area,reason from public.knowledge_work_relationships
    where claim_id=new.supersedes_id;
  return new;
end;
$$;
create trigger knowledge_work_version_copy after insert on public.knowledge_claims
  for each row execute function private.inherit_knowledge_work_relationships();
revoke all on function private.inherit_knowledge_work_relationships() from public,anon,authenticated;

create table public.recommendation_knowledge_sources (
  recommendation_id uuid not null references public.recommendations(id) on delete cascade,
  claim_id uuid not null references public.knowledge_claims(id),
  snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
  created_at timestamptz not null default now(),
  primary key(recommendation_id,claim_id)
);
alter table public.recommendation_knowledge_sources enable row level security;
revoke all on public.recommendation_knowledge_sources from anon, authenticated;
grant select on public.recommendation_knowledge_sources to authenticated;
create policy recommendation_knowledge_sources_owner_read on public.recommendation_knowledge_sources
  for select to authenticated using(exists(
    select 1 from public.recommendations r where r.id=recommendation_id
  ));

create function private.related_knowledge(requested_plan_id uuid, requested_task_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('claim', private.knowledge_detail(c.id),
    'reason', k.reason) order by c.id,k.id), '[]'::jsonb)
  from public.knowledge_work_relationships k
  join public.knowledge_claims c on c.id=k.claim_id and c.status='published'
  join public.tasks candidate on candidate.id=requested_task_id
  join public.work_plans p on p.id=requested_plan_id and p.vehicle_id=candidate.vehicle_id
  where lower(trim(candidate.component_area))=lower(trim(k.related_area)) and exists(
    select 1 from public.work_plan_tasks pt join public.tasks t on t.id=pt.task_id
    where pt.work_plan_id=p.id and t.vehicle_id=p.vehicle_id
      and lower(trim(t.component_area))=lower(trim(k.planned_area))
  );
$$;
revoke all on function private.related_knowledge(uuid,uuid) from public,anon,authenticated;

create function public.get_work_plan_knowledge_candidates(requested_work_plan_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.work_plans;
begin
  p:=private.assert_work_plan_owner(requested_work_plan_id);
  return jsonb_build_object('vehicle_id',p.vehicle_id,'candidates',coalesce((
    select jsonb_agg(to_jsonb(candidate)||jsonb_build_object('knowledge',
      private.related_knowledge(p.id,(candidate.candidate_task->>'id')::uuid)))
    from public.get_work_plan_recommendation_candidates(p.id) candidate
  ),'[]'::jsonb));
end;
$$;

create function public.accept_sourced_work_plan_recommendation(
  requested_recommendation_id uuid, requested_claim_ids uuid[]
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.recommendations; selected_claim_id uuid; detail jsonb;
begin
  r:=private.assert_recommendation_owner(requested_recommendation_id);
  -- Serialize exact retries and snapshot provenance in the same transaction as adding work.
  perform 1 from public.recommendations where id=r.id for update;
  if requested_claim_ids is null or cardinality(requested_claim_ids) not between 1 and 3
    or array_position(requested_claim_ids,null) is not null then
    raise check_violation using message='Choose one to three cited Knowledge claims.';
  end if;
  foreach selected_claim_id in array requested_claim_ids loop
    if exists(select 1 from public.recommendation_knowledge_sources s
      where s.recommendation_id=r.id and s.claim_id=selected_claim_id) then continue; end if;
    select item->'claim' into detail from jsonb_array_elements(
      private.related_knowledge(r.context_id,r.candidate_task_id)) item
      where item->'claim'->'claim'->>'id'=selected_claim_id::text limit 1;
    if detail is null then raise check_violation using message='Knowledge changed; reload suggestions before adding work.'; end if;
    insert into public.recommendation_knowledge_sources(recommendation_id,claim_id,snapshot)
      values(r.id,selected_claim_id,detail);
  end loop;
  return public.accept_work_plan_recommendation(r.id);
end;
$$;

create function private.task_knowledge_sources(requested_task_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('claimId', s.claim_id,
    'title',s.snapshot->'claim'->>'title','version',(s.snapshot->'claim'->>'version')::integer,
    'urls',coalesce((select jsonb_agg(item->'source'->>'url') from jsonb_array_elements(s.snapshot->'sources') item),'[]'::jsonb),
    'snapshot',s.snapshot) order by s.claim_id),'[]'::jsonb)
  from (select distinct on (s.claim_id) s.* from public.recommendation_knowledge_sources s
    join public.recommendations r on r.id=s.recommendation_id
    where r.candidate_task_id=requested_task_id
    order by s.claim_id,s.created_at) s;
$$;
revoke all on function private.task_knowledge_sources(uuid) from public,anon,authenticated;

alter function public.get_task_detail(uuid) set schema private;
revoke all on function private.get_task_detail(uuid) from public,anon,authenticated;
create function public.get_task_detail(requested_task_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare detail jsonb;
begin
  detail:=private.get_task_detail(requested_task_id);
  return detail||jsonb_build_object('knowledge_sources',private.task_knowledge_sources(requested_task_id));
end;
$$;

alter table public.work_record_tasks add column knowledge_sources jsonb not null default '[]'::jsonb
  check(jsonb_typeof(knowledge_sources)='array');
create function private.snapshot_work_task_knowledge()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.knowledge_sources:=private.task_knowledge_sources(new.task_id);
  return new;
end;
$$;
create trigger work_record_task_knowledge_snapshot before insert on public.work_record_tasks
  for each row execute function private.snapshot_work_task_knowledge();
revoke all on function private.snapshot_work_task_knowledge() from public,anon,authenticated;
revoke all on function public.get_work_plan_knowledge_candidates(uuid),
  public.accept_sourced_work_plan_recommendation(uuid,uuid[]),public.get_task_detail(uuid)
  from public,anon,authenticated;
grant execute on function public.get_work_plan_knowledge_candidates(uuid),
  public.accept_sourced_work_plan_recommendation(uuid,uuid[]),public.get_task_detail(uuid) to authenticated;
