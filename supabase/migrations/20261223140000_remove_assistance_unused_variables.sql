-- Preserve deployed migrations; remove unused local declarations only.
create or replace function public.finish_ai_assistance(request_id uuid,measured_input_tokens integer,measured_output_tokens integer,validated_output jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.ai_usage; context jsonb; source jsonb; result jsonb; claim_id uuid; quote text;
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
