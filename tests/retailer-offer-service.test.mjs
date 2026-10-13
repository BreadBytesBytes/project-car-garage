import assert from 'node:assert/strict';
import test from 'node:test';

import { summarizeRetailerOfferCost } from '../packages/domain/src/index.ts';
import { SupabaseRetailerOfferService } from '../apps/mobile/src/services/retailerOffers.ts';

const vehiclePartId = '91111111-1111-4111-8111-111111111111';
const offerId = '92222222-2222-4222-8222-222222222222';
const timestamp = '2026-10-13T00:00:00.000Z';
const offerRow = {
  id: offerId,
  vehicle_part_id: vehiclePartId,
  retailer: 'Example Parts',
  seller: 'Example Seller',
  product_url: 'https://example.com/part',
  currency_code: 'USD',
  item_price: '100.00',
  shipping_price: '10.00',
  estimated_tax: '5.00',
  fees: '0.00',
  destination_country: 'US',
  destination_region: 'PR',
  destination_postal_code: '00901',
  availability: 'In stock',
  estimated_delivery: '3-5 days',
  last_checked_at: timestamp,
  purchased_at: null,
  created_at: timestamp,
  updated_at: timestamp,
};

test('delivered cost is complete only when every component is known', () => {
  assert.deepEqual(
    summarizeRetailerOfferCost({
      itemPrice: 100,
      shippingPrice: 10,
      estimatedTax: null,
      fees: 0,
    }),
    {
      knownCost: 110,
      deliveredCost: null,
      missingComponents: ['tax'],
    },
  );
  assert.deepEqual(
    summarizeRetailerOfferCost({
      itemPrice: 100,
      shippingPrice: 0,
      estimatedTax: 5,
      fees: 0,
    }),
    {
      knownCost: 105,
      deliveredCost: 105,
      missingComponents: [],
    },
  );
});

test('RetailerOfferService validates and creates a manual offer', async () => {
  const calls = [];
  const service = new SupabaseRetailerOfferService({
    async rpc(name, input) {
      calls.push({ name, input });
      return { data: offerRow, error: null };
    },
  });

  assert.equal(
    (
      await service.createOffer({
        vehiclePartId,
        retailer: 'Example',
        productUrl: 'not-a-url',
        currencyCode: 'USD',
      })
    ).ok,
    false,
  );
  assert.equal(
    (
      await service.createOffer({
        vehiclePartId,
        retailer: 'Example',
        productUrl: 'https://example.com/part',
        currencyCode: 'USD',
        shippingPrice: -1,
      })
    ).ok,
    false,
  );

  const result = await service.createOffer({
    vehiclePartId,
    retailer: ' Example Parts ',
    seller: ' Example Seller ',
    productUrl: ' https://example.com/part ',
    currencyCode: 'usd',
    itemPrice: 100,
    destinationCountry: ' US ',
    destinationRegion: ' PR ',
    destinationPostalCode: ' 00901 ',
  });

  assert.equal(result.ok, true);
  assert.equal(result.data.itemPrice, 100);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'create_retailer_offer');
  assert.equal(calls[0].input.offer_currency_code, 'USD');
  assert.equal(calls[0].input.offer_destination_postal_code, '00901');
});

test('RetailerOfferService loads destination, lists offers and records purchase', async () => {
  const calls = [];
  const service = new SupabaseRetailerOfferService({
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'get_shopping_destination') {
        return {
          data: {
            default_currency_code: 'USD',
            country: 'US',
            region: 'PR',
            postal_code: '00901',
          },
          error: null,
        };
      }
      if (name === 'get_retailer_offers') {
        return { data: [offerRow], error: null };
      }
      return {
        data: { ...offerRow, purchased_at: timestamp },
        error: null,
      };
    },
  });

  const destination = await service.getShoppingDestination();
  const offers = await service.listOffers(vehiclePartId);
  const badDate = await service.recordPurchase(offerId, '2026-02-30');
  const purchase = await service.recordPurchase(offerId, '2026-10-13');

  assert.equal(destination.ok, true);
  assert.equal(destination.data.postalCode, '00901');
  assert.equal(offers.ok, true);
  assert.equal(offers.data[0].shippingPrice, 10);
  assert.equal(badDate.ok, false);
  assert.equal(purchase.ok, true);
  assert.equal(purchase.data.purchasedAt, timestamp);
  assert.deepEqual(
    calls.map(({ name }) => name),
    [
      'get_shopping_destination',
      'get_retailer_offers',
      'record_retailer_offer_purchase',
    ],
  );
});
