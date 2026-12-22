import {
  eventTypeLabels,
  type GarageEvent,
  type Uuid,
  type Vehicle,
} from '@project-car-garage/domain';
import { Button, ButtonText, EmptyState, tokens } from '@project-car-garage/ui';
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
import { SupabaseEventService } from '../../services/events';
import { SupabaseVehicleService } from '../../services/vehicles';

export default function EventsScreen() {
  const router = useRouter();
  const [events, setEvents] = useState<readonly GarageEvent[]>([]);
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [retry, setRetry] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!supabase) {
        setError('Events are unavailable.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      void Promise.all([
        new SupabaseEventService(supabase).listEvents(),
        new SupabaseVehicleService(supabase).listVehicles(),
      ])
        .then(([result, vehicleResult]) => {
          if (!active) return;
          if (!result.ok) setError(result.error.message);
          else if (!vehicleResult.ok) setError(vehicleResult.error.message);
          else {
            setEvents(result.data);
            setVehicles(vehicleResult.data);
          }
        })
        .catch(() => {
          if (active)
            setError('Unable to load Events. Check your connection and retry.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // Retry recreates the focus callback after a failed load.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [retry]),
  );
  const visible = events.filter(
    (event) => showHistory || event.status === 'planned',
  );
  function vehicleLabel(id: Uuid) {
    const vehicle = vehicles.find((entry) => entry.id === id);
    return vehicle
      ? vehicle.nickname || `${vehicle.year} ${vehicle.make} ${vehicle.model}`
      : 'Vehicle';
  }
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Events</Text>
      <Button tone="primary" onPress={() => router.push('/events/new')}>
        <ButtonText>+ Create Event</ButtonText>
      </Button>
      <Button
        tone="selection"
        accessibilityState={{ selected: showHistory }}
        onPress={() => setShowHistory(!showHistory)}
      >
        <ButtonText>Include completed and canceled Events</ButtonText>
      </Button>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading Events" />
      ) : null}
      {error ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry</ButtonText>
          </Button>
        </>
      ) : null}
      {!loading && !error && visible.length === 0 ? (
        <EmptyState
          title="No Events to show"
          body="Create an Event to keep its details, preparation checklist and confirmed blockers together."
        />
      ) : null}
      {visible.map((event) => (
        <View key={event.id} style={styles.card}>
          <Text style={styles.title}>{event.name}</Text>
          <Text>
            {event.eventOn} · {eventTypeLabels[event.type]} · {event.status}
          </Text>
          <Text>{vehicleLabel(event.vehicleId)}</Text>
          <Button
            tone="secondary"
            accessibilityLabel={`Open ${event.name}`}
            onPress={() =>
              router.push({
                pathname: '/events/[eventId]',
                params: { eventId: event.id },
              })
            }
          >
            <ButtonText>View preparation</ButtonText>
          </Button>
        </View>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  content: { padding: tokens.spacing.md, gap: 12, paddingBottom: 120 },
  heading: { fontSize: 26, fontWeight: '700', color: tokens.colors.text },
  title: { fontSize: 18, fontWeight: '600', color: tokens.colors.text },
  card: {
    padding: tokens.spacing.md,
    gap: 10,
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radius,
  },
});
