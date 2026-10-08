create function public.delete_vehicle(
  requested_vehicle_id uuid,
  confirmation text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if confirmation is distinct from 'DELETE' then
    raise check_violation using message = 'Permanent deletion requires confirmation.';
  end if;

  perform private.assert_vehicle_owner(requested_vehicle_id);

  delete from public.vehicles
  where id = requested_vehicle_id;
end;
$$;

revoke all on function public.delete_vehicle(uuid, text) from public;
grant execute on function public.delete_vehicle(uuid, text) to authenticated;
