import type {
  ServiceResult,
  Task,
  Uuid,
  WorkPlanDetail,
} from '@project-car-garage/domain';
import type { RelatedWorkRecommendation } from '@project-car-garage/recommendation-engine';
import {
  FormScrollView,
  Button,
  ButtonText,
  EmptyState,
  EvidenceSummary,
  Disclosure,
  tokens,
} from '@project-car-garage/ui';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { useFeatureFlags } from '../../features/FeatureFlagProvider';
import { SupabaseRecommendationService } from '../../services/recommendations';
import RelatedAssistance from '../../components/RelatedAssistance';
import { SupabaseTaskService } from '../../services/tasks';
import { SupabaseWorkPlanService } from '../../services/workPlans';
import CalendarActions from '../../components/CalendarActions';

export default function WorkPlanDetailScreen() {
  const { workPlanId } = useLocalSearchParams<{ workPlanId: string }>();
  const { flags } = useFeatureFlags();
  const [checklistBody, setChecklistBody] = useState('');
  const [detail, setDetail] = useState<WorkPlanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [recommendationError, setRecommendationError] = useState<string | null>(
    null,
  );
  const [recommendations, setRecommendations] = useState<
    readonly RelatedWorkRecommendation[]
  >([]);
  const [vehicleTasks, setVehicleTasks] = useState<readonly Task[]>([]);
  const [working, setWorking] = useState(false);
  const [showTaskPicker, setShowTaskPicker] = useState(false);
  const [showChecklistEditor, setShowChecklistEditor] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !workPlanId) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    setError(null);
    setRecommendationError(null);
    setLoading(true);
    try {
      const planResult = await new SupabaseWorkPlanService(
        supabase,
      ).getPlanDetail(workPlanId as Uuid);
      if (!planResult.ok) {
        setError(planResult.error.message);
        return;
      }
      const [taskResult, recommendationResult] = await Promise.all([
        new SupabaseTaskService(supabase).listTasks(
          planResult.data.plan.vehicleId,
          true,
        ),
        new SupabaseRecommendationService(supabase).suggestRelatedWork(
          workPlanId as Uuid,
        ),
      ]);
      if (!taskResult.ok) {
        setError(taskResult.error.message);
        return;
      }
      setDetail(planResult.data);
      setVehicleTasks(taskResult.data);
      if (recommendationResult.ok) {
        setRecommendations(recommendationResult.data);
      } else {
        setRecommendations([]);
        setRecommendationError(recommendationResult.error.message);
      }
    } catch {
      setError('Unable to load the Work Plan. Try again.');
    } finally {
      setLoading(false);
    }
  }, [workPlanId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function perform(
    action: (
      service: SupabaseWorkPlanService,
    ) => Promise<ServiceResult<unknown>>,
    message: string,
  ) {
    if (!supabase) return false;
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result = await action(new SupabaseWorkPlanService(supabase));
      if (!result.ok) {
        setError(result.error.message);
        return false;
      }
      setNotice(message);
      await load();
      return true;
    } catch {
      setError('Unable to update the Work Plan. Try again.');
      return false;
    } finally {
      setWorking(false);
    }
  }

  async function moveTask(index: number, direction: -1 | 1) {
    if (!detail || !workPlanId) return;
    const target = index + direction;
    if (target < 0 || target >= detail.tasks.length) return;
    const ids = detail.tasks.map(({ task }) => task.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await perform(
      (service) => service.setTaskOrder(workPlanId as Uuid, ids),
      'Task order updated.',
    );
  }

  async function addChecklist() {
    if (!workPlanId) return;
    const added = await perform(
      (service) => service.addChecklistItem(workPlanId as Uuid, checklistBody),
      'Checklist step added.',
    );
    if (added) setChecklistBody('');
  }

  async function performRecommendation(
    action: (
      service: SupabaseRecommendationService,
    ) => Promise<ServiceResult<unknown>>,
    message: string,
  ) {
    if (!supabase) return;
    setRecommendationError(null);
    setNotice(null);
    setWorking(true);
    try {
      const result = await action(new SupabaseRecommendationService(supabase));
      if (!result.ok) {
        setRecommendationError(result.error.message);
        return;
      }
      setNotice(message);
      await load();
    } catch {
      setRecommendationError('Unable to update the recommendation. Try again.');
    } finally {
      setWorking(false);
    }
  }

  if (loading && !detail) {
    return (
      <ActivityIndicator accessibilityLabel="Loading Work Plan" size="large" />
    );
  }
  if (!detail) {
    return (
      <EmptyState
        body={error ?? 'Work Plan not found.'}
        title="Unable to open Work Plan"
      />
    );
  }

  const { plan } = detail;
  const includedIds = new Set(detail.tasks.map(({ task }) => task.id));
  const availableTasks = vehicleTasks.filter(
    (task) =>
      !includedIds.has(task.id) &&
      task.status !== 'completed' &&
      task.status !== 'canceled',
  );

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text style={styles.eyebrow}>{label(plan.status)}</Text>
      <Text style={styles.title}>{plan.title}</Text>
      {plan.plannedDate ? (
        <CalendarActions
          disabled={working}
          source={{
            kind: 'work_plan',
            id: plan.id,
            title: plan.title,
            on: plan.plannedDate,
          }}
        />
      ) : null}
      {plan.eventId ? (
        <Button
          tone="secondary"
          onPress={() =>
            router.push({
              pathname: '/events/[eventId]',
              params: { eventId: plan.eventId! },
            })
          }
        >
          <ButtonText>Review Event preparation</ButtonText>
        </Button>
      ) : null}
      <Text style={styles.meta}>
        {plan.plannedDate ? `Planned ${plan.plannedDate}` : 'No date selected'}
        {plan.availableTimeBucket
          ? ` | ${label(plan.availableTimeBucket)}`
          : ''}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      {plan.status !== 'completed' ? (
        <Button
          accessibilityLabel={
            plan.status === 'in_progress'
              ? 'Resume Work Mode'
              : 'Start Work Mode'
          }
          onPress={() =>
            router.push({
              pathname: '/work-plans/[workPlanId]/work-mode',
              params: { workPlanId: plan.id },
            })
          }
          style={styles.workModeButton}
        >
          <ButtonText style={styles.primaryText}>
            {plan.status === 'in_progress'
              ? 'Resume Work Mode'
              : 'Start Work Mode'}
          </ButtonText>
        </Button>
      ) : null}
      {plan.lastSessionOutcome ? (
        <Text style={styles.meta}>
          Last garage session ended {label(plan.lastSessionOutcome)}. The Work
          Plan and unfinished Tasks remain open.
        </Text>
      ) : null}

      <Section title="Readiness">
        <Text style={styles.itemTitle}>{label(detail.readiness.status)}</Text>
        {detail.readiness.reasons.length === 0 ? (
          <Text style={styles.body}>
            All included Tasks have no known blockers.
          </Text>
        ) : (
          detail.readiness.reasons.map((reason) => (
            <Text key={reason} style={styles.body}>
              - {reason}
            </Text>
          ))
        )}
      </Section>

      <Section title="Plan status">
        {plan.status === 'in_progress' ? (
          <Text style={styles.body}>
            This garage session is active. Resume Work Mode to end it safely.
          </Text>
        ) : (
          <View style={styles.options}>
            {(['draft', 'planned'] as const).map((status) => (
              <Choice
                disabled={working}
                key={status}
                label={label(status)}
                onPress={() =>
                  void perform(
                    (service) => service.setStatus(plan.id, status),
                    `Work Plan changed to ${label(status)}.`,
                  )
                }
                selected={plan.status === status}
              />
            ))}
          </View>
        )}
      </Section>

      <Section title="Task sequence">
        {detail.tasks.map(({ task }, index) => (
          <View key={task.id} style={styles.listItem}>
            <Text style={styles.itemTitle}>
              {index + 1}. {task.title}
            </Text>
            <Text style={styles.meta}>{label(task.status)}</Text>
            <View style={styles.options}>
              <SmallButton
                disabled={working || index === 0}
                label="Move up"
                onPress={() => void moveTask(index, -1)}
              />
              <SmallButton
                disabled={working || index === detail.tasks.length - 1}
                label="Move down"
                onPress={() => void moveTask(index, 1)}
              />
              <SmallButton
                disabled={working || detail.tasks.length === 1}
                label="Remove"
                onPress={() =>
                  void perform(
                    (service) => service.removeTask(plan.id, task.id),
                    'Task removed from this Work Plan.',
                  )
                }
              />
            </View>
          </View>
        ))}
        {availableTasks.length > 0 ? (
          <Disclosure
            title="Add another Task"
            expanded={showTaskPicker}
            onToggle={() => setShowTaskPicker(!showTaskPicker)}
          >
            <View style={styles.options}>
              {availableTasks.map((task) => (
                <SmallButton
                  disabled={working}
                  key={task.id}
                  label={task.title}
                  onPress={() =>
                    void perform(
                      (service) => service.addTask(plan.id, task.id),
                      'Task added to this Work Plan.',
                    )
                  }
                />
              ))}
            </View>
          </Disclosure>
        ) : null}
      </Section>

      {recommendations.length || recommendationError ? (
        <Section title="Related work suggestions">
          <Text style={styles.body}>
            Deterministic suggestions from garage relationships and applicable
            Knowledge. Nothing is added without your action.
          </Text>
          {recommendationError ? (
            <Text style={styles.error}>{recommendationError}</Text>
          ) : null}
          {!recommendationError && recommendations.length === 0 ? (
            <Text style={styles.meta}>
              No related work suggestions right now.
            </Text>
          ) : null}
          {recommendations.map((recommendation) => (
            <View key={recommendation.id} style={styles.listItem}>
              <Text style={styles.itemTitle}>{recommendation.task.title}</Text>
              {recommendation.reasons.map((reason) => (
                <Text key={reason} style={styles.body}>
                  - {reason}
                </Text>
              ))}
              {recommendation.knowledge?.map(({ claim, match }) => (
                <View key={claim.id} style={{ gap: 6 }}>
                  <EvidenceSummary
                    evidence={claim.evidence}
                    applicability={match.level}
                  />
                  <Button
                    tone="secondary"
                    onPress={() =>
                      router.push({
                        pathname: '/knowledge/[claimId]',
                        params: {
                          claimId: claim.id,
                          vehicleId: plan.vehicleId,
                        },
                      })
                    }
                  >
                    <ButtonText>Source: {claim.title}</ButtonText>
                  </Button>
                  {claim.kind === 'known_issue' ? (
                    <Text style={styles.meta}>
                      Background information, not a diagnosis of your Vehicle.
                    </Text>
                  ) : null}
                </View>
              ))}
              {flags.debugScoring ? (
                <Text style={styles.meta}>
                  Debug score: {recommendation.score}
                </Text>
              ) : null}
              {recommendation.feedbackAction === 'deferred' ? (
                <Text style={styles.meta}>Deferred</Text>
              ) : null}
              <View style={styles.options}>
                <SmallButton
                  disabled={working}
                  label="Add to plan"
                  onPress={() =>
                    void performRecommendation(
                      (service) =>
                        service.acceptRecommendation(
                          recommendation.id,
                          recommendation.knowledge,
                          plan.vehicleId,
                        ),
                      'Recommended Task added to the Work Plan.',
                    )
                  }
                />
                {recommendation.feedbackAction !== 'deferred' ? (
                  <SmallButton
                    disabled={working}
                    label="Later"
                    onPress={() =>
                      void performRecommendation(
                        (service) =>
                          service.recordFeedback(recommendation.id, 'deferred'),
                        'Recommendation deferred.',
                      )
                    }
                  />
                ) : null}
                <SmallButton
                  disabled={working}
                  label="Not relevant"
                  onPress={() =>
                    void performRecommendation(
                      (service) =>
                        service.recordFeedback(recommendation.id, 'rejected'),
                      'Recommendation hidden for this Work Plan.',
                    )
                  }
                />
              </View>
            </View>
          ))}
        </Section>
      ) : null}

      {!recommendationError && plan.status !== 'completed' ? (
        <RelatedAssistance
          key={plan.id + ':' + detail.tasks.map((t) => t.task.id).join(',')}
          workPlanId={plan.id}
          onChanged={() => void load()}
        />
      ) : null}
      <Section title="Session checklist">
        <Text style={styles.body}>
          Checklist steps are session details, not separate Tasks.
        </Text>
        {detail.checklist.map((item) => (
          <Button
            tone="secondary"
            disabled={working}
            key={item.id}
            onPress={() =>
              void perform(
                (service) =>
                  service.toggleChecklistItem(
                    plan.id,
                    item.id,
                    !item.completedAt,
                  ),
                item.completedAt
                  ? 'Checklist step reopened.'
                  : 'Checklist step completed.',
              )
            }
            style={styles.checklistItem}
          >
            <ButtonText style={styles.checklistText}>
              {item.completedAt ? '[Done] ' : '[ ] '}
              {item.body}
            </ButtonText>
          </Button>
        ))}
        <Disclosure
          title="Add a checklist step"
          expanded={showChecklistEditor}
          onToggle={() => setShowChecklistEditor(!showChecklistEditor)}
        >
          <TextInput
            accessibilityLabel="New Work Plan checklist step"
            onChangeText={setChecklistBody}
            placeholder="Lay out tools"
            style={styles.input}
            value={checklistBody}
          />
          <Button
            tone="secondary"
            disabled={working}
            onPress={() => void addChecklist()}
          >
            <ButtonText>Add checklist step</ButtonText>
          </Button>
        </Disclosure>
      </Section>
    </FormScrollView>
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
      tone="secondary"
      accessibilityState={{ selected }}
      disabled={disabled}
      onPress={onPress}
      style={selected ? styles.selected : styles.choice}
    >
      <ButtonText style={styles.buttonText}>{text}</ButtonText>
    </Button>
  );
}

function SmallButton({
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
      tone="secondary"
      disabled={disabled}
      onPress={onPress}
      style={styles.choice}
    >
      <ButtonText style={styles.buttonText}>{text}</ButtonText>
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
  buttonText: { color: tokens.colors.text, fontWeight: '600' },
  checklistItem: {
    alignItems: 'flex-start',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 11,
  },
  checklistText: { color: tokens.colors.text, textAlign: 'left' },
  choice: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 11,
  },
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
    gap: 7,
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
  workModeButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 56,
    padding: 16,
  },
});
