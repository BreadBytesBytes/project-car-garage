-- AI is disabled at the project boundary until an administrator configures a model and verified pricing.
create table private.ai_policy (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 monthly_budget_usd numeric(12,6) not null default 5 check(monthly_budget_usd between 0 and 100),
 model text check(model is null or length(trim(model)) between 1 and 100),
 input_usd_per_million numeric(12,6) check(input_usd_per_million > 0),
 output_usd_per_million numeric(12,6) check(output_usd_per_million > 0),
 max_input_bytes integer not null default 8000 check(max_input_bytes between 1 and 8000),
 max_output_tokens integer not null default 400 check(max_output_tokens between 32 and 400)
);
insert into private.ai_policy(singleton) values(true);
alter table public.profiles add column ai_mode text not null default 'on_demand' check(ai_mode in ('off','on_demand'));

create table public.ai_usage (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 operation text not null check(operation='inbox_classification'), model text not null,
 cache_key text not null check(cache_key ~ '^[a-f0-9]{64}$'),
 input_bytes integer not null check(input_bytes between 1 and 8000),
 reserved_input_tokens integer not null, max_output_tokens integer not null,
 input_rate numeric(12,6) not null, output_rate numeric(12,6) not null,
 reserved_usd numeric(12,6) not null check(reserved_usd > 0),
 estimated_usd numeric(12,6) check(estimated_usd >= 0),
 input_tokens integer check(input_tokens >= 0), output_tokens integer check(output_tokens >= 0),
 status text not null default 'reserved' check(status in ('reserved','completed','failed')),
 created_at timestamptz not null default now(), finished_at timestamptz
);
create index ai_usage_month_idx on public.ai_usage(created_at);
create index ai_usage_owner_idx on public.ai_usage(owner_id,created_at);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon,authenticated;
grant select on public.ai_usage to authenticated;
create policy "Owner reads own AI usage" on public.ai_usage for select to authenticated using(owner_id=(select auth.uid()));

create table private.ai_cache (
 owner_id uuid not null references auth.users(id) on delete cascade,
 cache_key text not null, output jsonb not null, expires_at timestamptz not null,
 primary key(owner_id,cache_key)
);
revoke all on private.ai_policy,private.ai_cache from public,anon,authenticated;

create function public.get_ai_settings()
returns jsonb language plpgsql security definer set search_path='' as $$
declare p private.ai_policy; spent numeric; held numeric;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 select * into strict p from private.ai_policy where singleton;
 select coalesce(sum(case when status='completed' then estimated_usd else reserved_usd end),0) into spent
 from public.ai_usage where created_at >= date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
 select coalesce(sum(case when status='completed' then estimated_usd else reserved_usd end),0) into held
 from public.ai_usage where owner_id=(select auth.uid()) and created_at >= date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
 return jsonb_build_object('mode',(select ai_mode from public.profiles where id=(select auth.uid())),
   'configured',p.enabled and p.model is not null and p.input_usd_per_million is not null and p.output_usd_per_million is not null,
   'monthlyBudgetUsd',p.monthly_budget_usd,'projectRemainingUsd',greatest(0,p.monthly_budget_usd-spent),
   'ownReservedOrEstimatedUsd',held,'model',case when p.enabled then p.model end);
end;
$$;
create function public.save_ai_mode(requested_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if requested_mode is null or requested_mode not in ('off','on_demand') then raise check_violation; end if;
 -- Serialize a mode change with reservations. Calls already dispatched can finish, but no later call can start.
 perform 1 from private.ai_policy where singleton for update;
 update public.profiles set ai_mode=requested_mode where id=(select auth.uid());
 return public.get_ai_settings();
end;
$$;

create function public.reserve_ai_request(request_id uuid, requested_owner_id uuid, requested_operation text, requested_cache_key text, requested_input_bytes integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p private.ai_policy; spent numeric; reservation numeric; previous public.ai_usage; cached jsonb;
begin
 if requested_operation is distinct from 'inbox_classification' or request_id is null or requested_owner_id is null
   or requested_cache_key is null or requested_cache_key !~ '^[a-f0-9]{64}$'
   or requested_input_bytes is null or requested_input_bytes < 1 then raise check_violation; end if;
 select * into strict p from private.ai_policy where singleton for update;
 if not exists(select 1 from public.profiles where id=requested_owner_id) then raise insufficient_privilege; end if;
 if requested_input_bytes > p.max_input_bytes then return jsonb_build_object('status','input_limit'); end if;
 -- Include the configured model in the server-computed key; cache never crosses owners.
 select output into cached from private.ai_cache where owner_id=requested_owner_id and cache_key=requested_cache_key and expires_at>now();
 if cached is not null then return jsonb_build_object('status','cached','output',cached); end if;
 if (select ai_mode from public.profiles where id=requested_owner_id)='off' then return jsonb_build_object('status','off'); end if;
 if not p.enabled or p.model is null or p.input_usd_per_million is null or p.output_usd_per_million is null then
   return jsonb_build_object('status','unconfigured'); end if;
 select * into previous from public.ai_usage where id=request_id;
 if found then
   if previous.owner_id<>requested_owner_id then raise insufficient_privilege; end if;
   return jsonb_build_object('status',case when previous.status='reserved' then 'busy' else 'retry_required' end);
 end if;
 if exists(select 1 from public.ai_usage where owner_id=requested_owner_id and cache_key=requested_cache_key and status='reserved') then
   return jsonb_build_object('status','busy'); end if;
 -- UTF-8 bytes conservatively bound text tokens. Reserve 4096 extra tokens for instructions/schema/protocol.
 reservation := ceil(((requested_input_bytes+4096)*p.input_usd_per_million+p.max_output_tokens*p.output_usd_per_million))/1000000;
 select coalesce(sum(case when status='completed' then estimated_usd else reserved_usd end),0) into spent from public.ai_usage
 where created_at >= date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
 if spent+reservation > p.monthly_budget_usd then return jsonb_build_object('status','budget'); end if;
 insert into public.ai_usage(id,owner_id,operation,model,cache_key,input_bytes,reserved_input_tokens,max_output_tokens,input_rate,output_rate,reserved_usd)
 values(request_id,requested_owner_id,requested_operation,p.model,requested_cache_key,requested_input_bytes,requested_input_bytes+4096,p.max_output_tokens,p.input_usd_per_million,p.output_usd_per_million,reservation);
 return jsonb_build_object('status','reserved','model',p.model,'maxOutputTokens',p.max_output_tokens,'maxInputTokens',requested_input_bytes+4096);
end;
$$;
create function public.finish_ai_request(request_id uuid, requested_input_tokens integer, requested_output_tokens integer, validated_output jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r public.ai_usage; estimate numeric;
begin
 -- Same lock ordering as reserve/mode changes; completion replaces a reservation atomically.
 perform 1 from private.ai_policy where singleton for update;
 select * into strict r from public.ai_usage where id=request_id for update;
 if r.status<>'reserved' then return; end if;
 if requested_input_tokens is null or requested_output_tokens is null or validated_output is null
   or requested_input_tokens not between 0 and r.reserved_input_tokens or requested_output_tokens not between 0 and r.max_output_tokens then
   -- Unknown charges remain conservatively reserved. Never release on a timeout or invalid response.
   update public.ai_usage set status='failed',finished_at=now() where id=request_id;
   return;
 end if;
 estimate:=ceil(requested_input_tokens*r.input_rate+requested_output_tokens*r.output_rate)/1000000;
 update public.ai_usage set status='completed',input_tokens=requested_input_tokens,output_tokens=requested_output_tokens,estimated_usd=estimate,finished_at=now() where id=request_id;
 insert into private.ai_cache(owner_id,cache_key,output,expires_at) values(r.owner_id,r.cache_key,validated_output,now()+interval '30 days')
 on conflict(owner_id,cache_key) do update set output=excluded.output,expires_at=excluded.expires_at;
end;
$$;
create function public.get_ai_provider_policy()
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('model',model,'enabled',enabled) from private.ai_policy where singleton
$$;
revoke all on function public.get_ai_settings(),public.save_ai_mode(text),public.reserve_ai_request(uuid,uuid,text,text,integer),public.finish_ai_request(uuid,integer,integer,jsonb),public.get_ai_provider_policy() from public,anon,authenticated;
grant execute on function public.get_ai_settings(),public.save_ai_mode(text) to authenticated;
grant execute on function public.reserve_ai_request(uuid,uuid,text,text,integer),public.finish_ai_request(uuid,integer,integer,jsonb),public.get_ai_provider_policy() to service_role;
