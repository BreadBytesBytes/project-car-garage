import type {
  InboxItem,
  Uuid,
  WorkPlanDetail,
  WorkSessionOutcome,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  EmptyState,
  tokens,
} from '@project-car-garage/ui';
import { randomUUID } from 'expo-crypto';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../../lib/supabase';
import { SupabaseInboxService } from '../../../services/inbox';
import { pendingInboxCaptureStore } from '../../../services/inboxQueue';
import { SupabaseWorkPlanService } from '../../../services/workPlans';

type SessionCapture = Readonly<{
  id: string;
  rawText: string | null;
  savedUrl: string | null;
  attachmentCount: number;
  pending: boolean;
}>;

export default function WorkModeScreen() {
  const { workPlanId } = useLocalSearchParams<{ workPlanId: string }>();
  const [captures, setCaptures] = useState<readonly SessionCapture[]>([]);
  const [captureWarning, setCaptureWarning] = useState<string | null>(null);
  const [currentTaskId, setCurrentTaskId] = useState<Uuid | null>(null);
  const [detail, setDetail] = useState<WorkPlanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [completionId] = useState(() => randomUUID() as Uuid);
  const [completedTaskIds, setCompletedTaskIds] = useState<readonly Uuid[]>([]);
  const [installedPartIds, setInstalledPartIds] = useState<readonly Uuid[]>([]);
  const [completionMileage, setCompletionMileage] = useState('');
  const [completionNotes, setCompletionNotes] = useState('');
  const [actualDuration, setActualDuration] = useState('');

  const load = useCallback(async () => {
    if (!supabase || !workPlanId) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    setError(null);
    setCaptureWarning(null);
    setLoading(true);
    try {
      const service = new SupabaseWorkPlanService(supabase);
      const result = await service.getPlanDetail(workPlanId as Uuid);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      const started =
        result.data.plan.status === 'in_progress'
          ? { ok: true as const, data: result.data.plan }
          : await service.startSession(workPlanId as Uuid);
      if (!started.ok) {
        setError(started.error.message);
        return;
      }
      const nextDetail = { ...result.data, plan: started.data };
      setDetail(nextDetail);
      const openTaskIds = nextDetail.tasks
        .filter(
          ({ task }) =>
            task.status !== 'completed' && task.status !== 'canceled',
        )
        .map(({ task }) => task.id);
      setCompletedTaskIds(openTaskIds);
      setInstalledPartIds(
        nextDetail.installableParts
          .filter((part) =>
            part.taskIds.some((taskId) => openTaskIds.includes(taskId)),
          )
          .map((part) => part.vehiclePartId),
      );
      setCurrentTaskId((current) => {
        if (nextDetail.tasks.some(({ task }) => task.id === current)) {
          return current;
        }
        return (
          nextDetail.tasks.find(
            ({ task }) =>
              task.status !== 'completed' && task.status !== 'canceled',
          )?.task.id ??
          nextDetail.tasks[0]?.task.id ??
          null
        );
      });

      const [inboxResult, pending] = await Promise.all([
        new SupabaseInboxService(supabase).list(true),
        pendingInboxCaptureStore.list(),
      ]);
      if (!inboxResult.ok) {
        setCaptureWarning("Unable to load this session's saved captures.");
      }
      setCaptures([
        ...(inboxResult.ok
          ? inboxResult.data
              .filter((item) => item.workPlanId === workPlanId)
              .map(fromInboxItem)
          : []),
        ...pending
          .filter((item) => item.input.workPlanId === workPlanId)
          .map((item) => ({
            id: `pending-${item.id}`,
            rawText: item.input.rawText ?? null,
            savedUrl: item.input.savedUrl ?? null,
            attachmentCount: item.input.attachmentIds?.length ?? 0,
            pending: true,
          })),
      ]);
    } catch {
      setError('Unable to start Work Mode. Try again.');
    } finally {
      setLoading(false);
    }
  }, [workPlanId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function toggleChecklist(itemId: Uuid, completed: boolean) {
    if (!supabase || !detail) return;
    setError(null);
    setWorking(true);
    try {
      const result = await new SupabaseWorkPlanService(
        supabase,
      ).toggleChecklistItem(detail.plan.id, itemId, completed);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setDetail({
        ...detail,
        checklist: detail.checklist.map((item) =>
          item.id === itemId ? result.data : item,
        ),
      });
    } catch {
      setError('Unable to update the checklist. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function finish(outcome: WorkSessionOutcome) {
    if (!supabase || !detail) return;
    setError(null);
    setWorking(true);
    try {
      const result = await new SupabaseWorkPlanService(supabase).finishSession(
        detail.plan.id,
        outcome,
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/work-plans/[workPlanId]',
        params: { workPlanId: detail.plan.id },
      });
    } catch {
      setError('Unable to end this garage session. Try again.');
    } finally {
      setWorking(false);
    }
  }

  function toggleCompletedTask(taskId: Uuid) {
    setCompletedTaskIds((selected) => {
      const next = selected.includes(taskId)
        ? selected.filter((id) => id !== taskId)
        : [...selected, taskId];
      setInstalledPartIds((parts) =>
        parts.filter((partId) =>
          detail?.installableParts
            .find((part) => part.vehiclePartId === partId)
            ?.taskIds.some((id) => next.includes(id)),
        ),
      );
      return next;
    });
  }

  function toggleInstalledPart(partId: Uuid) {
    setInstalledPartIds((selected) =>
      selected.includes(partId)
        ? selected.filter((id) => id !== partId)
        : [...selected, partId],
    );
  }

  async function complete() {
    if (!supabase || !detail) return;
    const mileage = optionalInteger(completionMileage);
    const duration = optionalInteger(actualDuration);
    if (mileage === false || duration === false) {
      setError('Mileage and duration must be whole numbers when provided.');
      return;
    }
    setError(null);
    setWorking(true);
    try {
      const result = await new SupabaseWorkPlanService(supabase).completePlan(
        detail.plan.id,
        {
          completionId,
          completedTaskIds,
          installedVehiclePartIds: installedPartIds,
          ...(mileage === undefined ? {} : { mileage }),
          ...(duration === undefined
            ? {}
            : { actualDurationMinutes: duration }),
          notes: completionNotes,
        },
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/work-plans/[workPlanId]',
        params: { workPlanId: detail.plan.id },
      });
    } catch {
      setError('Unable to complete this Work Plan. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function openReference(url: string) {
    setError(null);
    try {
      await Linking.openURL(url);
    } catch {
      setError('Unable to open this saved reference.');
    }
  }

  if (loading && !detail) {
    return (
      <ActivityIndicator accessibilityLabel="Starting Work Mode" size="large" />
    );
  }
  if (!detail) {
    return (
      <EmptyState
        body={error ?? 'Work Plan not found.'}
        title="Unable to start Work Mode"
      />
    );
  }

  const taskIndex = Math.max(
    0,
    detail.tasks.findIndex(({ task }) => task.id === currentTaskId),
  );
  const currentTask = detail.tasks[taskIndex]?.task;

  function openQuickAdd(foundSomething = false) {
    router.push({
      pathname: '/quick-add',
      params: {
        vehicleId: detail!.plan.vehicleId,
        workPlanId: detail!.plan.id,
        ...(detail!.plan.eventId ? { eventId: detail!.plan.eventId } : {}),
        ...(foundSomething ? { source: 'found_something' } : {}),
      },
    });
  }

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text style={styles.eyebrow}>Garage session in progress</Text>
      <Text style={styles.title}>{detail.plan.title}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Section title="Current Task">
        {currentTask ? (
          <>
            <Text style={styles.taskCount}>
              Task {taskIndex + 1} of {detail.tasks.length}
            </Text>
            <Text style={styles.currentTask}>{currentTask.title}</Text>
            <Text style={styles.body}>Status: {label(currentTask.status)}</Text>
            {currentTask.description ? (
              <Text style={styles.body}>{currentTask.description}</Text>
            ) : null}
            <View style={styles.row}>
              <LargeSecondaryButton
                disabled={working || taskIndex === 0}
                label="Previous Task"
                onPress={() =>
                  setCurrentTaskId(detail.tasks[taskIndex - 1].task.id)
                }
              />
              <LargeSecondaryButton
                disabled={working || taskIndex === detail.tasks.length - 1}
                label="Next Task"
                onPress={() =>
                  setCurrentTaskId(detail.tasks[taskIndex + 1].task.id)
                }
              />
            </View>
          </>
        ) : (
          <Text style={styles.body}>
            No Task is available in this Work Plan.
          </Text>
        )}
      </Section>

      <Section title="Checklist">
        {detail.checklist.length === 0 ? (
          <Text style={styles.body}>No checklist steps were added.</Text>
        ) : (
          detail.checklist.map((item) => (
            <Button
              accessibilityLabel={`${item.completedAt ? 'Reopen' : 'Complete'} ${item.body}`}
              accessibilityState={{
                checked: Boolean(item.completedAt),
                disabled: working,
              }}
              disabled={working}
              key={item.id}
              onPress={() => void toggleChecklist(item.id, !item.completedAt)}
              style={styles.checklistButton}
            >
              <ButtonText style={styles.checklistText}>
                {item.completedAt ? '[Done] ' : '[ ] '}
                {item.body}
              </ButtonText>
            </Button>
          ))
        )}
      </Section>

      <Section title="Notes, photos & references">
        <Text style={styles.body}>
          Captures stay linked to this Work Plan and can be organized from the
          Inbox.
        </Text>
        <Button onPress={() => openQuickAdd()} style={styles.primaryButton}>
          <ButtonText style={styles.primaryText}>
            Add note, photo or voice
          </ButtonText>
        </Button>
        <Button onPress={() => openQuickAdd(true)} style={styles.foundButton}>
          <ButtonText style={styles.primaryText}>Found Something</ButtonText>
        </Button>
        {captureWarning ? (
          <Text style={styles.error}>{captureWarning}</Text>
        ) : null}
        {captures.length === 0 ? (
          <Text style={styles.body}>No session captures yet.</Text>
        ) : (
          captures.map((capture) => (
            <View key={capture.id} style={styles.captureCard}>
              {capture.pending ? (
                <Text style={styles.pending}>Saved locally · Pending sync</Text>
              ) : null}
              {capture.rawText ? (
                <Text style={styles.captureText}>{capture.rawText}</Text>
              ) : null}
              {capture.attachmentCount > 0 ? (
                <Text style={styles.body}>
                  {capture.attachmentCount} photo or voice attachment
                  {capture.attachmentCount === 1 ? '' : 's'}
                </Text>
              ) : null}
              {capture.savedUrl ? (
                <Button
                  accessibilityLabel="Open session reference"
                  onPress={() => void openReference(capture.savedUrl!)}
                  style={styles.referenceButton}
                >
                  <ButtonText numberOfLines={2} style={styles.referenceText}>
                    {capture.savedUrl}
                  </ButtonText>
                </Button>
              ) : null}
            </View>
          ))
        )}
      </Section>

      <Section title="End this garage session">
        <Text style={styles.body}>
          Both choices keep the Work Plan and unfinished Tasks open. Final
          completion comes later.
        </Text>
        <LargeSecondaryButton
          disabled={working}
          label="End — Partially complete"
          onPress={() => void finish('partial')}
        />
        <LargeSecondaryButton
          disabled={working}
          label="End — Blocked"
          onPress={() => void finish('blocked')}
        />
      </Section>

      <Section title="Complete this Work Plan">
        <Text style={styles.body}>
          Choose the work actually completed. Unselected Tasks stay open, and
          related Issues are not resolved automatically.
        </Text>
        {detail.tasks
          .filter(
            ({ task }) =>
              task.status !== 'completed' && task.status !== 'canceled',
          )
          .map(({ task }) => (
            <LargeSecondaryButton
              disabled={working}
              key={task.id}
              label={`${completedTaskIds.includes(task.id) ? '[Done]' : '[ ]'} ${task.title}`}
              onPress={() => toggleCompletedTask(task.id)}
            />
          ))}
        {detail.installableParts.some((part) =>
          part.taskIds.some((taskId) => completedTaskIds.includes(taskId)),
        ) ? (
          <Text style={styles.taskCount}>Owned Parts installed now</Text>
        ) : null}
        {detail.installableParts
          .filter((part) =>
            part.taskIds.some((taskId) => completedTaskIds.includes(taskId)),
          )
          .map((part) => (
            <LargeSecondaryButton
              disabled={working}
              key={part.vehiclePartId}
              label={`${installedPartIds.includes(part.vehiclePartId) ? '[Installed]' : '[ ]'} ${part.partName}`}
              onPress={() => toggleInstalledPart(part.vehiclePartId)}
            />
          ))}
        <TextInput
          accessibilityLabel="Completion mileage"
          keyboardType="number-pad"
          onChangeText={setCompletionMileage}
          placeholder="Mileage (optional)"
          style={styles.input}
          value={completionMileage}
        />
        <TextInput
          accessibilityLabel="Actual duration in minutes"
          keyboardType="number-pad"
          onChangeText={setActualDuration}
          placeholder="Actual minutes (optional)"
          style={styles.input}
          value={actualDuration}
        />
        <TextInput
          accessibilityLabel="Completion notes"
          multiline
          onChangeText={setCompletionNotes}
          placeholder="Completion notes (optional)"
          style={[styles.input, styles.notesInput]}
          value={completionNotes}
        />
        <Button
          accessibilityState={{
            disabled: working || completedTaskIds.length === 0,
          }}
          disabled={working || completedTaskIds.length === 0}
          onPress={() => void complete()}
          style={[styles.completeButton, working && styles.disabled]}
        >
          <ButtonText style={styles.primaryText}>
            Complete selected work
          </ButtonText>
        </Button>
      </Section>
    </FormScrollView>
  );
}

function fromInboxItem(item: InboxItem): SessionCapture {
  return {
    id: item.id,
    rawText: item.rawText,
    savedUrl: item.savedUrl,
    attachmentCount: item.attachmentIds.length,
    pending: false,
  };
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

function LargeSecondaryButton({
  disabled,
  label: text,
  onPress,
}: {
  disabled: boolean;
  label: string;
  onPress(): void;
}) {
  return (
    <Button
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.secondaryButton, disabled && styles.disabled]}
    >
      <ButtonText style={styles.secondaryText}>{text}</ButtonText>
    </Button>
  );
}

function label(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function optionalInteger(value: string): number | undefined | false {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : false;
}

const styles = StyleSheet.create({
  body: { color: tokens.colors.muted, fontSize: 16, lineHeight: 23 },
  captureCard: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 8,
    padding: 12,
  },
  captureText: { color: tokens.colors.text, fontSize: 16, lineHeight: 23 },
  checklistButton: {
    alignItems: 'flex-start',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 56,
    padding: 15,
  },
  checklistText: { color: tokens.colors.text, fontSize: 17, textAlign: 'left' },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 16,
    maxWidth: 720,
    padding: 20,
    paddingBottom: 48,
    width: '100%',
  },
  currentTask: { color: tokens.colors.text, fontSize: 24, fontWeight: '700' },
  completeButton: {
    alignItems: 'center',
    backgroundColor: '#166534',
    borderRadius: tokens.radius,
    minHeight: 60,
    padding: 17,
  },
  disabled: { opacity: 0.5 },
  error: { color: '#b91c1c', fontSize: 15 },
  eyebrow: {
    color: tokens.colors.accent,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  foundButton: {
    alignItems: 'center',
    backgroundColor: '#9a3412',
    borderRadius: tokens.radius,
    minHeight: 64,
    padding: 18,
  },
  input: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    color: tokens.colors.text,
    fontSize: 16,
    minHeight: 52,
    paddingHorizontal: 14,
  },
  notesInput: { minHeight: 90, paddingTop: 14, textAlignVertical: 'top' },
  pending: { color: '#92400e', fontSize: 13, fontWeight: '700' },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 60,
    padding: 17,
  },
  primaryText: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  referenceButton: {
    alignItems: 'flex-start',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 48,
    padding: 12,
  },
  referenceText: { color: tokens.colors.accent, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  secondaryButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    flexGrow: 1,
    minHeight: 56,
    padding: 15,
  },
  secondaryText: { color: tokens.colors.text, fontSize: 16, fontWeight: '700' },
  section: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 12,
    padding: 16,
  },
  sectionTitle: { color: tokens.colors.text, fontSize: 20, fontWeight: '700' },
  taskCount: { color: tokens.colors.muted, fontSize: 14, fontWeight: '700' },
  title: { color: tokens.colors.text, fontSize: 28, fontWeight: '700' },
});
