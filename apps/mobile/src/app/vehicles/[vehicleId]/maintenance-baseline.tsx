import {
  describeMaintenanceSchedule,
  type MaintenanceBaselineEntry,
  type MaintenanceHistoryStatus,
  type MaintenanceSchedule,
  type MaintenanceStatusItem,
  type MileageUnit,
  type ServiceResult,
  type Uuid,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../../lib/supabase';
import { SupabaseMaintenanceBaselineService } from '../../../services/maintenance';
import { SupabaseMaintenanceService } from '../../../services/maintenanceRules';
import { SupabaseVehicleService } from '../../../services/vehicles';

const historyOptions: readonly {
  value: MaintenanceHistoryStatus;
  label: string;
}[] = [
  { value: 'unknown', label: 'Unknown' },
  { value: 'known', label: 'Known' },
  { value: 'needs_attention', label: 'Needs attention' },
  { value: 'not_applicable', label: 'Not applicable' },
];

export default function MaintenanceBaselineScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const [entries, setEntries] = useState<readonly MaintenanceBaselineEntry[]>(
    [],
  );
  const [items, setItems] = useState<readonly MaintenanceStatusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [mode, setMode] = useState<'baseline' | 'service' | 'schedule' | null>(
    null,
  );
  const [selected, setSelected] = useState<MaintenanceStatusItem | null>(null);
  const [entryKey, setEntryKey] = useState('');
  const [label, setLabel] = useState('');
  const [history, setHistory] = useState<MaintenanceHistoryStatus>('unknown');
  const [notes, setNotes] = useState('');
  const [serviceDate, setServiceDate] = useState('');
  const [mileage, setMileage] = useState('');
  const [mileageUnit, setMileageUnit] = useState<MileageUnit>('mi');
  const [vehicleUnit, setVehicleUnit] = useState<MileageUnit>('mi');
  const [scheduleMode, setScheduleMode] =
    useState<MaintenanceSchedule['mode']>('manual');
  const [mileageInterval, setMileageInterval] = useState('');
  const [timeInterval, setTimeInterval] = useState('');
  const [timeUnit, setTimeUnit] = useState<'days' | 'months'>('months');
  const [eventInterval, setEventInterval] = useState('');

  const load = useCallback(async () => {
    if (!supabase || !vehicleId) {
      setLoading(false);
      setError('Sign in to load the Vehicle.');
      return;
    }
    setLoading(true);
    try {
      const id = vehicleId as Uuid;
      const [baseline, status, vehicle] = await Promise.all([
        new SupabaseMaintenanceBaselineService(supabase).listBaseline(id),
        new SupabaseMaintenanceService(supabase).getMaintenanceStatus(id),
        new SupabaseVehicleService(supabase).getVehicle(id),
      ]);
      if (!baseline.ok) setError(baseline.error.message);
      else if (!status.ok) setError(status.error.message);
      else if (!vehicle.ok) setError(vehicle.error.message);
      else if (!vehicle.data) setError('Vehicle not found.');
      else {
        setEntries(baseline.data);
        setItems(status.data);
        setVehicleUnit(vehicle.data.mileageUnit);
        setError(null);
      }
    } catch {
      setError('Unable to load maintenance. Check your connection and retry.');
    } finally {
      setLoading(false);
    }
  }, [vehicleId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function editBaseline(entry?: MaintenanceBaselineEntry) {
    setSelected(null);
    setEntryKey(entry?.itemKey ?? Crypto.randomUUID());
    setLabel(entry?.label ?? '');
    setHistory(entry?.status ?? 'unknown');
    setNotes(entry?.notes ?? '');
    setMode('baseline');
    setError(null);
    setMessage(null);
  }

  function editItem(
    item: MaintenanceStatusItem,
    nextMode: 'service' | 'schedule',
  ) {
    setSelected(item);
    setMode(nextMode);
    setError(null);
    setMessage(null);
    setServiceDate(item.instance.lastService.completedOn ?? '');
    setMileage(item.instance.lastService.mileage?.toString() ?? '');
    setNotes(item.instance.lastService.notes ?? '');
    const schedule = item.rule.schedule;
    setScheduleMode(schedule.mode);
    setMileageInterval(schedule.mileage?.amount.toString() ?? '');
    setMileageUnit(
      nextMode === 'service'
        ? (item.instance.lastService.mileageUnit ?? vehicleUnit)
        : (schedule.mileage?.unit ?? vehicleUnit),
    );
    setTimeInterval(schedule.elapsedTime?.amount.toString() ?? '');
    setTimeUnit(schedule.elapsedTime?.unit ?? 'months');
    setEventInterval(schedule.eventCount?.toString() ?? '');
  }

  async function save(operation: () => Promise<ServiceResult<unknown>>) {
    if (saving) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await operation();
      if (!result.ok) {
        setError(
          result.error.code === 'CONFLICT'
            ? 'This routine changed. Cancel this edit and reload before trying again.'
            : result.error.message,
        );
        return;
      }
      setMode(null);
      setSelected(null);
      setMessage('Saved.');
      await load();
    } catch {
      setError(
        'Unable to save. Your entries are still here; check your connection and retry.',
      );
    } finally {
      setSaving(false);
    }
  }

  function saveForm() {
    if (!supabase) return;
    if (mode === 'baseline') {
      const client = new SupabaseMaintenanceBaselineService(supabase);
      void save(() =>
        client.saveBaselineEntry(vehicleId as Uuid, {
          itemKey: entryKey,
          label,
          status: history,
          notes,
        }),
      );
    } else if (mode === 'service' && selected) {
      const client = new SupabaseMaintenanceService(supabase);
      void save(() =>
        client.recordPreviousService(selected.instance.id, {
          completedOn: serviceDate.trim() || null,
          mileage: mileage.trim() ? Number(mileage) : null,
          mileageUnit: mileage.trim() ? mileageUnit : null,
          notes,
        }),
      );
    } else if (mode === 'schedule' && selected) {
      const schedule: MaintenanceSchedule =
        scheduleMode === 'manual'
          ? { mode: 'manual' }
          : {
              mode: 'interval',
              ...(mileageInterval.trim()
                ? {
                    mileage: {
                      amount: Number(mileageInterval),
                      unit: mileageUnit,
                    },
                  }
                : {}),
              ...(timeInterval.trim()
                ? {
                    elapsedTime: {
                      amount: Number(timeInterval),
                      unit: timeUnit,
                    },
                  }
                : {}),
              ...(eventInterval.trim()
                ? { eventCount: Number(eventInterval) }
                : {}),
            };
      const client = new SupabaseMaintenanceService(supabase);
      void save(() => client.overrideSchedule(selected.instance.id, schedule));
    }
  }

  return (
    <FormScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Maintenance baseline</Text>
      <Text style={styles.body}>
        Record what you know. Unknown history is not overdue. New baseline items
        start with manual scheduling; choose intervals only from your confirmed
        recommendation.
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={styles.body}>
          {message}
        </Text>
      ) : null}
      <Button
        disabled={saving || loading || mode !== null}
        onPress={() => void load()}
        tone="secondary"
      >
        <ButtonText>Reload</ButtonText>
      </Button>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading maintenance" />
      ) : null}
      {mode === null ? (
        <>
          <Button
            disabled={loading || saving}
            onPress={() => editBaseline()}
            tone="secondary"
          >
            <ButtonText>+ Add baseline item</ButtonText>
          </Button>
          {!loading && items.length === 0 ? (
            <Text style={styles.body}>
              No baseline or routine recorded yet.
            </Text>
          ) : null}
          {items.map((item) => {
            const entry = entries.find(
              (candidate) => candidate.id === item.rule.baselineEntryId,
            );
            const applicable = item.assessment.status !== 'not_applicable';
            return (
              <View key={item.instance.id} style={styles.card}>
                <Text style={styles.title}>{item.rule.title}</Text>
                {entry ? (
                  <Text style={styles.body}>
                    History:{' '}
                    {
                      historyOptions.find(
                        (option) => option.value === entry.status,
                      )?.label
                    }
                  </Text>
                ) : null}
                <Text style={styles.body}>
                  Status: {item.assessment.status.replaceAll('_', ' ')}
                </Text>
                <Text style={styles.body}>
                  {describeMaintenanceSchedule(item.rule.schedule)}
                </Text>
                <Text style={styles.body}>
                  Last service:{' '}
                  {item.instance.lastService.completedOn ?? 'date unknown'} ·{' '}
                  {item.instance.lastService.mileage === null
                    ? 'mileage unknown'
                    : `${item.instance.lastService.mileage} ${item.instance.lastService.mileageUnit}`}
                </Text>
                {entry?.notes ? (
                  <Text style={styles.body}>{entry.notes}</Text>
                ) : null}
                {entry ? (
                  <Button
                    disabled={saving}
                    onPress={() => editBaseline(entry)}
                    tone="secondary"
                  >
                    <ButtonText>Edit baseline</ButtonText>
                  </Button>
                ) : null}
                {applicable ? (
                  <>
                    <Button
                      disabled={saving}
                      onPress={() => editItem(item, 'service')}
                      tone="secondary"
                    >
                      <ButtonText>Record previous service</ButtonText>
                    </Button>
                    <Button
                      disabled={saving}
                      onPress={() => editItem(item, 'schedule')}
                      tone="secondary"
                    >
                      <ButtonText>Change reminder interval</ButtonText>
                    </Button>
                  </>
                ) : null}
              </View>
            );
          })}
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.title}>
            {mode === 'baseline' ? 'Baseline item' : selected?.rule.title}
          </Text>
          {mode === 'baseline' ? (
            <>
              <Text style={styles.label}>Maintenance item name</Text>
              <TextInput
                accessibilityLabel="Baseline item name"
                editable={!saving}
                value={label}
                onChangeText={setLabel}
                maxLength={200}
                style={styles.input}
              />
              <Text style={styles.label}>History</Text>
              {historyOptions.map((option) => (
                <Button
                  key={option.value}
                  accessibilityState={{ selected: history === option.value }}
                  disabled={saving}
                  onPress={() => setHistory(option.value)}
                  tone="selection"
                >
                  <ButtonText>{option.label}</ButtonText>
                </Button>
              ))}
              <Text style={styles.body}>
                Known keeps recorded facts; it does not guess a service date.
                Unknown clears the current facts while retaining earlier
                entries. Not applicable turns this routine off.
              </Text>
            </>
          ) : null}
          {mode === 'service' ? (
            <>
              <Text style={styles.body}>
                Record past service, not work completed now. Leave an unknown
                date or mileage blank. This does not clear a Needs attention
                flag.
              </Text>
              <Text style={styles.label}>Service date (account timezone)</Text>
              <TextInput
                accessibilityLabel="Previous service date"
                editable={!saving}
                value={serviceDate}
                onChangeText={setServiceDate}
                placeholder="YYYY-MM-DD"
                maxLength={10}
                autoCapitalize="none"
                style={styles.input}
              />
              <Text style={styles.label}>Mileage at service</Text>
              <TextInput
                accessibilityLabel="Mileage at previous service"
                editable={!saving}
                value={mileage}
                onChangeText={setMileage}
                keyboardType="numeric"
                style={styles.input}
              />
            </>
          ) : null}
          {mode === 'schedule' && selected ? (
            <>
              <Text style={styles.body}>
                Original recommendation:{' '}
                {describeMaintenanceSchedule(selected.rule.sourceSchedule)}
              </Text>
              <Text style={styles.body}>
                Source: {selected.rule.source.label} ·{' '}
                {selected.rule.source.version}. Changes affect your reminder;
                the original stays saved.
              </Text>
              {(['manual', 'interval'] as const).map((value) => (
                <Button
                  key={value}
                  disabled={saving}
                  accessibilityState={{ selected: scheduleMode === value }}
                  onPress={() => setScheduleMode(value)}
                  tone="selection"
                >
                  <ButtonText>
                    {value === 'manual' ? 'Manual' : 'Recurring interval'}
                  </ButtonText>
                </Button>
              ))}
              {scheduleMode === 'interval' ? (
                <>
                  <Text style={styles.body}>
                    Leave unused triggers blank. Combined triggers use whichever
                    comes first.
                  </Text>
                  <Text style={styles.label}>Mileage interval</Text>
                  <TextInput
                    accessibilityLabel="Maintenance mileage interval"
                    editable={!saving}
                    value={mileageInterval}
                    onChangeText={setMileageInterval}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                  <Text style={styles.label}>Time interval</Text>
                  <TextInput
                    accessibilityLabel="Maintenance time interval"
                    editable={!saving}
                    value={timeInterval}
                    onChangeText={setTimeInterval}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                  {(['days', 'months'] as const).map((value) => (
                    <Button
                      key={value}
                      disabled={saving}
                      accessibilityState={{ selected: timeUnit === value }}
                      onPress={() => setTimeUnit(value)}
                      tone="selection"
                    >
                      <ButtonText>{value}</ButtonText>
                    </Button>
                  ))}
                  <Text style={styles.label}>
                    Completed motorsport Event interval
                  </Text>
                  <TextInput
                    accessibilityLabel="Maintenance completed Event interval"
                    editable={!saving}
                    value={eventInterval}
                    onChangeText={setEventInterval}
                    keyboardType="numeric"
                    style={styles.input}
                  />
                  <Text style={styles.body}>
                    Event counts stay unknown until completed Event records are
                    connected.
                  </Text>
                </>
              ) : null}
              <Button
                disabled={saving}
                onPress={() => {
                  const client = new SupabaseMaintenanceService(supabase!);
                  void save(() =>
                    client.overrideSchedule(
                      selected.instance.id,
                      selected.rule.sourceSchedule,
                    ),
                  );
                }}
                tone="secondary"
              >
                <ButtonText>Restore original schedule</ButtonText>
              </Button>
            </>
          ) : null}
          {mode === 'service' ||
          (mode === 'schedule' && scheduleMode === 'interval') ? (
            <>
              <Text style={styles.label}>Mileage unit</Text>
              {(['mi', 'km'] as const).map((unit) => (
                <Button
                  key={unit}
                  disabled={saving}
                  accessibilityState={{ selected: mileageUnit === unit }}
                  onPress={() => setMileageUnit(unit)}
                  tone="selection"
                >
                  <ButtonText>{unit}</ButtonText>
                </Button>
              ))}
            </>
          ) : null}
          {mode !== 'schedule' ? (
            <>
              <Text style={styles.label}>Notes (optional)</Text>
              <TextInput
                accessibilityLabel="Maintenance notes"
                editable={!saving}
                value={notes}
                onChangeText={setNotes}
                multiline
                maxLength={10000}
                style={styles.input}
              />
            </>
          ) : null}
          <Button
            disabled={saving || loading}
            onPress={saveForm}
            tone="primary"
          >
            <ButtonText>{saving ? 'Saving…' : 'Save'}</ButtonText>
          </Button>
          <Button
            disabled={saving}
            onPress={() => {
              setMode(null);
              setSelected(null);
              setError(null);
            }}
            tone="secondary"
          >
            <ButtonText>Cancel</ButtonText>
          </Button>
        </View>
      )}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: tokens.spacing.md, gap: 12, paddingBottom: 48 },
  heading: { color: tokens.colors.text, fontSize: 24, fontWeight: '700' },
  title: { color: tokens.colors.text, fontSize: 18, fontWeight: '700' },
  body: { color: tokens.colors.muted, fontSize: 16, lineHeight: 23 },
  label: { color: tokens.colors.text, fontSize: 16, fontWeight: '600' },
  card: {
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radius,
    padding: tokens.spacing.md,
    gap: 12,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: tokens.colors.text,
  },
  error: { color: '#b91c1c', fontSize: 16 },
});
