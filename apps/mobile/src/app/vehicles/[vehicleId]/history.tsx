import type {
  Uuid,
  VehicleHistoryEntry,
  VehicleHistoryType,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  OverviewSection,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { supabase } from '../../../lib/supabase';
import { SupabaseHistoryService } from '../../../services/history';

const filters: readonly (VehicleHistoryType | undefined)[] = [
  undefined,
  'work',
  'issue',
  'part',
  'configuration',
  'event',
];

export default function VehicleHistoryScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const router = useRouter();
  const [entries, setEntries] = useState<readonly VehicleHistoryEntry[]>([]);
  const [type, setType] = useState<VehicleHistoryType>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setError(null);
      if (!supabase || !vehicleId) {
        setLoading(false);
        setError('Vehicle history is unavailable.');
        return;
      }
      void new SupabaseHistoryService(supabase)
        .listTimeline(vehicleId as Uuid, type)
        .then((result) => {
          if (!active) return;
          if (result.ok) setEntries(result.data);
          else setError(result.error.message);
        })
        .catch(() => {
          if (active)
            setError(
              'Unable to load history. Check your connection and retry.',
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // Retry must invalidate the focus callback to restart the request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [vehicleId, type, retry]),
  );

  function open(entry: VehicleHistoryEntry) {
    if (entry.type === 'event')
      router.push({
        pathname: '/events/[eventId]',
        params: { eventId: entry.entityId },
      });
    if (entry.type === 'work')
      router.push({
        pathname: '/work-records/[workRecordId]',
        params: { workRecordId: entry.entityId },
      });
    if (entry.type === 'issue')
      router.push({
        pathname: '/issues/[issueId]',
        params: { issueId: entry.entityId },
      });
    if (entry.type === 'part')
      router.push({
        pathname: '/parts/[vehiclePartId]',
        params: { vehiclePartId: entry.entityId },
      });
  }

  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.container}>
      <View style={styles.filters}>
        <Button
          accessibilityLabel="Search vehicle history"
          onPress={() =>
            router.push({ pathname: '/search', params: { vehicleId } })
          }
          style={styles.button}
        >
          <ButtonText>Search this vehicle</ButtonText>
        </Button>
        {filters.map((filter) => (
          <Button
            key={filter ?? 'all'}
            accessibilityLabel={`Filter history: ${filter ?? 'all'}`}
            accessibilityState={{ selected: type === filter }}
            onPress={() => setType(filter)}
            style={styles.button}
          >
            <ButtonText>
              {filter ?? 'All'}
              {type === filter ? ' ✓' : ''}
            </ButtonText>
          </Button>
        ))}
      </View>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading vehicle history" />
      ) : error ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button onPress={() => setRetry(retry + 1)} style={styles.button}>
            <ButtonText>Retry</ButtonText>
          </Button>
        </>
      ) : entries.length === 0 ? (
        <Text>No history recorded for this filter.</Text>
      ) : (
        entries.map((entry) => (
          <OverviewSection
            key={`${entry.type}:${entry.id}`}
            title={entry.title}
          >
            <Text>
              {entry.occurredOn ?? new Date(entry.occurredAt).toLocaleString()}{' '}
              · {entry.type}
            </Text>
            {entry.details ? <Text>{entry.details}</Text> : null}
            {entry.type !== 'configuration' ? (
              <Button
                accessibilityLabel={`Open ${entry.title}`}
                onPress={() => open(entry)}
                style={styles.button}
              >
                <ButtonText>View details</ButtonText>
              </Button>
            ) : null}
          </OverviewSection>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: 14, padding: tokens.spacing.lg, paddingBottom: 48 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
  },
});
