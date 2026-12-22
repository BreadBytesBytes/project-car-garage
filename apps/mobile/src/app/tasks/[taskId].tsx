import type {
  ServiceResult,
  Task,
  TaskBlockerType,
  TaskDetail,
  TaskPriority,
  TaskRelationType,
  TaskStatus,
  Uuid,
} from '@project-car-garage/domain';
import { evaluateTaskReadiness } from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  EmptyState,
  Disclosure,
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

import { supabase } from '../../lib/supabase';
import { SupabaseTaskService } from '../../services/tasks';

const statuses: readonly TaskStatus[] = [
  'backlog',
  'planned',
  'blocked',
  'ready',
  'in_progress',
  'completed',
  'canceled',
];
const priorities: readonly TaskPriority[] = [
  'urgent',
  'soon',
  'before_next_event',
  'whenever',
];
const blockerTypes: readonly TaskBlockerType[] = [
  'waiting_for_part',
  'tool',
  'research',
  'task',
  'unexpected_issue',
  'time',
  'other',
];
const relationTypes: readonly TaskRelationType[] = [
  'blocks',
  'related',
  'same_access_area',
  'recommended_with',
];

export default function TaskDetailScreen() {
  const { taskId } = useLocalSearchParams<{ taskId: string }>();
  const router = useRouter();
  const [blockerDetails, setBlockerDetails] = useState('');
  const [blockerTaskId, setBlockerTaskId] = useState('');
  const [blockerType, setBlockerType] =
    useState<TaskBlockerType>('waiting_for_part');
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [peerTasks, setPeerTasks] = useState<readonly Task[]>([]);
  const [relatedTaskId, setRelatedTaskId] = useState('');
  const [relationType, setRelationType] = useState<TaskRelationType>('related');
  const [working, setWorking] = useState(false);
  const [showSources, setShowSources] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !taskId) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const service = new SupabaseTaskService(supabase);
      const result = await service.getTaskDetail(taskId as Uuid);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      const tasksResult = await service.listTasks(
        result.data.task.vehicleId,
        true,
      );
      if (!tasksResult.ok) {
        setError(tasksResult.error.message);
        return;
      }
      setDetail(result.data);
      setPeerTasks(tasksResult.data.filter((task) => task.id !== taskId));
    } catch {
      setError('Unable to load the Task. Try again.');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function perform(
    action: (service: SupabaseTaskService) => Promise<ServiceResult<unknown>>,
    message: string,
  ) {
    if (!supabase) return false;
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result = await action(new SupabaseTaskService(supabase));
      if (!result.ok) {
        setError(result.error.message);
        return false;
      }
      setNotice(message);
      await load();
      return true;
    } catch {
      setError('Unable to update the Task. Try again.');
      return false;
    } finally {
      setWorking(false);
    }
  }

  async function addBlocker() {
    if (!taskId) return;
    const added = await perform(
      (service) =>
        service.addBlocker(
          taskId as Uuid,
          blockerType,
          blockerDetails || undefined,
          blockerType === 'task' ? (blockerTaskId as Uuid) : undefined,
        ),
      'Blocker added. The Task is now Blocked.',
    );
    if (added) {
      setBlockerDetails('');
      setBlockerTaskId('');
    }
  }

  async function addRelation() {
    if (!taskId || !relatedTaskId) {
      setError('Choose a related Task.');
      return;
    }
    const added = await perform(
      (service) =>
        service.addRelation(
          taskId as Uuid,
          relatedTaskId as Uuid,
          relationType,
        ),
      'Task relation added.',
    );
    if (added) setRelatedTaskId('');
  }

  if (loading && !detail) {
    return <ActivityIndicator accessibilityLabel="Loading Task" size="large" />;
  }
  if (!detail) {
    return (
      <EmptyState
        body={error ?? 'Task not found.'}
        title="Unable to open Task"
      />
    );
  }

  const { task } = detail;
  const activeBlockers = detail.blockers.filter(
    (blocker) => !blocker.resolvedAt,
  );
  const readiness = evaluateTaskReadiness({
    activeBlockers,
    dependencies: detail.blockingTasks ?? [],
    requiredParts: detail.partRequirements
      .filter((requirement) => requirement.type === 'required')
      .map((requirement) => ({
        name: requirement.partName,
        state: requirement.partState,
      })),
  });

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text style={styles.eyebrow}>
        {label(task.status)} | {label(task.priority)}
      </Text>
      <Text style={styles.title}>{task.title}</Text>
      <Button
        tone="secondary"
        onPress={() =>
          router.push({
            pathname: '/references',
            params: { vehicleId: task.vehicleId, taskId: task.id },
          })
        }
      >
        <ButtonText>Task research and References</ButtonText>
      </Button>
      {detail.knowledgeSources?.length ? (
        <Disclosure
          title="Knowledge sources saved with this work"
          expanded={showSources}
          onToggle={() => setShowSources(!showSources)}
        >
          <Text style={styles.body}>
            Cited when added to a Work Plan. A source is not a diagnosis or a
            maintenance interval.
          </Text>
          {detail.knowledgeSources.map((source) => (
            <Button
              key={source.claimId}
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/knowledge/[claimId]',
                  params: {
                    claimId: source.claimId,
                    vehicleId: task.vehicleId,
                  },
                })
              }
            >
              <ButtonText>
                {source.title} · Version {source.version}
              </ButtonText>
            </Button>
          ))}
        </Disclosure>
      ) : null}
      {task.description ? (
        <Text style={styles.body}>{task.description}</Text>
      ) : null}
      <Text style={styles.meta}>
        {label(task.type)}
        {task.componentArea ? ` | ${task.componentArea}` : ''}
        {task.estimatedDurationBucket
          ? ` | ${label(task.estimatedDurationBucket)}`
          : ''}
        {task.targetDate ? ` | Target ${task.targetDate}` : ''}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      <Section title="Readiness">
        <Text style={styles.itemTitle}>{label(readiness.status)}</Text>
        {readiness.reasons.length === 0 ? (
          <Text style={styles.body}>No known readiness blockers remain.</Text>
        ) : (
          readiness.reasons.map((reason) => (
            <Text key={reason} style={styles.body}>
              - {reason}
            </Text>
          ))
        )}
        {detail.partRequirements
          .filter((requirement) => requirement.type === 'required')
          .map((requirement) => (
            <Text key={requirement.partId} style={styles.meta}>
              {requirement.partName}: {label(requirement.partState)}
            </Text>
          ))}
      </Section>

      <Section title="Status">
        <Text style={styles.body}>
          Known readiness blockers must clear before choosing a non-blocked
          status.
        </Text>
        <View style={styles.options}>
          {statuses.map((status) => (
            <Choice
              disabled={
                working ||
                (readiness.status === 'blocked' &&
                  status !== 'blocked' &&
                  status !== 'canceled')
              }
              key={status}
              label={label(status)}
              onPress={() =>
                void perform(
                  (service) => service.setStatus(task.id, status),
                  `Status changed to ${label(status)}.`,
                )
              }
              selected={task.status === status}
            />
          ))}
        </View>
      </Section>

      <Section title="Priority">
        <View style={styles.options}>
          {priorities.map((priority) => (
            <Choice
              disabled={working}
              key={priority}
              label={label(priority)}
              onPress={() =>
                void perform(
                  (service) => service.setPriority(task.id, priority),
                  `Priority changed to ${label(priority)}.`,
                )
              }
              selected={task.priority === priority}
            />
          ))}
        </View>
      </Section>

      <Section title="Tools and supplies">
        {task.toolsSupplies.length === 0 ? (
          <Text style={styles.meta}>None listed.</Text>
        ) : (
          task.toolsSupplies.map((item) => (
            <Text key={item} style={styles.body}>
              - {item}
            </Text>
          ))
        )}
      </Section>

      <Section title="Blockers">
        {detail.blockers.length === 0 ? (
          <Text style={styles.meta}>No blockers recorded.</Text>
        ) : (
          detail.blockers.map((blocker) => (
            <View key={blocker.id} style={styles.listItem}>
              <Text style={styles.itemTitle}>{label(blocker.type)}</Text>
              {blocker.details ? (
                <Text style={styles.body}>{blocker.details}</Text>
              ) : null}
              {blocker.relatedTaskId ? (
                <Text style={styles.meta}>
                  Task: {taskName(blocker.relatedTaskId, peerTasks)}
                </Text>
              ) : null}
              <Text style={styles.meta}>
                {blocker.resolvedAt ? 'Resolved' : 'Active'}
              </Text>
              {!blocker.resolvedAt ? (
                <Button
                  disabled={working}
                  onPress={() =>
                    void perform(
                      (service) => service.resolveBlocker(task.id, blocker.id),
                      'Blocker resolved.',
                    )
                  }
                  style={styles.secondaryButton}
                >
                  <ButtonText style={styles.secondaryText}>
                    Resolve blocker
                  </ButtonText>
                </Button>
              ) : null}
            </View>
          ))
        )}
        <Text style={styles.itemTitle}>Add blocker</Text>
        <View style={styles.options}>
          {blockerTypes.map((type) => (
            <Choice
              disabled={working}
              key={type}
              label={label(type)}
              onPress={() => {
                setBlockerType(type);
                if (type !== 'task') setBlockerTaskId('');
              }}
              selected={blockerType === type}
            />
          ))}
        </View>
        {blockerType === 'task' ? (
          <TaskChoices
            disabled={working}
            onSelect={setBlockerTaskId}
            selectedId={blockerTaskId}
            tasks={peerTasks}
          />
        ) : null}
        <TextInput
          accessibilityLabel="Blocker details"
          onChangeText={setBlockerDetails}
          placeholder="Optional details"
          style={styles.input}
          value={blockerDetails}
        />
        <Button
          disabled={working}
          onPress={() => void addBlocker()}
          style={styles.primaryButton}
        >
          <ButtonText style={styles.primaryText}>Add blocker</ButtonText>
        </Button>
      </Section>

      <Section title="Related Tasks">
        {detail.relations.length === 0 ? (
          <Text style={styles.meta}>No Task relations recorded.</Text>
        ) : (
          detail.relations.map((relation) => (
            <View
              key={`${relation.relatedTaskId}-${relation.type}`}
              style={styles.listItem}
            >
              <Text style={styles.itemTitle}>
                {taskName(relation.relatedTaskId, peerTasks)}
              </Text>
              <Text style={styles.meta}>{label(relation.type)}</Text>
            </View>
          ))
        )}
        {peerTasks.length > 0 ? (
          <>
            <Text style={styles.itemTitle}>Add relation</Text>
            <TaskChoices
              disabled={working}
              onSelect={setRelatedTaskId}
              selectedId={relatedTaskId}
              tasks={peerTasks}
            />
            <View style={styles.options}>
              {relationTypes.map((type) => (
                <Choice
                  disabled={working}
                  key={type}
                  label={label(type)}
                  onPress={() => setRelationType(type)}
                  selected={relationType === type}
                />
              ))}
            </View>
            <Button
              disabled={working}
              onPress={() => void addRelation()}
              style={styles.primaryButton}
            >
              <ButtonText style={styles.primaryText}>Add relation</ButtonText>
            </Button>
          </>
        ) : (
          <Text style={styles.meta}>
            Create another Task for this Vehicle to add a relation.
          </Text>
        )}
      </Section>

      <Section title="Event blocker">
        {task.eventId ? (
          <>
            <Text style={styles.body}>
              {task.eventBlockerConfirmed
                ? 'Confirmed as an Event blocker.'
                : 'Not confirmed as an Event blocker.'}
            </Text>
            <Button
              disabled={working}
              onPress={() =>
                void perform(
                  (service) =>
                    service.setEventBlocker(
                      task.id,
                      !task.eventBlockerConfirmed,
                    ),
                  task.eventBlockerConfirmed
                    ? 'Event blocker confirmation removed.'
                    : 'Event blocker explicitly confirmed.',
                )
              }
              style={styles.secondaryButton}
            >
              <ButtonText style={styles.secondaryText}>
                {task.eventBlockerConfirmed
                  ? 'Remove confirmation'
                  : 'Confirm Event blocker'}
              </ButtonText>
            </Button>
          </>
        ) : (
          <Text style={styles.meta}>
            Review Event-specific blocker selections from Events.
          </Text>
        )}
      </Section>

      <Section title="Parts">
        {detail.partRequirements.length === 0 ? (
          <Text style={styles.meta}>No Parts linked.</Text>
        ) : (
          detail.partRequirements.map((requirement) => (
            <View key={requirement.partId} style={styles.listItem}>
              <Text style={styles.itemTitle}>{requirement.partName}</Text>
              <Text style={styles.meta}>
                {label(requirement.type)} | {label(requirement.partState)}
              </Text>
            </View>
          ))
        )}
        <Text style={styles.meta}>
          Manage Task associations from Part detail.
        </Text>
      </Section>

      <Button
        accessibilityLabel="Plan this Task"
        onPress={() =>
          router.push({
            pathname: '/work-plans/new',
            params: { taskId: task.id, vehicleId: task.vehicleId },
          })
        }
        style={styles.primaryButton}
      >
        <ButtonText style={styles.primaryText}>Plan this Task</ButtonText>
      </Button>
    </FormScrollView>
  );
}

function TaskChoices({
  disabled,
  onSelect,
  selectedId,
  tasks,
}: {
  disabled: boolean;
  onSelect(id: string): void;
  selectedId: string;
  tasks: readonly Task[];
}) {
  if (tasks.length === 0) {
    return <Text style={styles.meta}>No other Tasks are available.</Text>;
  }
  return (
    <View style={styles.options}>
      {tasks.map((task) => (
        <Choice
          disabled={disabled}
          key={task.id}
          label={task.title}
          onPress={() => onSelect(task.id)}
          selected={selectedId === task.id}
        />
      ))}
    </View>
  );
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
      disabled={disabled}
      onPress={onPress}
      style={selected ? styles.selected : styles.choice}
    >
      <ButtonText style={styles.choiceText}>{text}</ButtonText>
    </Button>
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

function taskName(id: Uuid, tasks: readonly Task[]) {
  return tasks.find((task) => task.id === id)?.title ?? 'Related Task';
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
    gap: 14,
    maxWidth: 720,
    padding: 20,
    paddingBottom: 48,
    width: '100%',
  },
  error: { color: '#b91c1c', fontSize: 15 },
  eyebrow: {
    color: tokens.colors.accent,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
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
  itemTitle: { color: tokens.colors.text, fontSize: 15, fontWeight: '700' },
  listItem: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 4,
    paddingTop: 10,
  },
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
  secondaryButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 48,
    padding: 13,
  },
  secondaryText: { color: tokens.colors.text, fontWeight: '700' },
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
    backgroundColor: '#dbeafe',
    borderColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    borderWidth: 2,
    minHeight: 44,
    padding: 10,
  },
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
