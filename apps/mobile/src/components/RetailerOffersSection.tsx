import {
  summarizeRetailerOfferCost,
  type RetailerOffer,
  type Uuid,
} from '@project-car-garage/domain';
import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import { SupabaseRetailerOfferService } from '../services/retailerOffers';

export function RetailerOffersSection({
  onPurchaseRecorded,
  vehiclePartId,
}: {
  onPurchaseRecorded(): void;
  vehiclePartId: Uuid;
}) {
  const [availability, setAvailability] = useState('');
  const [country, setCountry] = useState('');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [delivery, setDelivery] = useState('');
  const [error, setError] = useState<string | null>(
    supabase ? null : 'Supabase is not configured.',
  );
  const [fees, setFees] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [notice, setNotice] = useState<string | null>(null);
  const [offers, setOffers] = useState<readonly RetailerOffer[]>([]);
  const [postalCode, setPostalCode] = useState('');
  const [productUrl, setProductUrl] = useState('');
  const [purchaseConfirmationId, setPurchaseConfirmationId] = useState('');
  const [region, setRegion] = useState('');
  const [retailer, setRetailer] = useState('');
  const [seller, setSeller] = useState('');
  const [shipping, setShipping] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [tax, setTax] = useState('');
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const service = new SupabaseRetailerOfferService(supabase);
    void Promise.all([
      service.listOffers(vehiclePartId),
      service.getShoppingDestination(),
    ])
      .then(([offerResult, destinationResult]) => {
        if (!active) return;
        if (!offerResult.ok) setError(offerResult.error.message);
        else if (!destinationResult.ok)
          setError(destinationResult.error.message);
        else {
          setOffers(offerResult.data);
          setCurrencyCode(destinationResult.data.defaultCurrencyCode);
          setCountry(destinationResult.data.country ?? '');
          setRegion(destinationResult.data.region ?? '');
          setPostalCode(destinationResult.data.postalCode ?? '');
          setError(null);
        }
      })
      .catch(() => {
        if (active) setError('Unable to load retailer offers. Try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vehiclePartId]);

  const refreshOffers = useCallback(async () => {
    if (!supabase) return;
    const result = await new SupabaseRetailerOfferService(supabase).listOffers(
      vehiclePartId,
    );
    if (!result.ok) setError(result.error.message);
    else setOffers(result.data);
  }, [vehiclePartId]);

  async function saveOffer() {
    if (!supabase) return;
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result = await new SupabaseRetailerOfferService(
        supabase,
      ).createOffer({
        vehiclePartId,
        retailer,
        seller,
        productUrl,
        currencyCode,
        itemPrice: parseMoney(itemPrice),
        shippingPrice: parseMoney(shipping),
        estimatedTax: parseMoney(tax),
        fees: parseMoney(fees),
        destinationCountry: country,
        destinationRegion: region,
        destinationPostalCode: postalCode,
        availability,
        estimatedDelivery: delivery,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setAvailability('');
      setDelivery('');
      setFees('');
      setItemPrice('');
      setProductUrl('');
      setRetailer('');
      setSeller('');
      setShipping('');
      setTax('');
      setShowForm(false);
      setNotice('Retailer offer saved.');
      await refreshOffers();
    } catch {
      setError('Unable to save this retailer offer. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function recordPurchase(offerId: Uuid) {
    if (!supabase) return;
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result = await new SupabaseRetailerOfferService(
        supabase,
      ).recordPurchase(offerId);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setPurchaseConfirmationId('');
      setNotice('Purchase recorded and Part moved to Ordered.');
      await refreshOffers();
      onPurchaseRecorded();
    } catch {
      setError('Unable to record this purchase. Try again.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Retailer offers</Text>
      <Text style={styles.help}>
        Compare known delivered cost. Unknown shipping, tax, or fees stay
        visibly unknown.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading retailer offers" />
      ) : null}
      {!loading && offers.length === 0 ? (
        <Text style={styles.help}>No retailer offers saved.</Text>
      ) : null}

      {offers.map((offer) => (
        <OfferCard
          confirming={purchaseConfirmationId === offer.id}
          disabled={working}
          key={offer.id}
          offer={offer}
          onCancelPurchase={() => setPurchaseConfirmationId('')}
          onConfirmPurchase={() => void recordPurchase(offer.id)}
          onOpen={() => void openUrl(offer.productUrl, setError)}
          onStartPurchase={() => setPurchaseConfirmationId(offer.id)}
        />
      ))}

      {showForm ? (
        <View style={styles.form}>
          <Text style={styles.itemTitle}>Add retailer offer</Text>
          <Field
            label="Retailer"
            required
            value={retailer}
            onChange={setRetailer}
          />
          <Field label="Seller" value={seller} onChange={setSeller} />
          <Field
            autoCapitalize="none"
            keyboardType="url"
            label="Product URL"
            required
            value={productUrl}
            onChange={setProductUrl}
          />
          <Field
            autoCapitalize="characters"
            label="Currency code"
            required
            value={currencyCode}
            onChange={setCurrencyCode}
          />
          <Text style={styles.help}>
            Leave an unknown cost blank. Enter 0 only when the cost is confirmed
            as zero.
          </Text>
          <View style={styles.costGrid}>
            <Field
              keyboardType="decimal-pad"
              label="Item price"
              value={itemPrice}
              onChange={setItemPrice}
            />
            <Field
              keyboardType="decimal-pad"
              label="Shipping"
              value={shipping}
              onChange={setShipping}
            />
            <Field
              keyboardType="decimal-pad"
              label="Tax"
              value={tax}
              onChange={setTax}
            />
            <Field
              keyboardType="decimal-pad"
              label="Fees"
              value={fees}
              onChange={setFees}
            />
          </View>
          <Field
            label="Availability"
            value={availability}
            onChange={setAvailability}
          />
          <Field
            label="Delivery estimate"
            value={delivery}
            onChange={setDelivery}
          />
          <Text style={styles.itemTitle}>Shipping destination</Text>
          <Text style={styles.help}>
            Only country, region, and postal code are saved for future offers.
          </Text>
          <Field label="Country" value={country} onChange={setCountry} />
          <Field label="Region" value={region} onChange={setRegion} />
          <Field
            label="Postal code"
            value={postalCode}
            onChange={setPostalCode}
          />
          <Button
            accessibilityLabel="Save retailer offer"
            accessibilityState={{ disabled: working }}
            disabled={working}
            onPress={() => void saveOffer()}
            style={styles.primaryButton}
          >
            {working ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <ButtonText style={styles.primaryText}>Save offer</ButtonText>
            )}
          </Button>
          <Button
            accessibilityLabel="Cancel retailer offer"
            accessibilityState={{ disabled: working }}
            disabled={working}
            onPress={() => setShowForm(false)}
            style={styles.secondaryButton}
          >
            <ButtonText style={styles.secondaryText}>Cancel</ButtonText>
          </Button>
        </View>
      ) : (
        <Button
          accessibilityLabel="Add retailer offer"
          onPress={() => setShowForm(true)}
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>
            + Add retailer offer
          </ButtonText>
        </Button>
      )}
    </View>
  );
}

function OfferCard({
  confirming,
  disabled,
  offer,
  onCancelPurchase,
  onConfirmPurchase,
  onOpen,
  onStartPurchase,
}: {
  confirming: boolean;
  disabled: boolean;
  offer: RetailerOffer;
  onCancelPurchase(): void;
  onConfirmPurchase(): void;
  onOpen(): void;
  onStartPurchase(): void;
}) {
  const cost = summarizeRetailerOfferCost(offer);
  return (
    <View style={offer.purchasedAt ? styles.purchasedCard : styles.offerCard}>
      <View style={styles.cardHeader}>
        <Text style={styles.itemTitle}>{offer.retailer}</Text>
        {offer.purchasedAt ? (
          <Text style={styles.purchasedLabel}>Purchased</Text>
        ) : null}
      </View>
      {offer.seller ? (
        <Text style={styles.meta}>Seller: {offer.seller}</Text>
      ) : null}
      <Text style={styles.cost}>
        {cost.deliveredCost !== null
          ? `Delivered cost: ${formatMoney(cost.deliveredCost, offer.currencyCode)}`
          : cost.knownCost !== null
            ? `Known cost: ${formatMoney(cost.knownCost, offer.currencyCode)}`
            : 'Cost not recorded'}
      </Text>
      <Text style={styles.meta}>
        Item {formatKnownMoney(offer.itemPrice, offer.currencyCode)} · Shipping{' '}
        {formatKnownMoney(offer.shippingPrice, offer.currencyCode)} · Tax{' '}
        {formatKnownMoney(offer.estimatedTax, offer.currencyCode)} · Fees{' '}
        {formatKnownMoney(offer.fees, offer.currencyCode)}
      </Text>
      {cost.missingComponents.length > 0 ? (
        <Text style={styles.unknown}>
          Unknown: {cost.missingComponents.join(', ')}
        </Text>
      ) : null}
      {offer.availability ? (
        <Text style={styles.meta}>Availability: {offer.availability}</Text>
      ) : null}
      {offer.estimatedDelivery ? (
        <Text style={styles.meta}>Delivery: {offer.estimatedDelivery}</Text>
      ) : null}
      <Button
        accessibilityLabel={`Open ${offer.retailer} product page`}
        onPress={onOpen}
        style={styles.secondaryButton}
      >
        <ButtonText style={styles.secondaryText}>Open product page</ButtonText>
      </Button>
      {!offer.purchasedAt && !confirming ? (
        <Button
          accessibilityLabel={`Record purchase from ${offer.retailer}`}
          accessibilityState={{
            disabled: disabled || offer.itemPrice === null,
          }}
          disabled={disabled || offer.itemPrice === null}
          onPress={onStartPurchase}
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>
            {offer.itemPrice === null
              ? 'Item price required to purchase'
              : 'Record purchase'}
          </ButtonText>
        </Button>
      ) : null}
      {confirming ? (
        <View style={styles.confirmation}>
          <Text style={styles.itemTitle}>Record this purchase?</Text>
          <Text style={styles.help}>
            This stores the entered costs and marks the Part Ordered today.
          </Text>
          <Button
            accessibilityLabel="Confirm retailer offer purchase"
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onConfirmPurchase}
            style={styles.primaryButton}
          >
            <ButtonText style={styles.primaryText}>Confirm purchase</ButtonText>
          </Button>
          <Button
            accessibilityLabel="Cancel retailer offer purchase"
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={onCancelPurchase}
            style={styles.secondaryButton}
          >
            <ButtonText style={styles.secondaryText}>Cancel</ButtonText>
          </Button>
        </View>
      ) : null}
    </View>
  );
}

function Field({
  autoCapitalize,
  keyboardType,
  label,
  onChange,
  required = false,
  value,
}: {
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  keyboardType?: 'default' | 'decimal-pad' | 'url';
  label: string;
  onChange(value: string): void;
  required?: boolean;
  value: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? ' *' : ''}
      </Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
        onChangeText={onChange}
        style={styles.input}
        value={value}
      />
    </View>
  );
}

function parseMoney(value: string) {
  return value.trim() ? Number(value) : undefined;
}

function formatMoney(amount: number, currencyCode: string) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: currencyCode,
  }).format(amount);
}

function formatKnownMoney(amount: number | null, currencyCode: string) {
  return amount === null ? 'unknown' : formatMoney(amount, currencyCode);
}

async function openUrl(
  url: string,
  setError: (message: string | null) => void,
) {
  try {
    await Linking.openURL(url);
  } catch {
    setError('Unable to open this product page.');
  }
}

const styles = StyleSheet.create({
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  confirmation: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 8,
    paddingTop: 10,
  },
  cost: { color: tokens.colors.text, fontSize: 17, fontWeight: '700' },
  costGrid: { gap: 10 },
  error: { color: '#b91c1c', fontSize: 15 },
  field: { gap: 6 },
  form: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 10,
    paddingTop: 12,
  },
  help: { color: tokens.colors.muted, fontSize: 14, lineHeight: 20 },
  input: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    color: tokens.colors.text,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 14,
  },
  itemTitle: { color: tokens.colors.text, fontSize: 15, fontWeight: '700' },
  label: { color: tokens.colors.text, fontSize: 14, fontWeight: '700' },
  meta: { color: tokens.colors.muted, fontSize: 13, lineHeight: 19 },
  notice: { color: '#166534', fontSize: 15 },
  offerCard: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 7,
    padding: 12,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 13,
  },
  primaryText: { color: '#ffffff', fontWeight: '700' },
  purchasedCard: {
    backgroundColor: '#f0fdf4',
    borderColor: '#16a34a',
    borderRadius: tokens.radius,
    borderWidth: 2,
    gap: 7,
    padding: 12,
  },
  purchasedLabel: { color: '#166534', fontSize: 13, fontWeight: '700' },
  secondaryButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 11,
  },
  secondaryText: { color: tokens.colors.text, fontWeight: '700' },
  section: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 10,
    padding: 14,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: 18, fontWeight: '700' },
  unknown: { color: '#92400e', fontSize: 13, lineHeight: 19 },
});
