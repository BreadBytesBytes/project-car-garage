import type {
  Task,
  Uuid,
  Vehicle,
  WorkPlanTimeBucket,
  GarageEvent,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  Disclosure,
  EmptyState,
  tokens,
} from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabaseTaskService } from '../../services/tasks';
import { SupabaseVehicleService } from '../../services/vehicles';
import { SupabaseWorkPlanService } from '../../services/workPlans';
import { SupabaseEventPreparationService } from '../../services/eventPreparation';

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
    eventId?: string;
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
  const [showTiming, setShowTiming] = useState(false);
  const [eventContext, setEventContext] = useState<GarageEvent | null>(null);
  const [retry, setRetry] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError(null);
      setEventContext(null);
      setVehicles([]);
      setTasks([]);
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }
      try {
        const [vehicleResult, taskResult, preparationResult] =
          await Promise.all([
            new SupabaseVehicleService(supabase).listVehicles(),
            params.eventId
              ? Promise.resolve(null)
              : new SupabaseTaskService(supabase).listTasks(),
            params.eventId
              ? new SupabaseEventPreparationService(supabase).getPreparation(
                  params.eventId as Uuid,
                )
              : Promise.resolve(null),
          ]);
        if (!active) return;
        if (!vehicleResult.ok) setError(vehicleResult.error.message);
        else if (taskResult && !taskResult.ok)
          setError(taskResult.error.message);
        else if (preparationResult && !preparationResult.ok)
          setError(preparationResult.error.message);
        else {
          const event = preparationResult?.ok
            ? preparationResult.data.detail.event
            : null;
          if (
            params.eventId &&
            (!event ||
              event.status !== 'planned' ||
              (params.vehicleId && params.vehicleId !== event.vehicleId))
          ) {
            setError('Choose a planned Event belonging to this Vehicle.');
            return;
          }
          setVehicles(vehicleResult.data);
          setTasks(
            preparationResult?.ok
              ? preparationResult.data.tasks
              : taskResult?.ok
                ? taskResult.data
                : [],
          );
          setEventContext(event);
          if (event) {
            setVehicleId(event.vehicleId);
            setTitle(`Prep: ${event.name}`.slice(0, 200));
          } else if (!params.vehicleId && vehicleResult.data.length === 1) {
            setVehicleId(vehicleResult.data[0].id);
          }
        }
      } catch {
        if (active) setError('Unable to prepare the Work Plan. Try again.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [params.vehicleId, params.eventId, retry]);

  function chooseVehicle(id: string) {
    if (eventContext && eventContext.vehicleId !== id) return;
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
    if (saving) return;
    if (!supabase || !vehicleId) {
      setError('Choose a Vehicle.');
      return;
    }
    if (
      params.eventId &&
      (!eventContext ||
        eventContext.id !== params.eventId ||
        eventContext.vehicleId !== vehicleId)
    ) {
      setError('Reload the Event context before creating its Work Plan.');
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
        ...(eventContext ? { eventId: eventContext.id } : {}),
      });
      if (!mounted.current) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/work-plans/[workPlanId]',
        params: { workPlanId: result.data.id },
      });
    } catch {
      if (mounted.current)
        setError(
          'Unable to confirm the Work Plan save. Your entries are retained; check Work for a saved plan before retrying.',
        );
    } finally {
      if (mounted.current) setSaving(false);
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
    if (error)
      return (
        <View style={styles.content}>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry loading Work Plan</ButtonText>
          </Button>
        </View>
      );
    return (
      <EmptyState
        body={error ?? 'Add a Vehicle before planning a work session.'}
        title="No Vehicle available"
      />
    );
  }
  const vehicleTasks = tasks.filter((task) => task.vehicleId === vehicleId);

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text style={styles.title}>Create Work Plan</Text>
      <Text style={styles.body}>
        Group the Tasks you can realistically tackle in one garage session.
      </Text>
      {eventContext ? (
        <Text style={styles.body}>
          Preparing for {eventContext.name} · {eventContext.eventOn}. Choose
          Tasks in the order you intend to do them. Nothing is selected
          automatically.
        </Text>
      ) : null}
      <Text style={styles.label}>Vehicle</Text>
      <View style={styles.options}>
        {vehicles
          .filter(
            (vehicle) => !eventContext || vehicle.id === eventContext.vehicleId,
          )
          .map((vehicle) => (
            <Choice
              key={vehicle.id}
              label={
                vehicle.nickname ||
                `${vehicle.year} ${vehicle.make} ${vehicle.model}`
              }
              onPress={() => chooseVehicle(vehicle.id)}
              selected={vehicleId === vehicle.id}
              disabled={saving}
            />
          ))}
      </View>
      <Text style={styles.label}>Plan title</Text>
      <TextInput
        accessibilityLabel="Work Plan title"
        onChangeText={setTitle}
        style={styles.input}
        value={title}
        editable={!saving}
      />
      <Text style={styles.label}>Tasks (tap in intended order)</Text>
      {vehicleTasks.length === 0 ? (
        <Text style={styles.meta}>
          No active Tasks for this Vehicle. Create a Task in Work, then return
          here to plan it.
        </Text>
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
                disabled={saving}
              />
            );
          })}
        </View>
      )}
      <Disclosure
        title="Session timing (optional)"
        expanded={showTiming || !!error}
        onToggle={() => setShowTiming(!showTiming)}
      >
        <Text style={styles.label}>Available time (optional)</Text>
        <View style={styles.options}>
          {timeBuckets.map((bucket) => (
            <Choice
              key={bucket}
              label={label(bucket)}
              onPress={() => setTimeBucket(bucket)}
              selected={timeBucket === bucket}
              disabled={saving}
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
          editable={!saving}
        />
      </Disclosure>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button disabled={saving} onPress={() => void save()} tone="primary">
        {saving ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <ButtonText>Create Work Plan</ButtonText>
        )}
      </Button>
    </FormScrollView>
  );
}

function Choice({
  label: text,
  onPress,
  selected,
  disabled = false,
}: {
  label: string;
  onPress(): void;
  selected: boolean;
  disabled?: boolean;
}) {
  return (
    <Button
      onPress={onPress}
      tone="selection"
      accessibilityState={{ selected: selected }}
      disabled={disabled}
    >
      <ButtonText>{text}</ButtonText>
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
  taskList: { alignItems: 'stretch', gap: 8 },
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
