create or replace function private.event_today()
returns date language plpgsql stable set search_path = '' as $$
declare zone text;
begin
  -- Query planning/lint may evaluate this stable helper without an authenticated caller.
  if (select auth.uid()) is null then return null; end if;
  select time_zone into zone from public.profiles where id = (select auth.uid());
  if not exists (select 1 from pg_timezone_names where name = zone) then
    raise check_violation using message = 'Check your account timezone.';
  end if;
  return (now() at time zone zone)::date;
end;
$$;
