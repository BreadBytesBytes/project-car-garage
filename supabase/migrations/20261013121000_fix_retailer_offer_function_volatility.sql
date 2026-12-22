create or replace function public.get_retailer_offers(
  requested_vehicle_part_id uuid
)
returns setof public.retailer_offers
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  return query
  select * from public.retailer_offers
  where vehicle_part_id = requested_vehicle_part_id
  order by purchased_at desc nulls last, created_at desc, id;
end;
$$;
