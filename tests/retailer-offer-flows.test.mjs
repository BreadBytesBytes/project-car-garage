import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Part detail supports manual offers and honest delivered-cost labels', async () => {
  const [detail, section] = await Promise.all([
    readFile(
      new URL('apps/mobile/src/app/parts/[vehiclePartId].tsx', root),
      'utf8',
    ),
    readFile(
      new URL('apps/mobile/src/components/RetailerOffersSection.tsx', root),
      'utf8',
    ),
  ]);

  assert.match(detail, /RetailerOffersSection/);
  assert.match(section, /\+ Add retailer offer/);
  assert.match(section, /Open product page/);
  assert.match(section, /Delivered cost:/);
  assert.match(section, /Known cost:/);
  assert.match(section, /Unknown:/);
  assert.match(section, /country, region, and postal code/);
  assert.match(section, /Confirm purchase/);
  assert.match(section, /marks the Part Ordered today/);
  assert.doesNotMatch(section, /trust score/i);
});

test('Retailer offers use controlled owner-scoped database operations', async () => {
  const migration = await readFile(
    new URL('supabase/migrations/20261013120000_add_retailer_offers.sql', root),
    'utf8',
  );

  assert.match(migration, /enable row level security/);
  assert.match(migration, /Owners can read retailer offers/);
  assert.match(migration, /private\.assert_retailer_offer_owner/);
  assert.match(migration, /create function public\.create_retailer_offer/);
  assert.match(
    migration,
    /create function public\.record_retailer_offer_purchase/,
  );
  assert.doesNotMatch(
    migration,
    /grant (insert|update|delete) on table public\.retailer_offers/i,
  );
});
