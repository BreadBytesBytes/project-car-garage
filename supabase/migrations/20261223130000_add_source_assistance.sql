-- Text is supplied deliberately by an administrator; no crawler or URL fetcher is introduced.
create table private.ai_source_text (
 source_id uuid primary key references public.knowledge_sources(id) on delete cascade,
 body text not null check(length(trim(body)) between 1 and 20000),
 revision integer not null default 1 check(revision>0), updated_at timestamptz not null default now()
);
revoke all on private.ai_source_text from public,anon,authenticated;

create function public.get_ai_operation_settings()
returns jsonb language plpgsql security definer set search_path='' as $$
declare project_enabled boolean;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 select a.enabled into project_enabled from private.ai_policy a where singleton;
 return (select jsonb_object_agg(operation,jsonb_build_object('model',case when project_enabled and p.enabled then model end,
 'configured',project_enabled and p.enabled and model is not null and
 case when operation='transcription' then audio_usd_per_minute is not null else input_usd_per_million is not null and output_usd_per_million is not null end)) from private.ai_operation_policy p);
end;
$$;
create function public.get_ai_assistance_context(requested_owner_id uuid,requested_operation text,requested_kind text,requested_target_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; c public.knowledge_claims; r public.private_references; s public.knowledge_sources; p public.work_plans; candidates jsonb; previous_sub text;
begin
 if not exists(select 1 from public.profiles where id=requested_owner_id) then raise insufficient_privilege; end if;
 if requested_operation='source_summary' and requested_kind='reference' then
  select ref.* into r from public.private_references ref join public.garages g on g.id=ref.garage_id
   where ref.id=requested_target_id and g.owner_id=requested_owner_id and ref.archived_at is null;
  if r.id is null then raise no_data_found; end if;
  if r.url is null or nullif(trim(r.notes),'') is null then return jsonb_build_object('status','sources_missing'); end if;
  result:=jsonb_build_object('kind','reference','evidence','unverified','revision',r.revision,
   'sources',jsonb_build_array(jsonb_build_object('id',r.id,'title',r.title,'url',r.url,'text',left(r.notes,1600))));
 elsif requested_operation='source_summary' and requested_kind='knowledge' then
  select * into c from public.knowledge_claims where id=requested_target_id and status='published';
  if c.id is null then raise no_data_found; end if;
  if c.safety_critical then return jsonb_build_object('status','safety_source_only'); end if;
  select jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'url',q.url,'text',q.body,'revision',q.revision)) into result from (
   select src.id,src.title,src.url,left(t.body,1600) body,t.revision from public.knowledge_claim_sources cs
   join public.knowledge_sources src on src.id=cs.source_id join private.ai_source_text t on t.source_id=src.id
   where cs.claim_id=c.id order by src.id limit 3) q;
  if result is null then return jsonb_build_object('status','sources_missing'); end if;
  result:=jsonb_build_object('kind','knowledge','evidence',c.evidence,'version',c.version,'sources',result);
 elsif requested_operation='knowledge_draft' and requested_kind='source' then
  if not exists(select 1 from auth.users where id=requested_owner_id and raw_app_meta_data->>'garage_curator'='true') then raise insufficient_privilege; end if;
  select * into s from public.knowledge_sources where id=requested_target_id;
  if s.id is null then raise no_data_found; end if;
  select jsonb_build_object('kind','source','evidence','unverified','sources',jsonb_build_array(
   jsonb_build_object('id',s.id,'title',s.title,'url',s.url,'text',left(t.body,1600),'revision',t.revision))) into result
   from private.ai_source_text t where source_id=s.id;
  if result is null then return jsonb_build_object('status','sources_missing'); end if;
 elsif requested_operation='related_reasoning' and requested_kind='work_plan' then
  select w.* into p from public.work_plans w join public.vehicles v on v.id=w.vehicle_id join public.garages g on g.id=v.garage_id
   where w.id=requested_target_id and g.owner_id=requested_owner_id and v.archived_at is null and w.status<>'completed';
  if p.id is null then raise no_data_found; end if;
  -- These persisted candidates are populated by the existing deterministic recommendation path first.
  if not exists(select 1 from public.recommendations where context_type='work_plan' and context_id=p.id) then
   return jsonb_build_object('status','deterministic_first'); end if;
  -- The service acts for the already verified owner only within this transaction, reusing the existing deterministic rules.
  previous_sub:=current_setting('request.jwt.claim.sub',true);
  perform set_config('request.jwt.claim.sub',requested_owner_id::text,true);
  candidates:=public.get_work_plan_knowledge_candidates(p.id)->'candidates';
  perform set_config('request.jwt.claim.sub',coalesce(previous_sub,''),true);
  result:=jsonb_build_object('kind','work_plan','planned',coalesce((select jsonb_agg(to_jsonb(q)) from (
   select t.id,left(t.title,200) title,left(coalesce(t.description,''),300) description from public.work_plan_tasks pt
   join public.tasks t on t.id=pt.task_id where pt.work_plan_id=p.id order by pt.sequence,t.id limit 3) q),'[]'::jsonb),
   'candidates',coalesce((select jsonb_agg(to_jsonb(q)) from (
    select x->>'recommendation_id' id,x->'candidate_task'->>'id' task_id,left(x->'candidate_task'->>'title',200) title,
    left(coalesce(x->'candidate_task'->>'description',''),300) description from jsonb_array_elements(candidates) x
    where not coalesce((x->>'same_access_area')::boolean,false) and not coalesce((x->>'maintenance_due')::boolean,false)
    and not coalesce((x->>'owned_related_part')::boolean,false) and not coalesce((x->>'known_task_relation')::boolean,false)
    and not coalesce((x->>'high_severity_issue')::boolean,false) and not coalesce((x->>'upcoming_event')::boolean,false)
    and x->>'feedback_action' is null and jsonb_array_length(coalesce(x->'knowledge','[]'::jsonb))=0
    order by x->>'recommendation_id' limit 5) q),'[]'::jsonb));
 else raise check_violation;
 end if;
 return result;
end;
$$;

create function public.finish_ai_assistance(request_id uuid,measured_input_tokens integer,measured_output_tokens integer,validated_output jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.ai_usage; context jsonb; kind text; item jsonb; source jsonb; result jsonb; claim_id uuid; quote text;
begin
 perform 1 from private.ai_policy where singleton for update;
 select * into strict r from public.ai_usage where id=request_id and operation in ('source_summary','knowledge_draft','related_reasoning') for update;
 if r.status<>'reserved' then return jsonb_build_object('status','already_finished'); end if;
 if measured_input_tokens is null or measured_output_tokens is null or measured_input_tokens not between 0 and r.reserved_input_tokens
 or measured_output_tokens not between 0 and r.max_output_tokens or validated_output is null then
  update public.ai_usage set status='failed',finished_at=now() where id=request_id; return jsonb_build_object('status','unavailable');
 end if;
 result:=validated_output;
 if r.operation='knowledge_draft' then
  context:=public.get_ai_assistance_context(r.owner_id,'knowledge_draft','source',r.target_id);
  source:=context->'sources'->0; quote:=validated_output->'excerpts'->0->>'quote';
  if jsonb_array_length(validated_output->'excerpts')<>1 or source is null or nullif(trim(quote),'') is null
   or position(quote in (source->>'text'))=0 or validated_output->'excerpts'->0->>'sourceId'<>r.target_id::text then raise check_violation; end if;
  claim_id:=r.id;
  insert into public.knowledge_claims(id,title,body,kind,safety_critical) values(claim_id,left('Candidate: '||(source->>'title'),200),quote,'reference',true);
  insert into public.knowledge_claim_sources(claim_id,source_id,stance,citation) values(claim_id,r.target_id,'context','AI-selected excerpt from administrator-supplied text. Human verification against the original is required; AI contributes zero evidence.');
  result:=result||jsonb_build_object('claimId',claim_id,'status','draft','evidence','unverified');
 end if;
 update public.ai_usage set status='completed',input_tokens=measured_input_tokens,output_tokens=measured_output_tokens,
 estimated_usd=ceil(measured_input_tokens*r.input_rate+measured_output_tokens*r.output_rate)/1000000,finished_at=now() where id=request_id;
 insert into private.ai_cache(owner_id,cache_key,output,expires_at) values(r.owner_id,r.cache_key,result,now()+interval '30 days')
 on conflict(owner_id,cache_key) do update set output=excluded.output,expires_at=excluded.expires_at;
 return jsonb_build_object('status','completed','output',result);
end;
$$;
revoke all on function public.get_ai_operation_settings(),public.get_ai_assistance_context(uuid,text,text,uuid),public.finish_ai_assistance(uuid,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.get_ai_operation_settings() to authenticated;
grant execute on function public.get_ai_assistance_context(uuid,text,text,uuid),public.finish_ai_assistance(uuid,integer,integer,jsonb) to service_role;

-- Cached administrative results report the real current lifecycle; reviewed/removed drafts are never recreated implicitly.
create or replace function public.get_ai_cached_result(requested_owner_id uuid,requested_cache_key text)
returns jsonb language sql security definer set search_path='' as $$
 select case when c.output ? 'claimId' then c.output||jsonb_build_object(
 'status',coalesce((select status from public.knowledge_claims where id=(c.output->>'claimId')::uuid),'removed'),
 'evidence',(select evidence from public.knowledge_claims where id=(c.output->>'claimId')::uuid)) else c.output end
 from private.ai_cache c where owner_id=requested_owner_id and cache_key=requested_cache_key and expires_at>now()
$$;

create or replace function public.finish_ai_request(request_id uuid,requested_input_tokens integer,requested_output_tokens integer,validated_output jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r public.ai_usage; estimate numeric;
begin
 perform 1 from private.ai_policy where singleton for update;
 select * into strict r from public.ai_usage where id=request_id for update;
 if r.operation<>'inbox_classification' then raise check_violation using message='Use the operation-specific settlement.'; end if;
 if r.status<>'reserved' then return; end if;
 if requested_input_tokens is null or requested_output_tokens is null or validated_output is null
 or requested_input_tokens not between 0 and r.reserved_input_tokens or requested_output_tokens not between 0 and r.max_output_tokens then
  update public.ai_usage set status='failed',finished_at=now() where id=request_id; return;
 end if;
 estimate:=ceil(requested_input_tokens*r.input_rate+requested_output_tokens*r.output_rate)/1000000;
 update public.ai_usage set status='completed',input_tokens=requested_input_tokens,output_tokens=requested_output_tokens,
 estimated_usd=estimate,finished_at=now() where id=request_id;
 insert into private.ai_cache(owner_id,cache_key,output,expires_at) values(r.owner_id,r.cache_key,validated_output,now()+interval '30 days')
 on conflict(owner_id,cache_key) do update set output=excluded.output,expires_at=excluded.expires_at;
end;
$$;
