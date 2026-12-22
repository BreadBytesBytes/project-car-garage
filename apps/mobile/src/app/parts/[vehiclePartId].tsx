import type {
  PartLifecycleStatus,
  Task,
  TaskPartRequirementType,
  Uuid,
  Vehicle,
  VehicleConfiguration,
  VehiclePartDetail,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  EmptyState,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { supabase } from '../../lib/supabase';
import { RetailerOffersSection } from '../../components/RetailerOffersSection';
import { SupabasePartService } from '../../services/parts';
import { SupabaseTaskService } from '../../services/tasks';
import { SupabaseVehicleService } from '../../services/vehicles';

const statuses: readonly PartLifecycleStatus[] = [
  'wanted',
  'researching',
  'ordered',
  'owned',
  'installed',
  'removed',
  'returned',
  'sold',
  'canceled',
];
const relationshipTypes: readonly TaskPartRequirementType[] = [
  'required',
  'optional',
  'related',
];

export default function PartDetailScreen() {
  const { vehiclePartId } = useLocalSearchParams<{ vehiclePartId: string }>();
  const [configuration, setConfiguration] =
    useState<VehicleConfiguration | null>(null);
  const [detail, setDetail] = useState<VehiclePartDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [relationship, setRelationship] =
    useState<TaskPartRequirementType>('required');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [tasks, setTasks] = useState<readonly Task[]>([]);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !vehiclePartId) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const result = await new SupabasePartService(supabase).getVehiclePart(
        vehiclePartId as Uuid,
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setDetail(result.data);
      const vehicleId = result.data.vehiclePart.vehicleId;
      const [vehicleResult, configurationResult, taskResult] =
        await Promise.all([
          new SupabaseVehicleService(supabase).getVehicle(vehicleId),
          new SupabaseVehicleService(supabase).getVehicleConfiguration(
            vehicleId,
          ),
          new SupabaseTaskService(supabase).listTasks(vehicleId),
        ]);
      if (!vehicleResult.ok) setError(vehicleResult.error.message);
      else if (!configurationResult.ok)
        setError(configurationResult.error.message);
      else if (!taskResult.ok) setError(taskResult.error.message);
      else {
        setVehicle(vehicleResult.data);
        setConfiguration(configurationResult.data);
        setTasks(taskResult.data);
      }
    } catch {
      setError('Unable to load this Part. Try again.');
    } finally {
      setLoading(false);
    }
  }, [vehiclePartId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function setLifecycleStatus(status: PartLifecycleStatus) {
    if (!supabase || !detail) return;
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result =
        status === 'owned'
          ? await new SupabasePartService(supabase).markReceived(
              detail.vehiclePart.id,
            )
          : await new SupabasePartService(supabase).setLifecycleStatus(
              detail.vehiclePart.id,
              status,
            );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setDetail(result.data);
      setNotice(
        status === 'owned'
          ? 'Part marked Ready to Install.'
          : `Part moved to ${label(status)}.`,
      );
    } catch {
      setError('Unable to update this Part. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function associateTask() {
    if (!supabase || !detail || !selectedTaskId) {
      setError('Choose a Task.');
      return;
    }
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result = await new SupabasePartService(supabase).associateTask(
        detail.vehiclePart.id,
        selectedTaskId as Uuid,
        relationship,
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSelectedTaskId('');
      setNotice('Task association added.');
      await load();
    } catch {
      setError('Unable to associate this Part with the Task. Try again.');
    } finally {
      setWorking(false);
    }
  }

  if (loading && !detail) {
    return <ActivityIndicator accessibilityLabel="Loading Part" size="large" />;
  }
  if (!detail) {
    return (
      <EmptyState
        body={error ?? 'Part not found.'}
        title="Unable to open Part"
      />
    );
  }

  const { part, vehiclePart } = detail;
  const availableTasks = tasks.filter(
    (task) =>
      !detail.taskRelations.some((relation) => relation.taskId === task.id),
  );
  const vehicleName = vehicle
    ? vehicle.nickname || `${vehicle.year} ${vehicle.make} ${vehicle.model}`
    : 'Vehicle';

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text style={styles.eyebrow}>
        {vehiclePart.status === 'owned'
          ? 'Ready to Install'
          : label(vehiclePart.status)}
      </Text>
      <Text style={styles.title}>{part.name}</Text>
      <Text style={styles.meta}>{vehicleName}</Text>
      {[part.manufacturer, part.partNumber].some(Boolean) ? (
        <Text style={styles.identity}>
          {[part.manufacturer, part.partNumber].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      <Section title="Part details">
        <Detail label="Category" value={part.category ?? 'Not recorded'} />
        <Detail label="Quantity" value={String(vehiclePart.quantity)} />
        {part.notes ? <Detail label="Notes" value={part.notes} /> : null}
        {vehiclePart.orderDate ? (
          <Detail label="Ordered" value={vehiclePart.orderDate} />
        ) : null}
        {vehiclePart.receivedDate ? (
          <Detail label="Received" value={vehiclePart.receivedDate} />
        ) : null}
        {vehiclePart.installedDate ? (
          <Detail label="Installed" value={vehiclePart.installedDate} />
        ) : null}
      </Section>

      <Section title="Fitment">
        <Detail
          label="Target"
          value={fitmentTarget(vehiclePart, configuration, vehicleName)}
        />
        <Detail label="Confidence" value={label(vehiclePart.fitmentStatus)} />
        <Text style={styles.help}>
          A claimed fitment is not treated as verified until you confirm it.
        </Text>
      </Section>

      <Section title="Lifecycle">
        <Text style={styles.help}>
          Ready to Install means the Part is owned, but not installed.
        </Text>
        <View style={styles.options}>
          {statuses.map((status) => (
            <Choice
              disabled={working}
              key={status}
              label={status === 'owned' ? 'Ready to Install' : label(status)}
              onPress={() => void setLifecycleStatus(status)}
              selected={vehiclePart.status === status}
            />
          ))}
        </View>
      </Section>

      <RetailerOffersSection
        onPurchaseRecorded={() => void load()}
        vehiclePartId={vehiclePart.id}
      />

      <Section title="Tasks">
        {detail.taskRelations.length === 0 ? (
          <Text style={styles.help}>
            This Part is not associated with a Task.
          </Text>
        ) : (
          detail.taskRelations.map((relation) => (
            <View key={relation.taskId} style={styles.relation}>
              <Text style={styles.itemTitle}>
                {tasks.find((task) => task.id === relation.taskId)?.title ??
                  'Associated Task'}
              </Text>
              <Text style={styles.meta}>{label(relation.type)}</Text>
            </View>
          ))
        )}
        {availableTasks.length > 0 ? (
          <>
            <Text style={styles.itemTitle}>Associate another Task</Text>
            <View style={styles.options}>
              {availableTasks.map((task) => (
                <Choice
                  disabled={working}
                  key={task.id}
                  label={task.title}
                  onPress={() => setSelectedTaskId(task.id)}
                  selected={selectedTaskId === task.id}
                />
              ))}
            </View>
            <View style={styles.options}>
              {relationshipTypes.map((type) => (
                <Choice
                  disabled={working}
                  key={type}
                  label={label(type)}
                  onPress={() => setRelationship(type)}
                  selected={relationship === type}
                />
              ))}
            </View>
            <Button
              accessibilityLabel="Associate Part with Task"
              accessibilityState={{ disabled: working }}
              disabled={working}
              onPress={() => void associateTask()}
              style={styles.primaryButton}
            >
              {working ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <ButtonText style={styles.primaryText}>
                  Associate Task
                </ButtonText>
              )}
            </Button>
          </>
        ) : (
          <Text style={styles.help}>
            Create an active Task for this vehicle to add another association.
          </Text>
        )}
      </Section>
    </FormScrollView>
  );
}

function fitmentTarget(
  vehiclePart: VehiclePartDetail['vehiclePart'],
  configuration: VehicleConfiguration | null,
  vehicleName: string,
) {
  if (vehiclePart.fitmentScope === 'vehicle')
    return `Whole Vehicle: ${vehicleName}`;
  if (vehiclePart.fitmentScope === 'custom') {
    return vehiclePart.fitmentContext || 'Custom context not recorded';
  }
  const component = configuration?.components.find(
    (item) => item.id === vehiclePart.fitmentEntityId,
  );
  if (component) {
    return (
      [component.manufacturer, component.model || component.family]
        .filter(Boolean)
        .join(' ') || label(component.componentType)
    );
  }
  const modification = configuration?.modifications.find(
    (item) => item.id === vehiclePart.fitmentEntityId,
  );
  return modification?.name ?? label(vehiclePart.fitmentScope);
}

function Choice({
  disabled,
  label: text,
  onPress,
  selected,
}: {
  disabled: boolean;
  label: string;
  onPress(): void;
  selected: boolean;
}) {
  return (
    <Button
      accessibilityLabel={text}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={selected ? styles.selected : styles.choice}
    >
      <ButtonText style={styles.choiceText}>{text}</ButtonText>
    </Button>
  );
}

function Detail({ label: text, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{text}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function Section({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function label(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const styles = StyleSheet.create({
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
    gap: 14,
    maxWidth: 720,
    padding: 20,
    paddingBottom: 48,
    width: '100%',
  },
  detailLabel: { color: tokens.colors.muted, fontSize: 13 },
  detailRow: { gap: 2 },
  detailValue: { color: tokens.colors.text, fontSize: 15 },
  error: { color: '#b91c1c', fontSize: 15 },
  eyebrow: {
    color: tokens.colors.accent,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  help: { color: tokens.colors.muted, fontSize: 14, lineHeight: 20 },
  identity: { color: tokens.colors.text, fontSize: 16 },
  itemTitle: { color: tokens.colors.text, fontSize: 15, fontWeight: '700' },
  meta: { color: tokens.colors.muted, fontSize: 13, lineHeight: 19 },
  notice: { color: '#166534', fontSize: 15 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 13,
  },
  primaryText: { color: '#ffffff', fontWeight: '700' },
  relation: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 3,
    paddingTop: 10,
  },
  section: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 10,
    padding: 14,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: 18, fontWeight: '700' },
  selected: {
    backgroundColor: '#ffedd5',
    borderColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    borderWidth: 2,
    minHeight: 44,
    padding: 10,
  },
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
