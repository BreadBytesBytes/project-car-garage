-- Product curation is separate from private garage data. No client publication rights.
create table public.knowledge_sources (
 id uuid primary key default gen_random_uuid(), title text not null check(length(trim(title)) between 1 and 200),
 url text not null check(length(url)<=2048 and url ~ '^https?://[^[:space:]]+$'),
 source_type text not null check(source_type in ('oem','component_manufacturer','government','professional_technical','community','individual')),
 publisher text not null check(length(trim(publisher)) between 1 and 200),
 source_version text not null check(length(trim(source_version)) between 1 and 200),
 created_at timestamptz not null default now()
);
create table public.knowledge_claims (
 id uuid primary key default gen_random_uuid(), series_id uuid not null default gen_random_uuid(), version integer not null default 1 check(version>0),
 supersedes_id uuid references public.knowledge_claims(id),
 title text not null check(length(trim(title)) between 1 and 200), body text not null check(length(trim(body)) between 1 and 10000),
 kind text not null check(kind in ('known_issue','maintenance','reference')),
 safety_critical boolean not null default false,
 evidence text not null default 'unverified' check(evidence in ('high','moderate','limited','unverified')),
 status text not null default 'draft' check(status in ('draft','review','published','retired')),
 review_notes text check(length(review_notes)<=4000), reviewed_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(series_id,version)
);
create table public.knowledge_claim_sources (
 claim_id uuid not null references public.knowledge_claims(id) on delete cascade,
 source_id uuid not null references public.knowledge_sources(id),
 stance text not null check(stance in ('supports','contradicts','context')),
 citation text not null check(length(trim(citation)) between 1 and 2000),
 primary key(claim_id,source_id)
);
create table public.knowledge_applicability (
 id uuid primary key default gen_random_uuid(), claim_id uuid not null references public.knowledge_claims(id) on delete cascade,
 group_key text not null default 'default' check(length(trim(group_key)) between 1 and 100),
 dimension text not null check(dimension in ('platform','chassis','engine','transmission','modification','usage')),
 value text not null check(length(trim(value)) between 1 and 200),
 manufacturer text check(length(trim(manufacturer)) between 1 and 200),
 year_from integer check(year_from between 1886 and 9999), year_to integer check(year_to between 1886 and 9999),
 match_level text not null default 'exact' check(match_level in ('exact','likely','related')),
 check(year_from is null or year_to is null or year_from<=year_to)
);
create index knowledge_applicability_claim_idx on public.knowledge_applicability(claim_id);
create index knowledge_claim_sources_source_idx on public.knowledge_claim_sources(source_id);
alter table public.knowledge_sources enable row level security;
alter table public.knowledge_claims enable row level security;
alter table public.knowledge_claim_sources enable row level security;
alter table public.knowledge_applicability enable row level security;
revoke all on public.knowledge_sources,public.knowledge_claims,public.knowledge_claim_sources,public.knowledge_applicability from anon,authenticated;
grant select on public.knowledge_sources,public.knowledge_claims,public.knowledge_claim_sources,public.knowledge_applicability to authenticated;
grant all on public.knowledge_sources,public.knowledge_claims,public.knowledge_claim_sources,public.knowledge_applicability to service_role;
create policy knowledge_published_read on public.knowledge_claims for select to authenticated using(status in ('published','retired'));
create policy knowledge_citations_read on public.knowledge_claim_sources for select to authenticated using(exists(select 1 from public.knowledge_claims c where c.id=claim_id));
create policy knowledge_applicability_read on public.knowledge_applicability for select to authenticated using(exists(select 1 from public.knowledge_claims c where c.id=claim_id));
create policy knowledge_sources_read on public.knowledge_sources for select to authenticated using(exists(select 1 from public.knowledge_claim_sources s where s.source_id=id));

create function private.guard_knowledge_claim()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if old.status in ('published','retired') then raise check_violation using message='Retire published Knowledge instead of deleting its history.'; end if;
  return old;
 end if;
 if tg_op='INSERT' then
  if new.status<>'draft' or new.evidence<>'unverified' or new.reviewed_at is not null then raise check_violation using message='New claims start as unverified drafts.'; end if;
  return new;
 end if;
 if old.status in ('published','retired') then
  if not(old.status='published' and new.status='retired' and
   (to_jsonb(new)-'status'-'updated_at')=(to_jsonb(old)-'status'-'updated_at')) then
   raise check_violation using message='Create a new draft version to change published Knowledge.';
  end if;
  return new;
 end if;
 if new.status not in ('draft','review','published') or (new.status='published' and old.status<>'review') then raise check_violation; end if;
 if new.status='draft' then new.evidence:='unverified';new.reviewed_at:=null;new.review_notes:=null; end if;
 if old.status='review' and new.status<>'draft' and
   (to_jsonb(new)-'status'-'evidence'-'review_notes'-'reviewed_at'-'updated_at') is distinct from
   (to_jsonb(old)-'status'-'evidence'-'review_notes'-'reviewed_at'-'updated_at') then
   raise check_violation using message='Return to Draft and review changed claim content.';
 end if;
 if new.status in ('review','published') and (new.reviewed_at is null or nullif(trim(new.review_notes),'') is null) then
  raise check_violation using message='Record a human curation review.';
 end if;
 if new.status='published' then
  if new.evidence='unverified' or not exists(select 1 from public.knowledge_claim_sources where claim_id=new.id and stance='supports')
   or not exists(select 1 from public.knowledge_applicability where claim_id=new.id) then
   raise check_violation using message='Publication requires reviewed evidence, supporting citations and applicability.';
  end if;
  if (new.evidence='high' or new.safety_critical) and not exists(
   select 1 from public.knowledge_claim_sources cs join public.knowledge_sources s on s.id=cs.source_id
   where cs.claim_id=new.id and cs.stance='supports' and s.source_type in ('oem','component_manufacturer','government')) then
   raise check_violation using message='High or safety-critical claims require an authoritative supporting source.';
  end if;
  if new.safety_critical and new.evidence<>'high' then raise check_violation using message='Safety-critical publication requires High evidence and authoritative procedures.'; end if;
 end if;
 return new;
end;
$$;
create trigger knowledge_claim_guard before insert or update or delete on public.knowledge_claims for each row execute function private.guard_knowledge_claim();
create trigger knowledge_claim_updated before update on public.knowledge_claims for each row execute function private.set_updated_at();

create function private.guard_knowledge_relation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' and exists(select 1 from public.knowledge_claims where id=old.claim_id and status in ('review','published','retired')) then raise check_violation using message='Return to Draft or create a new version to change citations/applicability.'; end if;
 if tg_op<>'DELETE' and exists(select 1 from public.knowledge_claims where id=new.claim_id and status in ('review','published','retired')) then raise check_violation using message='Return to Draft or create a new version to change citations/applicability.'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end;
$$;
create trigger knowledge_citation_guard before insert or update or delete on public.knowledge_claim_sources for each row execute function private.guard_knowledge_relation();
create trigger knowledge_applicability_guard before insert or update or delete on public.knowledge_applicability for each row execute function private.guard_knowledge_relation();
create function private.guard_knowledge_source()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.knowledge_claim_sources cs join public.knowledge_claims c on c.id=cs.claim_id where cs.source_id=old.id and c.status in ('review','published','retired')) then raise check_violation using message='Keep reviewed source metadata; curate a new source version.'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end;
$$;
create trigger knowledge_source_guard before update or delete on public.knowledge_sources for each row execute function private.guard_knowledge_source();

create function public.review_knowledge_claim(requested_claim_id uuid, evidence_label text, review_summary text)
returns public.knowledge_claims language plpgsql security definer set search_path='' as $$
declare c public.knowledge_claims;
begin
 select * into c from public.knowledge_claims where id=requested_claim_id for update;
 if not found then raise no_data_found; end if;
 if c.status not in ('draft','review') then raise check_violation; end if;
 update public.knowledge_claims set status='review',evidence=evidence_label,review_notes=review_summary,reviewed_at=clock_timestamp() where id=c.id returning * into c;
 return c;
end;
$$;
create function public.publish_reviewed_claim(requested_claim_id uuid)
returns public.knowledge_claims language plpgsql security definer set search_path='' as $$
declare c public.knowledge_claims;
begin
 select * into c from public.knowledge_claims where id=requested_claim_id;
 if not found then raise no_data_found; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.series_id::text,0));
 select * into c from public.knowledge_claims where id=requested_claim_id for update;
 if c.status='published' then return c; end if;
 if c.status<>'review' then raise check_violation using message='Review a draft before publication.'; end if;
 update public.knowledge_claims set status='retired' where series_id=c.series_id and status='published';
 update public.knowledge_claims set status='published' where id=c.id returning * into c;
 return c;
end;
$$;
create function public.version_knowledge_claim(requested_claim_id uuid, new_claim_id uuid)
returns public.knowledge_claims language plpgsql security definer set search_path='' as $$
declare c public.knowledge_claims; v public.knowledge_claims;
begin
 select * into c from public.knowledge_claims where id=requested_claim_id;
 if not found then raise no_data_found; end if;
 if c.status not in ('published','retired') then raise check_violation; end if;
 perform pg_advisory_xact_lock(hashtextextended(c.series_id::text,0));
 insert into public.knowledge_claims(id,series_id,version,supersedes_id,title,body,kind,safety_critical)
 select new_claim_id,c.series_id,max(version)+1,c.id,c.title,c.body,c.kind,c.safety_critical from public.knowledge_claims where series_id=c.series_id returning * into v;
 insert into public.knowledge_claim_sources select v.id,source_id,stance,citation from public.knowledge_claim_sources where claim_id=c.id;
 insert into public.knowledge_applicability(claim_id,group_key,dimension,value,manufacturer,year_from,year_to,match_level)
 select v.id,group_key,dimension,value,manufacturer,year_from,year_to,match_level from public.knowledge_applicability where claim_id=c.id;
 return v;
end;
$$;
create function public.retire_knowledge_claim(requested_claim_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin update public.knowledge_claims set status='retired' where id=requested_claim_id and status='published'; end;
$$;
revoke all on function public.review_knowledge_claim(uuid,text,text),public.publish_reviewed_claim(uuid),public.version_knowledge_claim(uuid,uuid),public.retire_knowledge_claim(uuid) from public,anon,authenticated;
grant execute on function public.review_knowledge_claim(uuid,text,text),public.publish_reviewed_claim(uuid),public.version_knowledge_claim(uuid,uuid),public.retire_knowledge_claim(uuid) to service_role;

create function private.knowledge_detail(requested_claim_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('claim',to_jsonb(c),
 'sources',coalesce((select jsonb_agg(jsonb_build_object('source',to_jsonb(s),'stance',cs.stance,'citation',cs.citation) order by s.id) from public.knowledge_claim_sources cs join public.knowledge_sources s on s.id=cs.source_id where cs.claim_id=c.id),'[]'::jsonb),
 'applicability',coalesce((select jsonb_agg(to_jsonb(a) order by a.group_key,a.id) from public.knowledge_applicability a where a.claim_id=c.id),'[]'::jsonb)) from public.knowledge_claims c where c.id=requested_claim_id;
$$;
create function public.get_knowledge_claims(search_text text default '')
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if search_text is null or length(search_text)>200 then raise check_violation; end if;
 return coalesce((select jsonb_agg(private.knowledge_detail(c.id) order by c.title,c.id) from public.knowledge_claims c
 where c.status='published' and (trim(search_text)='' or to_tsvector('pg_catalog.english',c.title||' '||c.body) @@ websearch_to_tsquery('pg_catalog.english',search_text) or strpos(lower(c.title||' '||c.body),lower(trim(search_text)))>0)),'[]'::jsonb);
end;
$$;
create function public.get_knowledge_claim(requested_claim_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if not exists(select 1 from public.knowledge_claims where id=requested_claim_id and status in ('published','retired')) then raise no_data_found; end if;
 return private.knowledge_detail(requested_claim_id);
end;
$$;
revoke all on function public.get_knowledge_claims(text),public.get_knowledge_claim(uuid) from public,anon,authenticated;
grant execute on function public.get_knowledge_claims(text),public.get_knowledge_claim(uuid) to authenticated;
revoke all on function private.guard_knowledge_claim(),private.guard_knowledge_relation(),private.guard_knowledge_source(),private.knowledge_detail(uuid) from public,anon,authenticated;
