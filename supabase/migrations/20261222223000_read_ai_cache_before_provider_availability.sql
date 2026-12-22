-- Stable cached results remain usable after a provider outage/key removal, without a new reservation.
create function public.get_ai_cached_result(requested_owner_id uuid, requested_cache_key text)
returns jsonb language sql security definer set search_path='' as $$
 select output from private.ai_cache where owner_id=requested_owner_id and cache_key=requested_cache_key and expires_at>now()
$$;
revoke all on function public.get_ai_cached_result(uuid,text) from public,anon,authenticated;
grant execute on function public.get_ai_cached_result(uuid,text) to service_role;

drop function public.get_ai_provider_policy();
create function public.get_ai_provider_policy(requested_owner_id uuid default null)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('model',model,'enabled',enabled,
   'mode',(select ai_mode from public.profiles where id=requested_owner_id))
 from private.ai_policy where singleton
$$;
revoke all on function public.get_ai_provider_policy(uuid) from public,anon,authenticated;
grant execute on function public.get_ai_provider_policy(uuid) to service_role;
