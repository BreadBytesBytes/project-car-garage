import {
  groupVehicleParts,
  PART_LIFECYCLE_GROUPS,
  type PartLifecycleStatus,
  type Uuid,
  type Vehicle,
  type VehiclePartDetail,
} from '@project-car-garage/domain';
import { Button, ButtonText, EmptyState, tokens } from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabasePartService } from '../../services/parts';
import { SupabaseVehicleService } from '../../services/vehicles';

export default function PartsScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId?: string }>();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [parts, setParts] = useState<readonly VehiclePartDetail[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PartLifecycleStatus | 'all'>('all');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);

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
        new SupabasePartService(supabase).listVehicleParts({
          vehicleId: vehicleId as Uuid | undefined,
          includeTerminal: true,
        }),
        new SupabaseVehicleService(supabase).listVehicles(),
      ])
        .then(([partResult, vehicleResult]) => {
          if (!active) return;
          if (!partResult.ok) setError(partResult.error.message);
          else if (!vehicleResult.ok) setError(vehicleResult.error.message);
          else {
            setParts(partResult.data);
            setVehicles(vehicleResult.data);
          }
        })
        .catch(() => {
          if (active) setError('Unable to load Parts. Try again.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [vehicleId]),
  );

  const filteredParts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return parts.filter(({ part, vehiclePart }) => {
      if (status !== 'all' && vehiclePart.status !== status) return false;
      if (!query) return true;
      return [part.name, part.manufacturer, part.partNumber, part.category]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [parts, search, status]);
  const groups = groupVehicleParts(filteredParts);
  const currentVehicle = vehicles.find((vehicle) => vehicle.id === vehicleId);

  function vehicleName(id: Uuid) {
    const vehicle = vehicles.find((item) => item.id === id);
    return vehicle
      ? vehicle.nickname || `${vehicle.year} ${vehicle.make} ${vehicle.model}`
      : 'Vehicle';
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={styles.container}
    >
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Parts</Text>
          <Text style={styles.subtitle}>
            {currentVehicle
              ? `Showing ${vehicleName(currentVehicle.id)}`
              : 'Track what you want, ordered, own, and installed.'}
          </Text>
        </View>
        <Button
          accessibilityLabel="Add Part"
          onPress={() =>
            router.push({
              pathname: '/parts/new',
              params: vehicleId ? { vehicleId } : {},
            })
          }
          style={styles.addButton}
        >
          <ButtonText style={styles.addText}>+ Part</ButtonText>
        </Button>
      </View>

      {vehicleId ? (
        <Button
          accessibilityLabel="Show Parts for all vehicles"
          onPress={() => router.replace('/parts')}
          style={styles.contextButton}
        >
          <ButtonText style={styles.contextText}>Show all vehicles</ButtonText>
        </Button>
      ) : null}

      <TextInput
        accessibilityLabel="Search Parts"
        autoCapitalize="none"
        onChangeText={setSearch}
        placeholder="Search name, manufacturer, or part number"
        style={styles.input}
        value={search}
      />

      <ScrollView
        accessibilityLabel="Part status filters"
        contentContainerStyle={styles.filters}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        <FilterButton
          count={parts.length}
          label="All"
          onPress={() => setStatus('all')}
          selected={status === 'all'}
        />
        {PART_LIFECYCLE_GROUPS.map((group) => (
          <FilterButton
            count={
              parts.filter(
                ({ vehiclePart }) => vehiclePart.status === group.status,
              ).length
            }
            key={group.status}
            label={group.label}
            onPress={() => setStatus(group.status)}
            selected={status === group.status}
          />
        ))}
      </ScrollView>

      {loading && parts.length === 0 ? (
        <ActivityIndicator accessibilityLabel="Loading Parts" size="large" />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!loading && !error && groups.length === 0 ? (
        <EmptyState
          body={
            parts.length === 0
              ? 'Add a Part to track its lifecycle and fitment.'
              : 'No Parts match this search and status filter.'
          }
          title={parts.length === 0 ? 'No Parts tracked' : 'No matches'}
        />
      ) : null}

      {groups.map((group) => (
        <View
          key={group.status}
          style={
            group.status === 'owned' ? styles.readySection : styles.section
          }
        >
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{group.label}</Text>
            <Text style={styles.count}>{group.items.length}</Text>
          </View>
          {group.items.map(({ part, vehiclePart }) => (
            <Pressable
              accessibilityLabel={`Open ${part.name}`}
              accessibilityRole="button"
              key={vehiclePart.id}
              onPress={() =>
                router.push({
                  pathname: '/parts/[vehiclePartId]',
                  params: { vehiclePartId: vehiclePart.id },
                })
              }
              style={({ pressed }) => [
                styles.partCard,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.partName}>{part.name}</Text>
              <Text style={styles.meta}>
                {[part.manufacturer, part.partNumber]
                  .filter(Boolean)
                  .join(' · ') || 'No manufacturer or part number recorded'}
              </Text>
              {!vehicleId ? (
                <Text style={styles.meta}>
                  {vehicleName(vehiclePart.vehicleId)}
                </Text>
              ) : null}
              <Text style={styles.meta}>
                Quantity {vehiclePart.quantity} ·{' '}
                {label(vehiclePart.fitmentScope)}
                {' fitment'} · {label(vehiclePart.fitmentStatus)}
              </Text>
            </Pressable>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

function FilterButton({
  count,
  label: text,
  onPress,
  selected,
}: {
  count: number;
  label: string;
  onPress(): void;
  selected: boolean;
}) {
  return (
    <Button
      accessibilityLabel={`Filter by ${text}, ${count}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={selected ? styles.selectedFilter : styles.filter}
    >
      <ButtonText style={styles.filterText}>
        {text} {count}
      </ButtonText>
    </Button>
  );
}

function label(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const styles = StyleSheet.create({
  addButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 13,
  },
  addText: { color: '#ffffff', fontWeight: '700' },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 14,
    maxWidth: 720,
    padding: tokens.spacing.lg,
    paddingBottom: 96,
    width: '100%',
  },
  contextButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 11,
  },
  contextText: { color: tokens.colors.text, fontWeight: '700' },
  count: { color: tokens.colors.muted, fontSize: 14, fontWeight: '700' },
  error: { color: '#b91c1c', fontSize: 15 },
  filter: {
    borderColor: tokens.colors.border,
    borderRadius: 999,
    borderWidth: 1,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  filters: { gap: 8, paddingRight: 20 },
  filterText: { color: tokens.colors.text, fontSize: 13, fontWeight: '600' },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'space-between',
  },
  headerCopy: { flex: 1 },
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
  meta: { color: tokens.colors.muted, fontSize: 13, lineHeight: 19 },
  partCard: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 4,
    paddingVertical: 11,
  },
  partName: { color: tokens.colors.text, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.7 },
  readySection: {
    backgroundColor: '#fff7ed',
    borderColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    borderWidth: 2,
    padding: 14,
  },
  section: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    padding: 14,
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 2,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: 19, fontWeight: '700' },
  selectedFilter: {
    backgroundColor: '#ffedd5',
    borderColor: tokens.colors.accent,
    borderRadius: 999,
    borderWidth: 2,
    minHeight: 42,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  subtitle: { color: tokens.colors.muted, fontSize: 15, marginTop: 4 },
  title: { color: tokens.colors.text, fontSize: 28, fontWeight: '700' },
});
