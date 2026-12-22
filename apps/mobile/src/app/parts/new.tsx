import type {
  PartFitmentScope,
  PartFitmentStatus,
  PartLifecycleStatus,
  Uuid,
  Vehicle,
  VehicleConfiguration,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  Disclosure,
  EmptyState,
  tokens,
} from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabasePartService } from '../../services/parts';
import { SupabaseVehicleService } from '../../services/vehicles';

const statuses: readonly PartLifecycleStatus[] = [
  'wanted',
  'researching',
  'ordered',
  'owned',
  'installed',
];
const fitmentScopes: readonly PartFitmentScope[] = [
  'vehicle',
  'chassis',
  'engine',
  'transmission',
  'modification',
  'custom',
];
const fitmentStatuses: readonly PartFitmentStatus[] = [
  'unknown',
  'claimed',
  'verified',
  'incompatible',
];
const emptyConfiguration: VehicleConfiguration = {
  components: [],
  modifications: [],
  usageProfiles: [],
};

export default function NewPartScreen() {
  const { vehicleId: initialVehicleId } = useLocalSearchParams<{
    vehicleId?: string;
  }>();
  const router = useRouter();
  const [category, setCategory] = useState('');
  const [configuration, setConfiguration] =
    useState<VehicleConfiguration>(emptyConfiguration);
  const [error, setError] = useState<string | null>(
    supabase ? null : 'Supabase is not configured.',
  );
  const [fitmentContext, setFitmentContext] = useState('');
  const [fitmentEntityId, setFitmentEntityId] = useState('');
  const [fitmentScope, setFitmentScope] = useState<PartFitmentScope>('vehicle');
  const [fitmentStatus, setFitmentStatus] =
    useState<PartFitmentStatus>('unknown');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [manufacturer, setManufacturer] = useState('');
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<PartLifecycleStatus>('wanted');
  const [showDetails, setShowDetails] = useState(false);
  const [showFitment, setShowFitment] = useState(false);
  const [vehicleId, setVehicleId] = useState(initialVehicleId ?? '');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void new SupabaseVehicleService(supabase)
      .listVehicles()
      .then((result) => {
        if (!active) return;
        if (!result.ok) setError(result.error.message);
        else {
          setVehicles(result.data);
          if (!initialVehicleId && result.data.length === 1) {
            setVehicleId(result.data[0].id);
          }
        }
      })
      .catch(() => {
        if (active) setError('Unable to load vehicles. Try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialVehicleId]);

  useEffect(() => {
    if (!supabase || !vehicleId) return;
    let active = true;
    void new SupabaseVehicleService(supabase)
      .getVehicleConfiguration(vehicleId as Uuid)
      .then((result) => {
        if (!active) return;
        if (!result.ok) setError(result.error.message);
        else setConfiguration(result.data);
      })
      .catch(() => {
        if (active) setError('Unable to load vehicle fitment options.');
      });
    return () => {
      active = false;
    };
  }, [vehicleId]);

  const fitmentOptions = useMemo(() => {
    if (
      fitmentScope === 'chassis' ||
      fitmentScope === 'engine' ||
      fitmentScope === 'transmission'
    ) {
      return configuration.components
        .filter(
          (component) =>
            component.isCurrent && component.componentType === fitmentScope,
        )
        .map((component) => ({
          id: component.id,
          label:
            [component.manufacturer, component.model || component.family]
              .filter(Boolean)
              .join(' ') || label(component.componentType),
        }));
    }
    if (fitmentScope === 'modification') {
      return configuration.modifications
        .filter((modification) => modification.status !== 'removed')
        .map((modification) => ({
          id: modification.id,
          label: modification.name,
        }));
    }
    return [];
  }, [configuration, fitmentScope]);

  async function save() {
    if (!supabase || !vehicleId) {
      setError('Choose a vehicle.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const result = await new SupabasePartService(supabase).createPart({
        vehicleId: vehicleId as Uuid,
        name,
        manufacturer,
        partNumber,
        category,
        notes,
        status,
        quantity: Number(quantity),
        fitmentScope,
        fitmentEntityId: fitmentEntityId
          ? (fitmentEntityId as Uuid)
          : undefined,
        fitmentStatus,
        fitmentContext,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/parts/[vehiclePartId]',
        params: { vehiclePartId: result.data.vehiclePart.id },
      });
    } catch {
      setError('Unable to save this Part. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <ActivityIndicator accessibilityLabel="Loading Part form" size="large" />
    );
  }
  if (vehicles.length === 0) {
    return (
      <EmptyState
        body="Add a vehicle before tracking Parts and fitment."
        title="No vehicle available"
      />
    );
  }

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text style={styles.title}>Add Part</Text>
      <Text style={styles.subtitle}>
        Start with a name and vehicle. Everything else can stay unknown.
      </Text>

      <Section title="Vehicle">
        <View style={styles.options}>
          {vehicles.map((vehicle) => (
            <Choice
              disabled={saving}
              key={vehicle.id}
              label={
                vehicle.nickname ||
                `${vehicle.year} ${vehicle.make} ${vehicle.model}`
              }
              onPress={() => {
                setVehicleId(vehicle.id);
                setFitmentEntityId('');
              }}
              selected={vehicle.id === vehicleId}
            />
          ))}
        </View>
      </Section>

      <Section title="Part details">
        <Field label="Part name" required>
          <TextInput
            accessibilityLabel="Part name"
            onChangeText={setName}
            placeholder="Front brake pads"
            style={styles.input}
            value={name}
          />
        </Field>
        <Disclosure
          title="Part details (optional)"
          expanded={showDetails || !!error}
          onToggle={() => setShowDetails(!showDetails)}
        >
          <Field label="Manufacturer">
            <TextInput
              accessibilityLabel="Part manufacturer"
              onChangeText={setManufacturer}
              placeholder="Optional"
              style={styles.input}
              value={manufacturer}
            />
          </Field>
          <Field label="Part number">
            <TextInput
              accessibilityLabel="Part number"
              autoCapitalize="characters"
              onChangeText={setPartNumber}
              placeholder="Optional"
              style={styles.input}
              value={partNumber}
            />
          </Field>
          <Field label="Category">
            <TextInput
              accessibilityLabel="Part category"
              onChangeText={setCategory}
              placeholder="Brakes, fluids, hardware..."
              style={styles.input}
              value={category}
            />
          </Field>
          <Field label="Quantity">
            <TextInput
              accessibilityLabel="Part quantity"
              keyboardType="number-pad"
              onChangeText={setQuantity}
              style={styles.input}
              value={quantity}
            />
          </Field>
          <Field label="Notes">
            <TextInput
              accessibilityLabel="Part notes"
              multiline
              onChangeText={setNotes}
              placeholder="Optional confirmed details"
              style={[styles.input, styles.multiline]}
              value={notes}
            />
          </Field>
        </Disclosure>
      </Section>

      <Section title="Lifecycle">
        <View style={styles.options}>
          {statuses.map((item) => (
            <Choice
              disabled={saving}
              key={item}
              label={item === 'owned' ? 'Ready to Install' : label(item)}
              onPress={() => setStatus(item)}
              selected={status === item}
            />
          ))}
        </View>
      </Section>

      <Disclosure
        title="Fitment (optional)"
        expanded={showFitment || !!error}
        onToggle={() => setShowFitment(!showFitment)}
      >
        <Text style={styles.help}>
          Fitment is a recorded claim until you mark it verified.
        </Text>
        <View style={styles.options}>
          {fitmentScopes.map((scope) => (
            <Choice
              disabled={saving}
              key={scope}
              label={scope === 'vehicle' ? 'Whole Vehicle' : label(scope)}
              onPress={() => {
                setFitmentScope(scope);
                setFitmentEntityId('');
              }}
              selected={fitmentScope === scope}
            />
          ))}
        </View>
        {['chassis', 'engine', 'transmission', 'modification'].includes(
          fitmentScope,
        ) ? (
          fitmentOptions.length > 0 ? (
            <View style={styles.options}>
              {fitmentOptions.map((option) => (
                <Choice
                  disabled={saving}
                  key={option.id}
                  label={option.label}
                  onPress={() => setFitmentEntityId(option.id)}
                  selected={fitmentEntityId === option.id}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.help}>
              Add this component or modification to the vehicle configuration
              before targeting it.
            </Text>
          )
        ) : null}
        {fitmentScope === 'custom' ? (
          <TextInput
            accessibilityLabel="Custom fitment context"
            multiline
            onChangeText={setFitmentContext}
            placeholder="Describe the user-verified custom context"
            style={[styles.input, styles.multiline]}
            value={fitmentContext}
          />
        ) : null}
        <Text style={styles.label}>Fitment confidence</Text>
        <View style={styles.options}>
          {fitmentStatuses.map((item) => (
            <Choice
              disabled={saving}
              key={item}
              label={label(item)}
              onPress={() => setFitmentStatus(item)}
              selected={fitmentStatus === item}
            />
          ))}
        </View>
      </Disclosure>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        accessibilityLabel="Save Part"
        accessibilityState={{ disabled: saving }}
        disabled={saving}
        onPress={() => void save()}
        tone="primary"
      >
        {saving ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <ButtonText>Save Part</ButtonText>
        )}
      </Button>
    </FormScrollView>
  );
}

function Choice({
  disabled,
  label: text,
  onPress,
  selected,
}: {
  disabled: boolean;
  label: string;
  onPress(): void;
  selected: boolean;
}) {
  return (
    <Button
      accessibilityLabel={text}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      tone="selection"
    >
      <ButtonText>{text}</ButtonText>
    </Button>
  );
}

function Field({
  children,
  label: text,
  required = false,
}: {
  children: React.ReactNode;
  label: string;
  required?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {text}
        {required ? ' *' : ''}
      </Text>
      {children}
    </View>
  );
}

function Section({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function label(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const styles = StyleSheet.create({
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 14,
    maxWidth: 720,
    padding: 20,
    paddingBottom: 48,
    width: '100%',
  },
  error: { color: '#b91c1c', fontSize: 15 },
  field: { gap: 7 },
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
  label: { color: tokens.colors.text, fontSize: 15, fontWeight: '700' },
  multiline: { minHeight: 88, paddingVertical: 12, textAlignVertical: 'top' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  section: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 12,
    padding: 14,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: 18, fontWeight: '700' },
  subtitle: { color: tokens.colors.muted, fontSize: 15, lineHeight: 22 },
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
