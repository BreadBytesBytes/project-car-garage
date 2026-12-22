import type {
  Vehicle,
  VehicleConfiguration,
  VehiclePartDetail,
  VehicleHistoryEntry,
  GarageEvent,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  Disclosure,
  OverviewSection,
  Screen,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../../lib/supabase';
import { SupabasePartService } from '../../../services/parts';
import { SupabaseVehicleService } from '../../../services/vehicles';
import { SupabaseHistoryService } from '../../../services/history';
import { SupabaseEventService } from '../../../services/events';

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
  const [history, setHistory] = useState<readonly VehicleHistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [upcomingEvent, setUpcomingEvent] = useState<GarageEvent | null>(null);
  const [eventError, setEventError] = useState<string | null>(null);
  const [showConfiguration, setShowConfiguration] = useState(false);
  const [showMileage, setShowMileage] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!supabase || !vehicleId) return;
      let active = true;
      const service = new SupabaseVehicleService(supabase);
      void Promise.all([
        service.getVehicle(vehicleId as Vehicle['id']),
        service.getVehicleConfiguration(vehicleId as Vehicle['id']),
        new SupabaseHistoryService(supabase).listTimeline(
          vehicleId as Vehicle['id'],
        ),
        new SupabasePartService(supabase).listVehicleParts({
          vehicleId: vehicleId as Vehicle['id'],
        }),
        new SupabaseEventService(supabase).listEvents(
          vehicleId as Vehicle['id'],
        ),
      ])
        .then(
          ([
            vehicleResult,
            configurationResult,
            historyResult,
            partResult,
            eventResult,
          ]) => {
            if (!active) return;
            setHistory(historyResult.ok ? historyResult.data.slice(0, 3) : []);
            setHistoryError(
              historyResult.ok ? null : historyResult.error.message,
            );
            setUpcomingEvent(
              eventResult.ok
                ? (eventResult.data.find((event) => event.isUpcoming) ?? null)
                : null,
            );
            setEventError(eventResult.ok ? null : eventResult.error.message);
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
          },
        )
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
    <FormScrollView
      contentContainerStyle={styles.content}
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
        tone="primary"
      >
        <ButtonText>+ Quick Add</ButtonText>
      </Button>

      <Button
        accessibilityLabel="Search this vehicle"
        onPress={() =>
          router.push({ pathname: '/search', params: { vehicleId } })
        }
        tone="secondary"
      >
        <ButtonText>Search this vehicle</ButtonText>
      </Button>
      <Disclosure
        title="Current configuration"
        expanded={showConfiguration}
        onToggle={() => setShowConfiguration(!showConfiguration)}
      >
        <Button
          tone="secondary"
          onPress={() =>
            router.push({ pathname: '/knowledge', params: { vehicleId } })
          }
        >
          <ButtonText>Knowledge for current configuration</ButtonText>
        </Button>
        <Button
          tone="secondary"
          onPress={() =>
            router.push({ pathname: '/references', params: { vehicleId } })
          }
        >
          <ButtonText>Private References for this Vehicle</ButtonText>
        </Button>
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
          tone="secondary"
        >
          <ButtonText>Edit configuration</ButtonText>
        </Button>
      </Disclosure>

      <OverviewSection
        compact
        emptyBody="Review recorded Issues and Tasks in Work."
        title="Needs Attention"
      />
      <OverviewSection
        compact
        emptyBody="Open Work to review your active Tasks and Work Plans."
        title="Current Work"
      />
      <Button tone="secondary" onPress={() => router.push('/work')}>
        <ButtonText>Review Garage work</ButtonText>
      </Button>
      <OverviewSection
        compact={readyParts.length === 0}
        title={
          readyParts.length
            ? `Parts Ready (${readyParts.length})`
            : 'Parts Ready'
        }
      >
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
              tone="secondary"
            >
              <ButtonText>
                {part.name} · Qty {vehiclePart.quantity}
              </ButtonText>
            </Button>
          ))
        )}
        <View style={styles.actions}>
          <Button
            style={styles.action}
            accessibilityLabel="View Parts for this vehicle"
            onPress={() =>
              router.push({ pathname: '/parts', params: { vehicleId } })
            }
            tone="secondary"
          >
            <ButtonText>View all Parts</ButtonText>
          </Button>
          <Button
            style={styles.action}
            accessibilityLabel="Add Part for this vehicle"
            onPress={() =>
              router.push({ pathname: '/parts/new', params: { vehicleId } })
            }
            tone="secondary"
          >
            <ButtonText>+ Add Part</ButtonText>
          </Button>
        </View>
      </OverviewSection>
      <OverviewSection compact={!upcomingEvent} title="Upcoming Event">
        {eventError ? (
          <Text style={styles.error}>{eventError}</Text>
        ) : upcomingEvent ? (
          <>
            <Text style={styles.sectionBody}>
              {upcomingEvent.name} · {upcomingEvent.eventOn}
            </Text>
            <Button
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/events/[eventId]',
                  params: { eventId: upcomingEvent.id },
                })
              }
            >
              <ButtonText>View Event preparation</ButtonText>
            </Button>
          </>
        ) : (
          <Text style={styles.sectionBody}>
            Create an Event to organize this Vehicle’s preparation.
          </Text>
        )}
        <Button
          tone="secondary"
          onPress={() =>
            router.push({ pathname: '/events/new', params: { vehicleId } })
          }
        >
          <ButtonText>+ Create Event</ButtonText>
        </Button>
      </OverviewSection>
      <OverviewSection
        emptyBody="No maintenance status recorded. Unknown history is not overdue."
        title="Maintenance"
      >
        <Text style={styles.sectionBody}>
          Unknown history is not overdue. Record what you know in the
          maintenance baseline.
        </Text>
        <Button
          accessibilityLabel="View Maintenance"
          onPress={() =>
            router.push({
              pathname: '/vehicles/[vehicleId]/maintenance',
              params: { vehicleId },
            })
          }
          tone="secondary"
        >
          <ButtonText>View Maintenance</ButtonText>
        </Button>
        <Button
          accessibilityLabel="Set maintenance baseline"
          onPress={() =>
            router.push({
              pathname: '/vehicles/[vehicleId]/maintenance-baseline',
              params: { vehicleId },
            })
          }
          tone="secondary"
        >
          <ButtonText>Set maintenance baseline</ButtonText>
        </Button>
      </OverviewSection>
      <OverviewSection compact={history.length === 0} title="Recent History">
        {historyError ? (
          <Text style={styles.error}>{historyError}</Text>
        ) : history.length === 0 ? (
          <Text style={styles.sectionBody}>No history recorded yet.</Text>
        ) : null}
        {history.map((entry) => (
          <Text key={`${entry.type}:${entry.id}`} style={styles.sectionBody}>
            {entry.title}
          </Text>
        ))}
        <Button
          accessibilityLabel="View Vehicle History"
          onPress={() =>
            router.push({
              pathname: '/vehicles/[vehicleId]/history',
              params: { vehicleId },
            })
          }
          tone="secondary"
        >
          <ButtonText>View Vehicle History</ButtonText>
        </Button>
      </OverviewSection>

      <Button
        accessibilityLabel="Plan My Next Work Session"
        onPress={() =>
          router.push({
            pathname: '/work-plans/new',
            params: { vehicleId },
          })
        }
        tone="secondary"
      >
        <ButtonText>Plan My Next Work Session</ButtonText>
      </Button>

      <Disclosure
        title="Update mileage"
        expanded={showMileage || savingMileage}
        onToggle={() => setShowMileage(!showMileage)}
      >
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
            tone="primary"
          >
            {savingMileage ? (
              <ActivityIndicator color={tokens.colors.text} />
            ) : (
              <ButtonText>Update mileage</ButtonText>
            )}
          </Button>
        </View>
      </Disclosure>

      <Disclosure
        title="Vehicle settings"
        expanded={showSettings || !!confirmation || !!lifecycleAction}
        onToggle={() => setShowSettings(!showSettings)}
      >
        <Text style={styles.sectionBody}>
          Archiving hides this vehicle from the active Garage while preserving
          its history.
        </Text>
        <Button
          accessibilityLabel="Archive vehicle"
          accessibilityState={{ disabled: Boolean(lifecycleAction) }}
          disabled={Boolean(lifecycleAction)}
          onPress={() => setConfirmation('archive')}
          tone="secondary"
        >
          {lifecycleAction === 'archive' ? (
            <ActivityIndicator color={tokens.colors.text} />
          ) : (
            <ButtonText>Archive vehicle</ButtonText>
          )}
        </Button>
        <Button
          accessibilityLabel="Permanently delete vehicle"
          accessibilityState={{ disabled: Boolean(lifecycleAction) }}
          disabled={Boolean(lifecycleAction)}
          onPress={() => setConfirmation('delete')}
          tone="danger"
        >
          {lifecycleAction === 'delete' ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <ButtonText>Permanently delete vehicle</ButtonText>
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
              tone="danger"
            >
              {lifecycleAction ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <ButtonText>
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
              tone="secondary"
            >
              <ButtonText>Cancel</ButtonText>
            </Button>
          </View>
        ) : null}
      </Disclosure>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </FormScrollView>
  );
}

function label(value: string) {
  const words = value.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexGrow: 1, flexBasis: 120 },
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
  sectionBody: {
    color: tokens.colors.muted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
  },
  title: {
    color: tokens.colors.text,
    fontSize: 28,
    fontWeight: '700',
  },
});
