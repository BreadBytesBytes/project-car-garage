import type {
  Task,
  Uuid,
  Vehicle,
  WorkPlanTimeBucket,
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
import { SupabaseWorkPlanService } from '../../services/workPlans';

const timeBuckets: readonly WorkPlanTimeBucket[] = [
  'under_1_hour',
  '1_to_2_hours',
  'half_day',
  'full_day',
  'multi_day',
];

export default function NewWorkPlanScreen() {
  const params = useLocalSearchParams<{
    taskId?: string;
    vehicleId?: string;
  }>();
  const router = useRouter();
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>(
    params.taskId ? [params.taskId] : [],
  );
  const [tasks, setTasks] = useState<readonly Task[]>([]);
  const [timeBucket, setTimeBucket] = useState<
    WorkPlanTimeBucket | undefined
  >();
  const [title, setTitle] = useState('Next work session');
  const [vehicleId, setVehicleId] = useState(params.vehicleId ?? '');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);

  useEffect(() => {
    void (async () => {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }
      try {
        const [vehicleResult, taskResult] = await Promise.all([
          new SupabaseVehicleService(supabase).listVehicles(),
          new SupabaseTaskService(supabase).listTasks(),
        ]);
        if (!vehicleResult.ok) setError(vehicleResult.error.message);
        else if (!taskResult.ok) setError(taskResult.error.message);
        else {
          setVehicles(vehicleResult.data);
          setTasks(taskResult.data);
          if (!params.vehicleId && vehicleResult.data.length === 1) {
            setVehicleId(vehicleResult.data[0].id);
          }
        }
      } catch {
        setError('Unable to prepare the Work Plan. Try again.');
      } finally {
        setLoading(false);
      }
    })();
  }, [params.vehicleId]);

  function chooseVehicle(id: string) {
    setVehicleId(id);
    setSelectedTaskIds((current) =>
      current.filter((taskId) =>
        tasks.some((task) => task.id === taskId && task.vehicleId === id),
      ),
    );
  }

  function toggleTask(id: string) {
    setSelectedTaskIds((current) =>
      current.includes(id)
        ? current.filter((taskId) => taskId !== id)
        : [...current, id],
    );
  }

  async function save() {
    if (!supabase || !vehicleId) {
      setError('Choose a Vehicle.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const result = await new SupabaseWorkPlanService(supabase).createPlan({
        vehicleId: vehicleId as Uuid,
        title,
        taskIds: selectedTaskIds as Uuid[],
        plannedDate: date || undefined,
        availableTimeBucket: timeBucket,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/work-plans/[workPlanId]',
        params: { workPlanId: result.data.id },
      });
    } catch {
      setError('Unable to create the Work Plan. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <ActivityIndicator
        accessibilityLabel="Loading Work Plan form"
        size="large"
      />
    );
  }
  if (vehicles.length === 0) {
    return (
      <EmptyState
        body={error ?? 'Add a Vehicle before planning a work session.'}
        title="No Vehicle available"
      />
    );
  }
  const vehicleTasks = tasks.filter((task) => task.vehicleId === vehicleId);

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={styles.container}
    >
      <Text style={styles.title}>Create Work Plan</Text>
      <Text style={styles.body}>
        Group the Tasks you can realistically tackle in one garage session.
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
            onPress={() => chooseVehicle(vehicle.id)}
            selected={vehicleId === vehicle.id}
          />
        ))}
      </View>
      <Text style={styles.label}>Plan title</Text>
      <TextInput
        accessibilityLabel="Work Plan title"
        onChangeText={setTitle}
        style={styles.input}
        value={title}
      />
      <Text style={styles.label}>Tasks (tap in intended order)</Text>
      {vehicleTasks.length === 0 ? (
        <Text style={styles.meta}>No active Tasks for this Vehicle.</Text>
      ) : (
        <View style={styles.taskList}>
          {vehicleTasks.map((task) => {
            const order = selectedTaskIds.indexOf(task.id);
            return (
              <Choice
                key={task.id}
                label={`${order >= 0 ? `${order + 1}. ` : ''}${task.title} (${label(task.status)})`}
                onPress={() => toggleTask(task.id)}
                selected={order >= 0}
              />
            );
          })}
        </View>
      )}
      <Text style={styles.label}>Available time (optional)</Text>
      <View style={styles.options}>
        {timeBuckets.map((bucket) => (
          <Choice
            key={bucket}
            label={label(bucket)}
            onPress={() => setTimeBucket(bucket)}
            selected={timeBucket === bucket}
          />
        ))}
      </View>
      <Text style={styles.label}>Planned date (optional)</Text>
      <TextInput
        accessibilityLabel="Work Plan date"
        onChangeText={setDate}
        placeholder="YYYY-MM-DD"
        style={styles.input}
        value={date}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        disabled={saving}
        onPress={() => void save()}
        style={styles.primaryButton}
      >
        {saving ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <ButtonText style={styles.primaryText}>Create Work Plan</ButtonText>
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
  choiceText: {
    color: tokens.colors.text,
    fontWeight: '600',
    textAlign: 'left',
  },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 10,
    maxWidth: 720,
    padding: 20,
    paddingBottom: 48,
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
  meta: { color: tokens.colors.muted, fontSize: 13 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 13,
  },
  primaryText: { color: '#ffffff', fontWeight: '700' },
  selected: {
    backgroundColor: '#dbeafe',
    borderColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    borderWidth: 2,
    minHeight: 44,
    padding: 10,
  },
  taskList: { alignItems: 'stretch', gap: 8 },
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
