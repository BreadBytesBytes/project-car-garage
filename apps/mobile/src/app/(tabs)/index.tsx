import {
  sortGarageVehicleSummaries,
  type GarageVehicleSummary,
  type Vehicle,
  type VehiclePartDetail,
  type GarageEvent,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  EmptyState,
  GarageVehicleCard,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabasePartService } from '../../services/parts';
import { SupabaseVehicleService } from '../../services/vehicles';
import { SupabaseEventService } from '../../services/events';

function emptySummary(
  vehicle: Vehicle,
  parts: readonly VehiclePartDetail[],
  events: readonly GarageEvent[],
): GarageVehicleSummary {
  return {
    vehicle,
    safetyAttentionCount: 0,
    eventBlockerCount: 0,
    dueMaintenanceCount: 0,
    highPriorityWorkCount: 0,
    readyPartCount: parts.filter(
      ({ vehiclePart }) =>
        vehiclePart.vehicleId === vehicle.id && vehiclePart.status === 'owned',
    ).length,
    upcomingEventCount: events.filter(
      (event) => event.vehicleId === vehicle.id && event.isUpcoming,
    ).length,
  };
}

export default function GarageScreen() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [summaries, setSummaries] = useState<readonly GarageVehicleSummary[]>(
    [],
  );

  useFocusEffect(
    useCallback(() => {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }

      let active = true;
      setLoading(true);
      setError(null);
      void Promise.all([
        new SupabaseVehicleService(supabase).listVehicles(),
        new SupabasePartService(supabase).listVehicleParts(),
        new SupabaseEventService(supabase).listEvents(),
      ])
        .then(([vehicleResult, partResult, eventResult]) => {
          if (!active) return;
          if (!vehicleResult.ok) {
            setError(vehicleResult.error.message);
          } else {
            setSummaries(
              sortGarageVehicleSummaries(
                vehicleResult.data.map((vehicle) =>
                  emptySummary(
                    vehicle,
                    partResult.ok ? partResult.data : [],
                    eventResult.ok ? eventResult.data : [],
                  ),
                ),
              ),
            );
            if (!partResult.ok) {
              setError('Parts readiness counts are temporarily unavailable.');
            } else if (!eventResult.ok) {
              setError('Upcoming Events are temporarily unavailable.');
            }
          }
        })
        .catch(() => {
          if (active) setError('Unable to load the garage. Try again.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });

      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.heading}>My Garage</Text>
          <Text style={styles.subtitle}>Your active vehicles</Text>
        </View>
        <Button
          accessibilityLabel="Add vehicle"
          onPress={() => router.push('/vehicles/new')}
          tone="secondary"
        >
          <ButtonText>+ Add vehicle</ButtonText>
        </Button>
      </View>

      <Button
        accessibilityLabel="Search Garage"
        onPress={() => router.push('/search')}
        tone="secondary"
      >
        <ButtonText>Search Garage</ButtonText>
      </Button>
      {loading && summaries.length === 0 ? (
        <ActivityIndicator accessibilityLabel="Loading garage" size="large" />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!loading && !error && summaries.length === 0 ? (
        <EmptyState
          body="Add your first vehicle to start organizing its work, parts, and history."
          title="Your garage is ready"
        />
      ) : null}
      <View style={styles.cards}>
        {summaries.map((summary) => {
          const { vehicle } = summary;
          const identity = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
          return (
            <GarageVehicleCard
              configuration={`${vehicle.configurationState} configuration`}
              identity={vehicle.nickname ? identity : undefined}
              key={vehicle.id}
              mileage={`${vehicle.currentMileage.toLocaleString()} ${vehicle.mileageUnit}`}
              onPress={() =>
                router.push({
                  pathname: '/vehicles/[vehicleId]',
                  params: { vehicleId: vehicle.id },
                })
              }
              readyPartCount={summary.readyPartCount}
              title={vehicle.nickname || identity}
              upcomingEventCount={summary.upcomingEventCount}
            />
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cards: { gap: 12, width: '100%' },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 20,
    maxWidth: 720,
    padding: tokens.spacing.lg,
    width: '100%',
  },
  error: { color: '#b91c1c', fontSize: 16 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 16,
    justifyContent: 'space-between',
  },
  heading: { color: tokens.colors.text, fontSize: 28, fontWeight: '700' },
  subtitle: { color: tokens.colors.muted, fontSize: 16, marginTop: 4 },
});
