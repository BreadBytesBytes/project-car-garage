alter table public.profiles
add column shopping_country text check (
  shopping_country is null or length(trim(shopping_country)) between 1 and 100
),
add column shopping_region text check (
  shopping_region is null or length(trim(shopping_region)) between 1 and 100
),
add column shopping_postal_code text check (
  shopping_postal_code is null
  or length(trim(shopping_postal_code)) between 1 and 20
);

grant update (shopping_country, shopping_region, shopping_postal_code)
on table public.profiles to authenticated;

alter table public.vehicle_parts
add column purchase_currency_code text check (
  purchase_currency_code is null or purchase_currency_code ~ '^[A-Z]{3}$'
),
add column purchase_price numeric(12, 2) check (
  purchase_price is null or purchase_price >= 0
),
add column shipping_cost numeric(12, 2) check (
  shipping_cost is null or shipping_cost >= 0
),
add column tax numeric(12, 2) check (tax is null or tax >= 0),
add column fees numeric(12, 2) check (fees is null or fees >= 0),
add column seller text check (
  seller is null or length(trim(seller)) between 1 and 200
),
add column purchase_url text check (
  purchase_url is null
  or (
    length(purchase_url) between 8 and 2048
    and purchase_url ~* '^https?://[^[:space:]]+$'
  )
);

create table public.retailer_offers (
  id uuid primary key default gen_random_uuid(),
  vehicle_part_id uuid not null
    references public.vehicle_parts (id) on delete cascade,
  retailer text not null check (length(trim(retailer)) between 1 and 200),
  seller text check (
    seller is null or length(trim(seller)) between 1 and 200
  ),
  product_url text not null check (
    length(product_url) between 8 and 2048
    and product_url ~* '^https?://[^[:space:]]+$'
  ),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  item_price numeric(12, 2) check (item_price is null or item_price >= 0),
  shipping_price numeric(12, 2) check (
    shipping_price is null or shipping_price >= 0
  ),
  estimated_tax numeric(12, 2) check (
    estimated_tax is null or estimated_tax >= 0
  ),
  fees numeric(12, 2) check (fees is null or fees >= 0),
  destination_country text check (
    destination_country is null
    or length(trim(destination_country)) between 1 and 100
  ),
  destination_region text check (
    destination_region is null
    or length(trim(destination_region)) between 1 and 100
  ),
  destination_postal_code text check (
    destination_postal_code is null
    or length(trim(destination_postal_code)) between 1 and 20
  ),
  availability text check (
    availability is null or length(trim(availability)) between 1 and 100
  ),
  estimated_delivery text check (
    estimated_delivery is null
    or length(trim(estimated_delivery)) between 1 and 100
  ),
  last_checked_at timestamptz not null default now(),
  purchased_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index retailer_offers_vehicle_part_idx
on public.retailer_offers (vehicle_part_id, created_at desc);

create trigger retailer_offers_set_updated_at
before update on public.retailer_offers
for each row execute function private.set_updated_at();

alter table public.retailer_offers enable row level security;
revoke all on table public.retailer_offers from anon, authenticated;
grant select on table public.retailer_offers to authenticated;

create policy "Owners can read retailer offers" on public.retailer_offers
for select to authenticated using (
  exists (
    select 1
    from public.vehicle_parts
    join public.vehicles on vehicles.id = vehicle_parts.vehicle_id
    join public.garages on garages.id = vehicles.garage_id
    where vehicle_parts.id = retailer_offers.vehicle_part_id
      and garages.owner_id = (select auth.uid())
  )
);

create function private.assert_retailer_offer_owner(
  requested_retailer_offer_id uuid
)
returns public.retailer_offers
language plpgsql security definer set search_path = ''
as $$
declare owned_offer public.retailer_offers;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select retailer_offers.* into owned_offer
  from public.retailer_offers
  join public.vehicle_parts
    on vehicle_parts.id = retailer_offers.vehicle_part_id
  join public.vehicles on vehicles.id = vehicle_parts.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where retailer_offers.id = requested_retailer_offer_id
    and garages.owner_id = (select auth.uid());
  if owned_offer.id is null then
    raise no_data_found using message = 'Retailer offer not found.';
  end if;
  return owned_offer;
end;
$$;

revoke all on function private.assert_retailer_offer_owner(uuid) from public;

create function public.get_shopping_destination()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare owned_profile public.profiles;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select * into owned_profile from public.profiles
  where id = (select auth.uid());
  if owned_profile.id is null then
    raise no_data_found using message = 'Profile not found.';
  end if;
  return jsonb_build_object(
    'default_currency_code', owned_profile.default_currency_code,
    'country', owned_profile.shopping_country,
    'region', owned_profile.shopping_region,
    'postal_code', owned_profile.shopping_postal_code
  );
end;
$$;

create function public.create_retailer_offer(
  requested_vehicle_part_id uuid,
  offer_retailer text,
  offer_product_url text,
  offer_currency_code text,
  offer_seller text default null,
  offer_item_price numeric default null,
  offer_shipping_price numeric default null,
  offer_estimated_tax numeric default null,
  offer_fees numeric default null,
  offer_destination_country text default null,
  offer_destination_region text default null,
  offer_destination_postal_code text default null,
  offer_availability text default null,
  offer_estimated_delivery text default null
)
returns public.retailer_offers
language plpgsql security definer set search_path = ''
as $$
declare created_offer public.retailer_offers;
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  insert into public.retailer_offers (
    vehicle_part_id, retailer, seller, product_url, currency_code,
    item_price, shipping_price, estimated_tax, fees,
    destination_country, destination_region, destination_postal_code,
    availability, estimated_delivery
  ) values (
    requested_vehicle_part_id,
    trim(offer_retailer),
    nullif(trim(offer_seller), ''),
    trim(offer_product_url),
    upper(trim(offer_currency_code)),
    offer_item_price,
    offer_shipping_price,
    offer_estimated_tax,
    offer_fees,
    nullif(trim(offer_destination_country), ''),
    nullif(trim(offer_destination_region), ''),
    nullif(trim(offer_destination_postal_code), ''),
    nullif(trim(offer_availability), ''),
    nullif(trim(offer_estimated_delivery), '')
  ) returning * into created_offer;

  update public.profiles set
    shopping_country = nullif(trim(offer_destination_country), ''),
    shopping_region = nullif(trim(offer_destination_region), ''),
    shopping_postal_code = nullif(trim(offer_destination_postal_code), '')
  where id = (select auth.uid());

  return created_offer;
end;
$$;

create function public.get_retailer_offers(requested_vehicle_part_id uuid)
returns setof public.retailer_offers
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  return query
  select * from public.retailer_offers
  where vehicle_part_id = requested_vehicle_part_id
  order by purchased_at desc nulls last, created_at desc, id;
end;
$$;

create function public.record_retailer_offer_purchase(
  requested_retailer_offer_id uuid,
  purchased_on date default current_date
)
returns public.retailer_offers
language plpgsql security definer set search_path = ''
as $$
declare owned_offer public.retailer_offers;
begin
  owned_offer := private.assert_retailer_offer_owner(
    requested_retailer_offer_id
  );
  if owned_offer.purchased_at is not null then
    return owned_offer;
  end if;
  if owned_offer.item_price is null then
    raise check_violation using message = 'Item price is required to record a purchase.';
  end if;
  if purchased_on > current_date then
    raise check_violation using message = 'Purchase date cannot be in the future.';
  end if;

  update public.retailer_offers set purchased_at = now()
  where id = requested_retailer_offer_id
  returning * into owned_offer;

  update public.vehicle_parts set
    status = 'ordered',
    order_date = purchased_on,
    purchase_currency_code = owned_offer.currency_code,
    purchase_price = owned_offer.item_price,
    shipping_cost = owned_offer.shipping_price,
    tax = owned_offer.estimated_tax,
    fees = owned_offer.fees,
    seller = coalesce(owned_offer.seller, owned_offer.retailer),
    purchase_url = owned_offer.product_url
  where id = owned_offer.vehicle_part_id;

  return owned_offer;
end;
$$;

revoke all on function public.get_shopping_destination() from public;
revoke all on function public.create_retailer_offer(
  uuid, text, text, text, text, numeric, numeric, numeric, numeric,
  text, text, text, text, text
) from public;
revoke all on function public.get_retailer_offers(uuid) from public;
revoke all on function public.record_retailer_offer_purchase(uuid, date)
from public;

grant execute on function public.get_shopping_destination() to authenticated;
grant execute on function public.create_retailer_offer(
  uuid, text, text, text, text, numeric, numeric, numeric, numeric,
  text, text, text, text, text
) to authenticated;
grant execute on function public.get_retailer_offers(uuid) to authenticated;
grant execute on function public.record_retailer_offer_purchase(uuid, date)
to authenticated;
