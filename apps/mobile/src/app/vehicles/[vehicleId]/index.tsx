import type {
  Vehicle,
  VehicleConfiguration,
  VehiclePartDetail,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  OverviewSection,
  Screen,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../../lib/supabase';
import { SupabasePartService } from '../../../services/parts';
import { SupabaseVehicleService } from '../../../services/vehicles';

export default function VehicleOverviewScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const router = useRouter();
  const [configuration, setConfiguration] =
    useState<VehicleConfiguration | null>(null);
  const [confirmation, setConfirmation] = useState<'archive' | 'delete' | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [lifecycleAction, setLifecycleAction] = useState<
    'archive' | 'delete' | null
  >(null);
  const [mileage, setMileage] = useState('');
  const [readyParts, setReadyParts] = useState<readonly VehiclePartDetail[]>(
    [],
  );
  const [savingMileage, setSavingMileage] = useState(false);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!supabase || !vehicleId) return;
      let active = true;
      const service = new SupabaseVehicleService(supabase);
      void Promise.all([
        service.getVehicle(vehicleId as Vehicle['id']),
        service.getVehicleConfiguration(vehicleId as Vehicle['id']),
        new SupabasePartService(supabase).listVehicleParts({
          vehicleId: vehicleId as Vehicle['id'],
        }),
      ])
        .then(([vehicleResult, configurationResult, partResult]) => {
          if (!active) return;
          if (vehicleResult.ok && vehicleResult.data) {
            setVehicle(vehicleResult.data);
            setMileage(String(vehicleResult.data.currentMileage));
          } else {
            setError(
              vehicleResult.ok
                ? 'Vehicle not found.'
                : vehicleResult.error.message,
            );
            return;
          }
          if (configurationResult.ok) {
            setConfiguration(configurationResult.data);
            if (partResult.ok) {
              setReadyParts(
                partResult.data.filter(
                  ({ vehiclePart }) => vehiclePart.status === 'owned',
                ),
              );
              setError(null);
            } else {
              setError(partResult.error.message);
            }
          } else {
            setError(configurationResult.error.message);
          }
        })
        .catch(() => {
          if (active) setError('Unable to load the vehicle. Try again.');
        });
      return () => {
        active = false;
      };
    }, [vehicleId]),
  );

  async function updateMileage() {
    if (!supabase || !vehicleId || !mileage.trim()) {
      setError('Enter the current mileage.');
      return;
    }

    setError(null);
    setSavingMileage(true);
    try {
      const result = await new SupabaseVehicleService(supabase).updateMileage(
        vehicleId as Vehicle['id'],
        Number(mileage),
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setVehicle(result.data);
      setMileage(String(result.data.currentMileage));
    } catch {
      setError('Unable to update mileage. Try again.');
    } finally {
      setSavingMileage(false);
    }
  }

  async function archiveVehicle() {
    if (!supabase || !vehicleId) return;
    setError(null);
    setLifecycleAction('archive');
    try {
      const result = await new SupabaseVehicleService(supabase).archiveVehicle(
        vehicleId as Vehicle['id'],
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace('/');
    } catch {
      setError('Unable to archive the vehicle. Try again.');
    } finally {
      setLifecycleAction(null);
    }
  }

  async function deleteVehicle() {
    if (!supabase || !vehicleId) return;
    setError(null);
    setLifecycleAction('delete');
    try {
      const result = await new SupabaseVehicleService(supabase).deleteVehicle(
        vehicleId as Vehicle['id'],
        'DELETE',
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace('/');
    } catch {
      setError('Unable to delete the vehicle. Try again.');
    } finally {
      setLifecycleAction(null);
    }
  }

  if (error && (!vehicle || !configuration)) {
    return (
      <Screen>
        <Text style={styles.error}>{error}</Text>
      </Screen>
    );
  }
  if (!vehicle || !configuration) {
    return (
      <Screen>
        <ActivityIndicator accessibilityLabel="Loading vehicle" size="large" />
      </Screen>
    );
  }

  const currentComponents = configuration.components.filter(
    (component) => component.isCurrent,
  );
  const primaryUsage = configuration.usageProfiles.find(
    (profile) => profile.isPrimary,
  );
  const installedModifications = configuration.modifications.filter(
    (modification) => modification.status === 'installed',
  );

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={styles.container}
    >
      <Text style={styles.eyebrow}>Confirmed facts</Text>
      <Text style={styles.title}>
        {vehicle.nickname || `${vehicle.year} ${vehicle.make} ${vehicle.model}`}
      </Text>
      {vehicle.nickname ? (
        <Text style={styles.identity}>
          {vehicle.year} {vehicle.make} {vehicle.model}
        </Text>
      ) : null}
      <Text style={styles.mileage}>
        {vehicle.currentMileage.toLocaleString()} {vehicle.mileageUnit}
      </Text>
      <Button
        accessibilityLabel="Quick Add for this vehicle"
        onPress={() =>
          router.push({
            pathname: '/quick-add',
            params: { vehicleId },
          })
        }
        style={styles.secondaryButton}
      >
        <ButtonText style={styles.secondaryText}>+ Quick Add</ButtonText>
      </Button>

      <OverviewSection title="Current configuration">
        <Text style={styles.sectionBody}>
          {label(vehicle.configurationState)}
          {primaryUsage
            ? ` · Primary use: ${label(primaryUsage.usageMode)}`
            : ''}
        </Text>
        {currentComponents.map((component) => (
          <Text key={component.id} style={styles.sectionBody}>
            {label(component.componentType)}:{' '}
            {component.model || component.family || 'Details not recorded'}
          </Text>
        ))}
        <Text style={styles.sectionBody}>
          Installed modifications: {installedModifications.length}
        </Text>
        <Button
          accessibilityLabel="Edit current configuration"
          onPress={() =>
            router.push({
              pathname: '/vehicles/[vehicleId]/configuration',
              params: { vehicleId },
            })
          }
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>
            Edit configuration
          </ButtonText>
        </Button>
      </OverviewSection>

      <OverviewSection
        emptyBody="No safety, blocker, or priority items recorded."
        title="Needs Attention"
      />
      <OverviewSection
        emptyBody="No active work is linked to this vehicle."
        title="Current Work"
      />
      <OverviewSection title={`Parts Ready (${readyParts.length})`}>
        {readyParts.length === 0 ? (
          <Text style={styles.sectionBody}>
            No ready-to-install parts are linked to this vehicle.
          </Text>
        ) : (
          readyParts.slice(0, 3).map(({ part, vehiclePart }) => (
            <Button
              accessibilityLabel={`Open ${part.name}`}
              key={vehiclePart.id}
              onPress={() =>
                router.push({
                  pathname: '/parts/[vehiclePartId]',
                  params: { vehiclePartId: vehiclePart.id },
                })
              }
              style={styles.secondaryButton}
            >
              <ButtonText style={styles.secondaryText}>
                {part.name} · Qty {vehiclePart.quantity}
              </ButtonText>
            </Button>
          ))
        )}
        <Button
          accessibilityLabel="View Parts for this vehicle"
          onPress={() =>
            router.push({ pathname: '/parts', params: { vehicleId } })
          }
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>View all Parts</ButtonText>
        </Button>
        <Button
          accessibilityLabel="Add Part for this vehicle"
          onPress={() =>
            router.push({ pathname: '/parts/new', params: { vehicleId } })
          }
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>+ Add Part</ButtonText>
        </Button>
      </OverviewSection>
      <OverviewSection
        emptyBody="No upcoming event is linked to this vehicle."
        title="Upcoming Event"
      />
      <OverviewSection
        emptyBody="No maintenance status recorded. Unknown history is not overdue."
        title="Maintenance"
      />
      <OverviewSection
        emptyBody="No completed work history is recorded yet."
        title="Recent History"
      />

      <Button
        accessibilityLabel="Plan My Next Work Session"
        onPress={() =>
          router.push({
            pathname: '/work-plans/new',
            params: { vehicleId },
          })
        }
        style={styles.planButton}
      >
        <ButtonText style={styles.planText}>
          Plan My Next Work Session
        </ButtonText>
      </Button>

      <View style={styles.mileageForm}>
        <Text style={styles.label}>Current mileage</Text>
        <TextInput
          accessibilityLabel="Current mileage"
          keyboardType="number-pad"
          onChangeText={setMileage}
          style={styles.input}
          value={mileage}
        />
        <Button
          accessibilityLabel="Update mileage"
          accessibilityState={{ disabled: savingMileage }}
          disabled={savingMileage}
          onPress={() => void updateMileage()}
          style={styles.secondaryButton}
        >
          {savingMileage ? (
            <ActivityIndicator color={tokens.colors.text} />
          ) : (
            <ButtonText style={styles.secondaryText}>Update mileage</ButtonText>
          )}
        </Button>
      </View>

      <OverviewSection title="Vehicle settings">
        <Text style={styles.sectionBody}>
          Archiving hides this vehicle from the active Garage while preserving
          its history.
        </Text>
        <Button
          accessibilityLabel="Archive vehicle"
          accessibilityState={{ disabled: Boolean(lifecycleAction) }}
          disabled={Boolean(lifecycleAction)}
          onPress={() => setConfirmation('archive')}
          style={styles.secondaryButton}
        >
          {lifecycleAction === 'archive' ? (
            <ActivityIndicator color={tokens.colors.text} />
          ) : (
            <ButtonText style={styles.secondaryText}>
              Archive vehicle
            </ButtonText>
          )}
        </Button>
        <Button
          accessibilityLabel="Permanently delete vehicle"
          accessibilityState={{ disabled: Boolean(lifecycleAction) }}
          disabled={Boolean(lifecycleAction)}
          onPress={() => setConfirmation('delete')}
          style={styles.deleteButton}
        >
          {lifecycleAction === 'delete' ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <ButtonText style={styles.deleteText}>
              Permanently delete vehicle
            </ButtonText>
          )}
        </Button>
        {confirmation ? (
          <View style={styles.confirmation}>
            <Text style={styles.confirmationTitle}>
              {confirmation === 'archive'
                ? 'Archive vehicle?'
                : 'Permanently delete vehicle?'}
            </Text>
            <Text style={styles.sectionBody}>
              {confirmation === 'archive'
                ? 'It will leave your active Garage, but its history will be preserved.'
                : 'This permanently deletes the vehicle and its history. This cannot be undone.'}
            </Text>
            <Button
              accessibilityLabel={
                confirmation === 'archive'
                  ? 'Confirm archive vehicle'
                  : 'Confirm permanent vehicle deletion'
              }
              accessibilityState={{ disabled: Boolean(lifecycleAction) }}
              disabled={Boolean(lifecycleAction)}
              onPress={() =>
                confirmation === 'archive'
                  ? void archiveVehicle()
                  : void deleteVehicle()
              }
              style={styles.deleteButton}
            >
              {lifecycleAction ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <ButtonText style={styles.deleteText}>
                  {confirmation === 'archive'
                    ? 'Confirm archive'
                    : 'Delete permanently'}
                </ButtonText>
              )}
            </Button>
            <Button
              accessibilityLabel="Cancel vehicle action"
              accessibilityState={{ disabled: Boolean(lifecycleAction) }}
              disabled={Boolean(lifecycleAction)}
              onPress={() => setConfirmation(null)}
              style={styles.secondaryButton}
            >
              <ButtonText style={styles.secondaryText}>Cancel</ButtonText>
            </Button>
          </View>
        ) : null}
      </OverviewSection>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

function label(value: string) {
  const words = value.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const styles = StyleSheet.create({
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignItems: 'stretch',
    gap: 14,
    padding: tokens.spacing.lg,
    paddingBottom: 48,
  },
  confirmation: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    marginTop: 14,
    padding: 14,
  },
  confirmationTitle: {
    color: tokens.colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  deleteButton: {
    alignItems: 'center',
    backgroundColor: '#b91c1c',
    borderRadius: tokens.radius,
    marginTop: 10,
    minHeight: 48,
    padding: 13,
  },
  deleteText: { color: '#ffffff', fontWeight: '700' },
  error: { color: '#b91c1c', fontSize: 16 },
  eyebrow: {
    color: tokens.colors.accent,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  identity: { color: tokens.colors.muted, fontSize: 18 },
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
  mileage: {
    color: tokens.colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  mileageForm: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    padding: tokens.spacing.md,
    width: '100%',
  },
  planButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 14,
  },
  planText: { color: '#ffffff', fontWeight: '700' },
  sectionBody: {
    color: tokens.colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
  },
  secondaryButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    marginTop: 10,
    minHeight: 48,
    padding: 13,
  },
  secondaryText: { color: tokens.colors.text, fontWeight: '700' },
  title: {
    color: tokens.colors.text,
    fontSize: 28,
    fontWeight: '700',
  },
});
