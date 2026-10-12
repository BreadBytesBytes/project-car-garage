import type {
  TaskDurationBucket,
  TaskPriority,
  TaskType,
  Uuid,
  Vehicle,
} from '@project-car-garage/domain';
import { Button, ButtonText, EmptyState, tokens } from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabaseTaskService } from '../../services/tasks';
import { SupabaseVehicleService } from '../../services/vehicles';

const priorities: readonly TaskPriority[] = [
  'urgent',
  'soon',
  'before_next_event',
  'whenever',
];
const types: readonly TaskType[] = [
  'inspection',
  'repair',
  'research',
  'other',
];
const durations: readonly TaskDurationBucket[] = [
  'under_30_minutes',
  '30_to_60_minutes',
  '1_to_2_hours',
  'half_day',
  'full_day',
  'multi_day',
];

export default function NewTaskScreen() {
  const { issueId, vehicleId: initialVehicleId } = useLocalSearchParams<{
    issueId?: string;
    vehicleId?: string;
  }>();
  const router = useRouter();
  const [componentArea, setComponentArea] = useState('');
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState<TaskDurationBucket | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [priority, setPriority] = useState<TaskPriority>('whenever');
  const [saving, setSaving] = useState(false);
  const [supplies, setSupplies] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<TaskType>('other');
  const [vehicleId, setVehicleId] = useState(initialVehicleId ?? '');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);

  useEffect(() => {
    void (async () => {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }
      try {
        const result = await new SupabaseVehicleService(
          supabase,
        ).listVehicles();
        if (!result.ok) {
          setError(result.error.message);
          return;
        }
        setVehicles(result.data);
        if (!initialVehicleId && result.data.length === 1)
          setVehicleId(result.data[0].id);
      } catch {
        setError('Unable to prepare the Task form. Try again.');
      } finally {
        setLoading(false);
      }
    })();
  }, [initialVehicleId]);

  async function save() {
    if (!supabase || !vehicleId) {
      setError('Choose a Vehicle for this Task.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await new SupabaseTaskService(supabase).createTask({
        vehicleId: vehicleId as Uuid,
        issueId: issueId as Uuid | undefined,
        title,
        description: description || undefined,
        type,
        priority,
        componentArea: componentArea || undefined,
        estimatedDurationBucket: duration,
        targetDate: targetDate || undefined,
        toolsSupplies: supplies
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/tasks/[taskId]',
        params: { taskId: result.data.id },
      });
    } catch {
      setError('Unable to create the Task. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading)
    return (
      <ActivityIndicator accessibilityLabel="Loading Task form" size="large" />
    );
  if (vehicles.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <EmptyState
          body={error ?? 'Add a Vehicle before creating a Task.'}
          title="No Vehicle available"
        />
        {!error ? (
          <Button
            onPress={() => router.push('/vehicles/new')}
            style={styles.saveButton}
          >
            <ButtonText style={styles.saveText}>Add Vehicle</ButtonText>
          </Button>
        ) : null}
      </View>
    );
  }
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={styles.container}
    >
      <Text style={styles.title}>Create Task</Text>
      <Text style={styles.body}>
        Record the action you intend to perform. This stays separate from the
        observed Issue.
      </Text>
      <Text style={styles.label}>Vehicle</Text>
      <View style={styles.options}>
        {vehicles.map((vehicle) => (
          <Choice
            key={vehicle.id}
            label={
              vehicle.nickname ||
              `${vehicle.year} ${vehicle.make} ${vehicle.model}`
            }
            selected={vehicleId === vehicle.id}
            onPress={() => setVehicleId(vehicle.id)}
          />
        ))}
      </View>
      <Field
        label="Task title"
        value={title}
        onChange={setTitle}
        placeholder="Replace front brake pads"
      />
      <Field
        label="Details (optional)"
        value={description}
        onChange={setDescription}
        multiline
      />
      <Text style={styles.label}>Priority</Text>
      <View style={styles.options}>
        {priorities.map((value) => (
          <Choice
            key={value}
            label={label(value)}
            selected={priority === value}
            onPress={() => setPriority(value)}
          />
        ))}
      </View>
      <Text style={styles.label}>Type</Text>
      <View style={styles.options}>
        {types.map((value) => (
          <Choice
            key={value}
            label={label(value)}
            selected={type === value}
            onPress={() => setType(value)}
          />
        ))}
      </View>
      <Text style={styles.label}>Estimated duration (optional)</Text>
      <View style={styles.options}>
        {durations.map((value) => (
          <Choice
            key={value}
            label={label(value)}
            selected={duration === value}
            onPress={() => setDuration(value)}
          />
        ))}
      </View>
      <Field
        label="Component/access area (optional)"
        value={componentArea}
        onChange={setComponentArea}
        placeholder="Front brakes"
      />
      <Field
        label="Target date (optional)"
        value={targetDate}
        onChange={setTargetDate}
        placeholder="YYYY-MM-DD"
      />
      <Field
        label="Tools and supplies (optional, comma separated)"
        value={supplies}
        onChange={setSupplies}
        placeholder="Jack stands, brake cleaner"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        disabled={saving}
        onPress={() => void save()}
        style={styles.saveButton}
      >
        {saving ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <ButtonText style={styles.saveText}>Create Task</ButtonText>
        )}
      </Button>
    </ScrollView>
  );
}

function Choice({
  label: text,
  onPress,
  selected,
}: {
  label: string;
  onPress(): void;
  selected: boolean;
}) {
  return (
    <Button
      onPress={onPress}
      style={selected ? styles.selected : styles.choice}
    >
      <ButtonText style={styles.choiceText}>{text}</ButtonText>
    </Button>
  );
}
function Field({
  label: text,
  multiline,
  onChange,
  placeholder,
  value,
}: {
  label: string;
  multiline?: boolean;
  onChange(value: string): void;
  placeholder?: string;
  value: string;
}) {
  return (
    <>
      <Text style={styles.label}>{text}</Text>
      <TextInput
        accessibilityLabel={text}
        multiline={multiline}
        onChangeText={onChange}
        placeholder={placeholder}
        style={[styles.input, multiline && styles.multiline]}
        value={value}
      />
    </>
  );
}
function label(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
const styles = StyleSheet.create({
  body: { color: tokens.colors.muted, fontSize: 15, lineHeight: 22 },
  choice: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 11,
  },
  choiceText: { color: tokens.colors.text, fontWeight: '600' },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 10,
    maxWidth: 720,
    padding: 20,
    paddingBottom: 48,
    width: '100%',
  },
  emptyContainer: {
    alignSelf: 'center',
    gap: 12,
    maxWidth: 720,
    padding: 20,
    width: '100%',
  },
  error: { color: '#b91c1c', fontSize: 15 },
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
  multiline: { minHeight: 90, paddingVertical: 12, textAlignVertical: 'top' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  saveButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 14,
  },
  saveText: { color: '#ffffff', fontWeight: '700' },
  selected: {
    backgroundColor: '#dbeafe',
    borderColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    borderWidth: 2,
    minHeight: 44,
    padding: 10,
  },
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
