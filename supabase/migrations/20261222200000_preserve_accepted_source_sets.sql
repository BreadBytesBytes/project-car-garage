-- An exact retry can reuse accepted provenance; later calls cannot rewrite that source set.
create or replace function public.accept_sourced_work_plan_recommendation(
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
    if exists(select 1 from public.recommendation_feedback where recommendation_id=r.id
      and user_id=(select auth.uid()) and action='accepted')
      and not exists(select 1 from public.recommendation_knowledge_sources s where s.recommendation_id=r.id and s.claim_id=selected_claim_id) then
      raise check_violation using message='Keep the source set recorded by the original acceptance.';
    end if;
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
