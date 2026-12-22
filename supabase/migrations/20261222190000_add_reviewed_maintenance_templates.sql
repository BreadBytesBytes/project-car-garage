create table public.knowledge_maintenance_templates (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.knowledge_claims(id) on delete cascade,
  title text not null check(length(trim(title)) between 1 and 200),
  usage_mode text not null check(usage_mode in ('street','track')),
  kind text not null check(kind in ('service','inspection')),
  target_component_type text check(target_component_type='engine'),
  unique(claim_id,title)
);
alter table public.knowledge_maintenance_templates enable row level security;
revoke all on public.knowledge_maintenance_templates from anon,authenticated;
grant select on public.knowledge_maintenance_templates to authenticated;
grant all on public.knowledge_maintenance_templates to service_role;
create policy knowledge_maintenance_templates_read on public.knowledge_maintenance_templates
  for select to authenticated using(exists(select 1 from public.knowledge_claims c where c.id=claim_id));
create trigger knowledge_maintenance_template_guard before insert or update or delete
  on public.knowledge_maintenance_templates for each row execute function private.guard_knowledge_relation();
create function private.inherit_knowledge_maintenance_templates()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.knowledge_maintenance_templates(claim_id,title,usage_mode,kind,target_component_type)
    select new.id,title,usage_mode,kind,target_component_type from public.knowledge_maintenance_templates
    where claim_id=new.supersedes_id;
  return new;
end;
$$;
create trigger knowledge_maintenance_version_copy after insert on public.knowledge_claims
  for each row execute function private.inherit_knowledge_maintenance_templates();
revoke all on function private.inherit_knowledge_maintenance_templates() from public,anon,authenticated;

-- Both templates create manual routines only after an explicit Save; source claims remain Draft.
insert into public.knowledge_maintenance_templates(id,claim_id,title,usage_mode,kind,target_component_type) values
('b5400000-0000-4000-8000-000000000001','b5100000-0000-4000-8000-000000000001','Street FR-S / FA20 source review','street','service','engine'),
('b5400000-0000-4000-8000-000000000002','b5100000-0000-4000-8000-000000000006','Track Day preparation review','track','inspection',null);
create function public.get_knowledge_maintenance_templates()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if (select auth.uid()) is null then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('template',to_jsonb(t),'claim',private.knowledge_detail(c.id)) order by t.title,t.id)
    from public.knowledge_maintenance_templates t join public.knowledge_claims c on c.id=t.claim_id and c.status='published'),'[]'::jsonb);
end;
$$;
revoke all on function public.get_knowledge_maintenance_templates() from public,anon,authenticated;
grant execute on function public.get_knowledge_maintenance_templates() to authenticated;

-- A lost response must not create duplicate routines or pending instances on retry.
alter table public.maintenance_rules add column creation_request_id uuid unique,
  add column creation_request_input jsonb,
  add constraint maintenance_creation_pair check((creation_request_id is null)=(creation_request_input is null));
create function public.create_maintenance_rule_once(
  requested_creation_id uuid, requested_vehicle_id uuid, rule_title text, rule_kind text, rule_origin text,
  rule_source_label text, rule_source_url text, rule_source_version text, rule_schedule jsonb, rule_component_id uuid default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare stored public.maintenance_rules; input jsonb; result jsonb; instance_id uuid;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  if requested_creation_id is null then raise check_violation using message='A creation request ID is required.'; end if;
  input:=jsonb_build_object('vehicle',requested_vehicle_id,'title',trim(rule_title),'kind',rule_kind,
    'origin',rule_origin,'label',trim(rule_source_label),'url',nullif(trim(rule_source_url),''),
    'version',trim(rule_source_version),'schedule',rule_schedule,'component',rule_component_id);
  perform pg_advisory_xact_lock(hashtextextended(requested_creation_id::text,19));
  select * into stored from public.maintenance_rules where creation_request_id=requested_creation_id;
  if stored.id is not null then
    if stored.vehicle_id<>requested_vehicle_id or stored.creation_request_input<>input then
      raise unique_violation using message='This save already created a different routine. Reload before editing it.';
    end if;
    select id into instance_id from public.maintenance_instances where rule_id=stored.id
      order by (status='pending') desc,created_at desc,id limit 1;
    return private.maintenance_item(instance_id);
  end if;
  result:=public.create_maintenance_rule(requested_vehicle_id,rule_title,rule_kind,rule_origin,
    rule_source_label,rule_source_url,rule_source_version,rule_schedule,rule_component_id);
  update public.maintenance_rules set creation_request_id=requested_creation_id,creation_request_input=input
    where id=(result->'rule'->>'id')::uuid;
  return result;
end;
$$;
revoke all on function public.create_maintenance_rule_once(uuid,uuid,text,text,text,text,text,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.create_maintenance_rule_once(uuid,uuid,text,text,text,text,text,text,jsonb,uuid) to authenticated;
