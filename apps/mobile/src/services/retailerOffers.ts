import {
  serviceFailure,
  serviceSuccess,
  type CreateRetailerOfferInput,
  type RetailerOffer,
  type RetailerOfferService,
  type ServiceResult,
  type ShoppingDestination,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

type RetailerOfferRow = {
  id: string;
  vehicle_part_id: string;
  retailer: string;
  seller: string | null;
  product_url: string;
  currency_code: string;
  item_price: number | string | null;
  shipping_price: number | string | null;
  estimated_tax: number | string | null;
  fees: number | string | null;
  destination_country: string | null;
  destination_region: string | null;
  destination_postal_code: string | null;
  availability: string | null;
  estimated_delivery: string | null;
  last_checked_at: string;
  purchased_at: string | null;
  created_at: string;
  updated_at: string;
};

type ShoppingDestinationRow = {
  default_currency_code: string;
  country: string | null;
  region: string | null;
  postal_code: string | null;
};

function money(value: number | string | null) {
  return value === null ? null : Number(value);
}

function mapOffer(row: RetailerOfferRow): RetailerOffer {
  return {
    id: row.id as Uuid,
    vehiclePartId: row.vehicle_part_id as Uuid,
    retailer: row.retailer,
    seller: row.seller,
    productUrl: row.product_url,
    currencyCode: row.currency_code,
    itemPrice: money(row.item_price),
    shippingPrice: money(row.shipping_price),
    estimatedTax: money(row.estimated_tax),
    fees: money(row.fees),
    destinationCountry: row.destination_country,
    destinationRegion: row.destination_region,
    destinationPostalCode: row.destination_postal_code,
    availability: row.availability,
    estimatedDelivery: row.estimated_delivery,
    lastCheckedAt: row.last_checked_at as UtcTimestamp,
    purchasedAt: row.purchased_at as UtcTimestamp | null,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
  };
}

function failure(error: { code?: string } | null): ServiceResult<never> {
  if (error?.code === '42501') {
    return serviceFailure(
      'FORBIDDEN',
      'You cannot access this retailer offer.',
    );
  }
  if (error?.code === 'P0002') {
    return serviceFailure('NOT_FOUND', 'Part or retailer offer not found.');
  }
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the retailer offer details.');
  }
  return serviceFailure('UNEXPECTED', 'The retailer offer operation failed.');
}

function validUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function validMoney(value: number | undefined) {
  return (
    value === undefined ||
    (Number.isFinite(value) &&
      value >= 0 &&
      value <= 9_999_999_999.99 &&
      Math.abs(Math.round(value * 100) - value * 100) < 1e-8)
  );
}

function validate(input: CreateRetailerOfferInput): ServiceResult<true> {
  if (!input.retailer.trim() || input.retailer.trim().length > 200) {
    return serviceFailure('VALIDATION', 'Enter the retailer.', 'retailer');
  }
  if (!validUrl(input.productUrl.trim())) {
    return serviceFailure(
      'VALIDATION',
      'Enter a valid HTTP or HTTPS product URL.',
      'productUrl',
    );
  }
  if (!/^[A-Z]{3}$/.test(input.currencyCode.trim().toUpperCase())) {
    return serviceFailure(
      'VALIDATION',
      'Enter a three-letter currency code.',
      'currencyCode',
    );
  }
  if (
    ![
      input.itemPrice,
      input.shippingPrice,
      input.estimatedTax,
      input.fees,
    ].every(validMoney)
  ) {
    return serviceFailure(
      'VALIDATION',
      'Costs must be non-negative with no more than two decimal places.',
    );
  }
  return serviceSuccess(true);
}

function validDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() + 1 === Number(match[2]) &&
    date.getUTCDate() === Number(match[3])
  );
}

export class SupabaseRetailerOfferService implements RetailerOfferService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async getShoppingDestination() {
    const { data, error } = await this.client.rpc('get_shopping_destination');
    if (error || !data) return failure(error);
    const row = data as ShoppingDestinationRow;
    const destination: ShoppingDestination = {
      defaultCurrencyCode: row.default_currency_code,
      country: row.country,
      region: row.region,
      postalCode: row.postal_code,
    };
    return serviceSuccess(destination);
  }

  async createOffer(input: CreateRetailerOfferInput) {
    const validation = validate(input);
    if (!validation.ok) return validation;
    const { data, error } = await this.client.rpc('create_retailer_offer', {
      requested_vehicle_part_id: input.vehiclePartId,
      offer_retailer: input.retailer.trim(),
      offer_product_url: input.productUrl.trim(),
      offer_currency_code: input.currencyCode.trim().toUpperCase(),
      offer_seller: input.seller?.trim() || null,
      offer_item_price: input.itemPrice ?? null,
      offer_shipping_price: input.shippingPrice ?? null,
      offer_estimated_tax: input.estimatedTax ?? null,
      offer_fees: input.fees ?? null,
      offer_destination_country: input.destinationCountry?.trim() || null,
      offer_destination_region: input.destinationRegion?.trim() || null,
      offer_destination_postal_code:
        input.destinationPostalCode?.trim() || null,
      offer_availability: input.availability?.trim() || null,
      offer_estimated_delivery: input.estimatedDelivery?.trim() || null,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(mapOffer(data as RetailerOfferRow));
  }

  async listOffers(vehiclePartId: Uuid) {
    const { data, error } = await this.client.rpc('get_retailer_offers', {
      requested_vehicle_part_id: vehiclePartId,
    });
    return error
      ? failure(error)
      : serviceSuccess((data as RetailerOfferRow[]).map(mapOffer));
  }

  async recordPurchase(retailerOfferId: Uuid, purchasedOn?: string) {
    if (purchasedOn && !validDate(purchasedOn)) {
      return serviceFailure(
        'VALIDATION',
        'Enter a valid purchase date.',
        'purchasedOn',
      );
    }
    const { data, error } = await this.client.rpc(
      'record_retailer_offer_purchase',
      {
        requested_retailer_offer_id: retailerOfferId,
        ...(purchasedOn ? { purchased_on: purchasedOn } : {}),
      },
    );
    return error || !data
      ? failure(error)
      : serviceSuccess(mapOffer(data as RetailerOfferRow));
  }
}
