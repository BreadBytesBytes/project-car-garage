begin;

create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select extensions.plan(26);

insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'offer-a@example.com'),
  ('a2222222-2222-4222-8222-222222222222', 'offer-b@example.com');

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select 'aa111111-1111-4111-8111-111111111111', id,
  2013, 'Scion', 'FR-S', 'stock', 80000, 'mi'
from public.garages
where owner_id = 'a1111111-1111-4111-8111-111111111111';

insert into public.vehicles (
  id, garage_id, year, make, model, configuration_state,
  current_mileage, mileage_unit
)
select 'aa222222-2222-4222-8222-222222222222', id,
  2014, 'Subaru', 'BRZ', 'stock', 70000, 'mi'
from public.garages
where owner_id = 'a2222222-2222-4222-8222-222222222222';

select extensions.policies_are(
  'public', 'retailer_offers', array['Owners can read retailer offers'],
  'Retailer offers are owner-readable only'
);

set local role anon;
select extensions.throws_ok(
  $$select * from public.retailer_offers$$,
  '42501', null, 'anonymous clients cannot read retailer offers'
);
select extensions.throws_ok(
  $$select public.get_shopping_destination()$$,
  '42501', null, 'anonymous clients cannot read shopping preferences'
);

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';

select extensions.lives_ok($$select public.create_vehicle_part(
  'aa111111-1111-4111-8111-111111111111', 'Brake pads'
)$$, 'the owner creates a Part for retailer comparison');

select set_config(
  'test.offer_part_a',
  (select vehicle_parts.id::text from public.vehicle_parts
    join public.parts on parts.id = vehicle_parts.part_id
    where parts.name = 'Brake pads'),
  true
);

select extensions.lives_ok($$select public.create_retailer_offer(
  current_setting('test.offer_part_a')::uuid,
  'Track Parts',
  'https://example.com/brake-pads',
  'USD',
  offer_seller => 'Track Parts Direct',
  offer_item_price => 100.00,
  offer_shipping_price => 10.00,
  offer_estimated_tax => 5.00,
  offer_fees => 0.00,
  offer_destination_country => 'US',
  offer_destination_region => 'PR',
  offer_destination_postal_code => '00901',
  offer_availability => 'In stock',
  offer_estimated_delivery => '3-5 days'
)$$, 'the owner saves a complete manual retailer offer');

select set_config(
  'test.offer_a',
  (select id::text from public.retailer_offers
    where retailer = 'Track Parts'),
  true
);

select extensions.results_eq(
  $$select default_currency_code, country, region, postal_code
    from jsonb_to_record(public.get_shopping_destination()) as destination(
      default_currency_code text, country text, region text, postal_code text
    )$$,
  $$values ('USD'::text, 'US'::text, 'PR'::text, '00901'::text)$$,
  'only the minimal reusable shopping destination is retained'
);
select extensions.results_eq(
  $$select retailer, seller, item_price, shipping_price, estimated_tax, fees
    from public.retailer_offers
    where id = current_setting('test.offer_a')::uuid$$,
  $$values (
    'Track Parts'::text, 'Track Parts Direct'::text,
    100.00::numeric, 10.00::numeric, 5.00::numeric, 0.00::numeric
  )$$,
  'known delivered-cost components remain separate'
);
select extensions.is(
  (select count(*) from public.get_retailer_offers(
    current_setting('test.offer_part_a')::uuid
  )),
  1::bigint,
  'the owner lists offers for their Part'
);

select extensions.lives_ok($$select public.create_retailer_offer(
  current_setting('test.offer_part_a')::uuid,
  'Partial Offer',
  'https://example.com/partial',
  'USD',
  offer_item_price => null,
  offer_shipping_price => 0.00
)$$, 'an offer may preserve unknown price components');

select set_config(
  'test.partial_offer_a',
  (select id::text from public.retailer_offers
    where retailer = 'Partial Offer'),
  true
);

select extensions.results_eq(
  $$select item_price is null, shipping_price, estimated_tax is null, fees is null
    from public.retailer_offers
    where id = current_setting('test.partial_offer_a')::uuid$$,
  $$values (true, 0.00::numeric, true, true)$$,
  'zero cost is distinct from an unknown cost'
);
select extensions.throws_ok($$select public.create_retailer_offer(
  current_setting('test.offer_part_a')::uuid,
  'Bad URL', 'ftp://example.com/part', 'USD'
)$$, '23514', null, 'non-HTTP product URLs are rejected');
select extensions.throws_ok($$select public.create_retailer_offer(
  current_setting('test.offer_part_a')::uuid,
  'Negative Cost', 'https://example.com/part', 'USD',
  offer_item_price => -1
)$$, '23514', null, 'negative costs are rejected');
select extensions.throws_ok($$insert into public.retailer_offers (
  vehicle_part_id, retailer, product_url, currency_code
) values (
  current_setting('test.offer_part_a')::uuid,
  'Direct', 'https://example.com/direct', 'USD'
)$$, '42501', null, 'client roles cannot bypass controlled offer creation');
select extensions.throws_ok($$update public.retailer_offers
  set item_price = 1 where id = current_setting('test.offer_a')::uuid
$$, '42501', null, 'client roles cannot update offers directly');
select extensions.throws_ok($$select public.record_retailer_offer_purchase(
  current_setting('test.partial_offer_a')::uuid, '2026-10-13'
)$$, '23514', null, 'an unknown item price cannot be recorded as a purchase');

select extensions.lives_ok($$select public.record_retailer_offer_purchase(
  current_setting('test.offer_a')::uuid, '2026-10-13'
)$$, 'the owner explicitly records the selected purchase');
select extensions.results_eq(
  $$select status, order_date, purchase_currency_code, purchase_price,
      shipping_cost, tax, fees, seller, purchase_url
    from public.vehicle_parts
    where id = current_setting('test.offer_part_a')::uuid$$,
  $$values (
    'ordered'::text, '2026-10-13'::date, 'USD'::text,
    100.00::numeric, 10.00::numeric, 5.00::numeric, 0.00::numeric,
    'Track Parts Direct'::text, 'https://example.com/brake-pads'::text
  )$$,
  'purchase costs and source are stored on the Vehicle Part'
);
select extensions.ok(
  (select purchased_at is not null from public.retailer_offers
    where id = current_setting('test.offer_a')::uuid),
  'the selected offer records that it was purchased'
);
select extensions.lives_ok($$select public.record_retailer_offer_purchase(
  current_setting('test.offer_a')::uuid, '2026-10-12'
)$$, 'recording the same purchase is idempotent');

set local request.jwt.claim.sub = 'a2222222-2222-4222-8222-222222222222';
select extensions.is(
  (select count(*) from public.retailer_offers
    where id = current_setting('test.offer_a')::uuid),
  0::bigint,
  'another owner cannot read the first owner offer'
);
select extensions.throws_ok($$select * from public.get_retailer_offers(
  current_setting('test.offer_part_a')::uuid
)$$, 'P0002', null, 'another owner cannot list foreign Part offers');
select extensions.throws_ok($$select public.create_retailer_offer(
  current_setting('test.offer_part_a')::uuid,
  'Foreign', 'https://example.com/foreign', 'USD'
)$$, 'P0002', null, 'another owner cannot create a foreign Part offer');
select extensions.throws_ok($$select public.record_retailer_offer_purchase(
  current_setting('test.offer_a')::uuid, '2026-10-13'
)$$, 'P0002', null, 'another owner cannot record a foreign purchase');
select extensions.lives_ok($$select public.create_vehicle_part(
  'aa222222-2222-4222-8222-222222222222', 'Other owner pads'
)$$, 'the second owner creates their own Part');

select set_config(
  'test.offer_part_b',
  (select vehicle_parts.id::text from public.vehicle_parts
    join public.parts on parts.id = vehicle_parts.part_id
    where parts.name = 'Other owner pads'),
  true
);

select extensions.lives_ok($$select public.create_retailer_offer(
  current_setting('test.offer_part_b')::uuid,
  'Other Offer', 'https://example.com/other', 'USD',
  offer_item_price => 50.00
)$$, 'the second owner creates their own offer');

set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';
select extensions.is(
  (select count(*) from public.retailer_offers
    where retailer = 'Other Offer'),
  0::bigint,
  'the first owner cannot read the second owner offer'
);

select * from extensions.finish(true);
rollback;
