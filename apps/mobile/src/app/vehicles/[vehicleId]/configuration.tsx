import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import type {
  ModificationStatus,
  ReplacementComponentInput,
  SaveModificationInput,
  Vehicle,
  VehicleComponentOrigin,
  VehicleComponentType,
  VehicleConfigurationState,
  VehicleUsageMode,
} from '@project-car-garage/domain';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../../lib/supabase';
import { SupabaseVehicleService } from '../../../services/vehicles';

type ComponentDraft = ReplacementComponentInput & {
  componentType: 'chassis' | 'engine' | 'transmission';
  hadCurrent: boolean;
};

const componentTypes: readonly ComponentDraft['componentType'][] = [
  'chassis',
  'engine',
  'transmission',
];
const configurationOptions: readonly {
  label: string;
  value: VehicleConfigurationState;
}[] = [
  { label: 'Mostly stock', value: 'stock' },
  { label: 'Modified', value: 'modified' },
  { label: 'Heavily modified / swapped', value: 'swapped' },
];
const originOptions: readonly {
  label: string;
  value: VehicleComponentOrigin;
}[] = [
  { label: 'Original', value: 'original' },
  { label: 'Swapped', value: 'swapped' },
  { label: 'Unknown history', value: 'unknown_history' },
  { label: 'User entered', value: 'user_entered' },
];
const usageOptions: readonly { label: string; value: VehicleUsageMode }[] = [
  { label: 'Street', value: 'street' },
  { label: 'Track', value: 'track' },
  { label: 'Autocross', value: 'autocross' },
  { label: 'Drag', value: 'drag' },
  { label: 'Rally', value: 'rally' },
  { label: 'Off-road', value: 'off_road' },
  { label: 'Show', value: 'show' },
  { label: 'Storage', value: 'storage' },
];
const statusOptions: readonly { label: string; value: ModificationStatus }[] = [
  { label: 'Installed', value: 'installed' },
  { label: 'Planned', value: 'planned' },
  { label: 'Removed', value: 'removed' },
];

export default function VehicleConfigurationScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const router = useRouter();
  const [components, setComponents] = useState<readonly ComponentDraft[]>([]);
  const [configurationState, setConfigurationState] =
    useState<VehicleConfigurationState>('stock');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [modifications, setModifications] = useState<
    readonly SaveModificationInput[]
  >([]);
  const [primaryUsageMode, setPrimaryUsageMode] = useState<VehicleUsageMode>();
  const [saving, setSaving] = useState(false);
  const [usageModes, setUsageModes] = useState<readonly VehicleUsageMode[]>([]);

  useEffect(() => {
    if (!supabase || !vehicleId) return;
    let active = true;
    const service = new SupabaseVehicleService(supabase);
    void Promise.all([
      service.getVehicle(vehicleId as Vehicle['id']),
      service.getVehicleConfiguration(vehicleId as Vehicle['id']),
    ])
      .then(([vehicleResult, configurationResult]) => {
        if (!active) return;
        if (!vehicleResult.ok || !vehicleResult.data) {
          setError(
            vehicleResult.ok
              ? 'Vehicle not found.'
              : vehicleResult.error.message,
          );
          setLoading(false);
          return;
        }
        if (!configurationResult.ok) {
          setError(configurationResult.error.message);
          setLoading(false);
          return;
        }

        setConfigurationState(vehicleResult.data.configurationState);
        setComponents(
          componentTypes.map((componentType) => {
            const current = configurationResult.data.components.find(
              (component) => component.componentType === componentType,
            );
            return current
              ? {
                  componentType,
                  hadCurrent: true,
                  origin: current.origin,
                  manufacturer: current.manufacturer ?? undefined,
                  family: current.family ?? undefined,
                  model: current.model ?? undefined,
                  variant: current.variant ?? undefined,
                  installedOn: current.installedOn ?? undefined,
                  installedMileage: current.installedMileage ?? undefined,
                  notes: current.notes ?? undefined,
                }
              : {
                  componentType,
                  hadCurrent: false,
                  origin: 'unknown_history',
                };
          }),
        );
        setModifications(
          configurationResult.data.modifications.map((modification) => ({
            id: modification.id,
            category: modification.category,
            name: modification.name,
            status: modification.status,
            manufacturer: modification.manufacturer ?? undefined,
            partNumber: modification.partNumber ?? undefined,
            installedOn: modification.installedOn ?? undefined,
            installedMileage: modification.installedMileage ?? undefined,
            removedOn: modification.removedOn ?? undefined,
            notes: modification.notes ?? undefined,
          })),
        );
        const modes = configurationResult.data.usageProfiles.map(
          (profile) => profile.usageMode,
        );
        setUsageModes(modes);
        setPrimaryUsageMode(
          configurationResult.data.usageProfiles.find(
            (profile) => profile.isPrimary,
          )?.usageMode,
        );
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError('Unable to load the configuration. Try again.');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [vehicleId]);

  function updateComponent(
    componentType: ComponentDraft['componentType'],
    update: Partial<ComponentDraft>,
  ) {
    setComponents((current) =>
      current.map((component) =>
        component.componentType === componentType
          ? { ...component, ...update }
          : component,
      ),
    );
  }

  function updateModification(
    index: number,
    update: Partial<SaveModificationInput>,
  ) {
    setModifications((current) =>
      current.map((modification, currentIndex) =>
        currentIndex === index ? { ...modification, ...update } : modification,
      ),
    );
  }

  function toggleUsage(mode: VehicleUsageMode) {
    setUsageModes((current) => {
      if (current.includes(mode)) {
        if (primaryUsageMode === mode) setPrimaryUsageMode(undefined);
        return current.filter((value) => value !== mode);
      }
      if (!primaryUsageMode) setPrimaryUsageMode(mode);
      return [...current, mode];
    });
  }

  async function save() {
    if (!supabase || !vehicleId) return;
    const currentComponents = components
      .filter(
        (component) => component.hadCurrent || Boolean(component.model?.trim()),
      )
      .map(({ hadCurrent: _hadCurrent, ...component }) => component);
    if (
      configurationState === 'swapped' &&
      (!currentComponents.some(
        (component) => component.componentType === 'chassis',
      ) ||
        !currentComponents.some(
          (component) => component.componentType === 'engine',
        ))
    ) {
      setError('Add the current chassis and engine for a swapped vehicle.');
      return;
    }
    if (
      modifications.some(
        ({ category, name }) => !category.trim() || !name.trim(),
      )
    ) {
      setError('Each modification needs a category and name.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const result = await new SupabaseVehicleService(
        supabase,
      ).saveVehicleConfiguration(vehicleId as Vehicle['id'], {
        configurationState,
        components: currentComponents,
        modifications,
        usageModes,
        primaryUsageMode,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/vehicles/[vehicleId]',
        params: { vehicleId },
      });
    } catch {
      setError('Unable to save the configuration. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator
          accessibilityLabel="Loading configuration"
          size="large"
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.heading}>Current configuration</Text>
        <Text style={styles.body}>
          This describes the car as it is now. VIN identity remains unchanged.
        </Text>

        <Text style={styles.label}>Configuration</Text>
        <ChoiceRow
          options={configurationOptions}
          selected={[configurationState]}
          onPress={(value) =>
            setConfigurationState(value as VehicleConfigurationState)
          }
        />

        <Text style={styles.sectionTitle}>Major components</Text>
        {components.map((component) => (
          <View key={component.componentType} style={styles.card}>
            <Text style={styles.cardTitle}>
              {title(component.componentType)}
            </Text>
            <Field
              label="Current model"
              onChangeText={(model) =>
                updateComponent(component.componentType, { model })
              }
              value={component.model ?? ''}
            />
            <Text style={styles.label}>Origin / history</Text>
            <ChoiceRow
              options={originOptions}
              selected={[component.origin]}
              onPress={(origin) =>
                updateComponent(component.componentType, {
                  origin: origin as VehicleComponentOrigin,
                })
              }
            />
          </View>
        ))}

        <Text style={styles.sectionTitle}>Usage</Text>
        <ChoiceRow
          options={usageOptions}
          selected={usageModes}
          onPress={(value) => toggleUsage(value as VehicleUsageMode)}
        />
        {usageModes.length > 1 ? (
          <>
            <Text style={styles.label}>Primary usage</Text>
            <ChoiceRow
              options={usageOptions.filter((option) =>
                usageModes.includes(option.value),
              )}
              selected={primaryUsageMode ? [primaryUsageMode] : []}
              onPress={(value) =>
                setPrimaryUsageMode(value as VehicleUsageMode)
              }
            />
          </>
        ) : null}

        <Text style={styles.sectionTitle}>Major modifications</Text>
        {modifications.map((modification, index) => (
          <View key={modification.id ?? `new-${index}`} style={styles.card}>
            <Field
              label="Category"
              onChangeText={(category) =>
                updateModification(index, { category })
              }
              value={modification.category}
            />
            <Field
              label="Name"
              onChangeText={(name) => updateModification(index, { name })}
              value={modification.name}
            />
            <Text style={styles.label}>Status</Text>
            <ChoiceRow
              options={statusOptions}
              selected={[modification.status]}
              onPress={(status) =>
                updateModification(index, {
                  status: status as ModificationStatus,
                })
              }
            />
            {!modification.id ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setModifications((current) =>
                    current.filter(
                      (_value, currentIndex) => currentIndex !== index,
                    ),
                  )
                }
              >
                <Text style={styles.discardText}>Discard new modification</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
        <Button
          accessibilityLabel="Add modification"
          onPress={() =>
            setModifications((current) => [
              ...current,
              { category: '', name: '', status: 'installed' },
            ])
          }
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>
            + Add modification
          </ButtonText>
        </Button>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button
          accessibilityLabel="Save configuration"
          accessibilityState={{ disabled: saving }}
          disabled={saving}
          onPress={() => void save()}
          style={styles.saveButton}
        >
          {saving ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <ButtonText style={styles.saveText}>Save configuration</ButtonText>
          )}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function title(value: VehicleComponentType) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function Field({
  label,
  ...props
}: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} style={styles.input} {...props} />
    </View>
  );
}

function ChoiceRow({
  onPress,
  options,
  selected,
}: {
  onPress: (value: string) => void;
  options: readonly { label: string; value: string }[];
  selected: readonly string[];
}) {
  return (
    <View style={styles.choices}>
      {options.map((option) => {
        const active = selected.includes(option.value);
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            key={option.value}
            onPress={() => onPress(option.value)}
            style={[styles.choice, active && styles.choiceActive]}
          >
            <Text
              style={[styles.choiceText, active && styles.choiceTextActive]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { color: tokens.colors.muted, fontSize: 16, marginBottom: 24 },
  card: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    marginBottom: 16,
    padding: 16,
  },
  cardTitle: {
    color: tokens.colors.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 14,
  },
  choice: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
  },
  choiceActive: {
    backgroundColor: tokens.colors.text,
    borderColor: tokens.colors.text,
  },
  choiceText: { color: tokens.colors.text },
  choiceTextActive: { color: '#ffffff', fontWeight: '700' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: { alignSelf: 'center', maxWidth: 620, padding: 24, width: '100%' },
  error: { color: '#b91c1c', marginBottom: 12, marginTop: 18 },
  discardText: { color: '#b91c1c', fontWeight: '600' },
  field: { marginBottom: 16 },
  heading: {
    color: tokens.colors.text,
    fontSize: 26,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 14,
  },
  label: { color: tokens.colors.text, fontWeight: '600', marginBottom: 8 },
  loading: {
    alignItems: 'center',
    backgroundColor: tokens.colors.background,
    flex: 1,
    justifyContent: 'center',
  },
  saveButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    marginTop: 16,
    minHeight: 50,
    padding: 14,
  },
  saveText: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  secondaryButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 48,
    padding: 13,
  },
  secondaryText: { color: tokens.colors.text, fontWeight: '700' },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 14,
    marginTop: 8,
  },
});
