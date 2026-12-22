-- Serialize citation/applicability/source edits against review and publication.
-- The existing owner assertion helpers are VOLATILE; the list RPC must agree.
alter function public.get_private_references(uuid,uuid,boolean,text) volatile;
create or replace function private.guard_knowledge_relation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='knowledge_claim_sources' then
  perform s.id from public.knowledge_sources s
  where s.id=case when tg_op='INSERT' then new.source_id else old.source_id end
     or s.id=case when tg_op='DELETE' then old.source_id else new.source_id end
  order by s.id for update;
 end if;
 perform c.id from public.knowledge_claims c
 where c.id=case when tg_op='INSERT' then new.claim_id else old.claim_id end
    or c.id=case when tg_op='DELETE' then old.claim_id else new.claim_id end
 order by c.id for update;
 if tg_op<>'INSERT' and exists(select 1 from public.knowledge_claims where id=old.claim_id and status in ('review','published','retired')) then raise check_violation using message='Return to Draft or create a new version to change citations/applicability.'; end if;
 if tg_op<>'DELETE' and exists(select 1 from public.knowledge_claims where id=new.claim_id and status in ('review','published','retired')) then raise check_violation using message='Return to Draft or create a new version to change citations/applicability.'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end;
$$;
create or replace function private.guard_knowledge_source()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform c.id from public.knowledge_claim_sources cs join public.knowledge_claims c on c.id=cs.claim_id
 where cs.source_id=old.id order by c.id for update of c;
 if exists(select 1 from public.knowledge_claim_sources cs join public.knowledge_claims c on c.id=cs.claim_id where cs.source_id=old.id and c.status in ('review','published','retired')) then raise check_violation using message='Keep reviewed source metadata; curate a new source version.'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end;
$$;
