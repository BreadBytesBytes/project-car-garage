import type { EventPreparation, Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, Disclosure, tokens } from '@project-car-garage/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { SupabaseEventPreparationService } from '../services/eventPreparation';

export default function EventPreparationSection({
  eventId,
  revision,
  disabled = false,
}: {
  eventId: Uuid;
  revision: number;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [preparation, setPreparation] = useState<EventPreparation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState<string[]>([]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setError(null);
      setPreparation(null);
      if (!supabase) {
        setLoading(false);
        setError('Preparation is unavailable.');
        return;
      }
      void new SupabaseEventPreparationService(supabase)
        .getPreparation(eventId)
        .then((result) => {
          if (!active) return;
          if (!result.ok) setError(result.error.message);
          else if (result.data.detail.event.revision !== revision)
            setError(
              'Event changed. Reload the Event to review current preparation.',
            );
          else setPreparation(result.data);
        })
        .catch(() => {
          if (active)
            setError(
              'Unable to load preparation. Check your connection and retry.',
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // Retry intentionally restarts the focus request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId, revision, retry]),
  );
  function toggle(section: string) {
    setExpanded((current) =>
      current.includes(section)
        ? current.filter((value) => value !== section)
        : [...current, section],
    );
  }
  if (loading)
    return (
      <ActivityIndicator accessibilityLabel="Loading preparation overview" />
    );
  if (!preparation)
    return (
      <View style={styles.content}>
        <Text accessibilityRole="alert">{error}</Text>
        <Button
          tone="secondary"
          disabled={disabled}
          onPress={() => setRetry(retry + 1)}
        >
          <ButtonText>Retry preparation</ButtonText>
        </Button>
      </View>
    );
  const event = preparation.detail.event;
  const otherTasks = preparation.tasks.filter(
    (task) =>
      !preparation.blockers.some((blocker) => blocker.taskId === task.id),
  );
  return (
    <View style={styles.content}>
      <Text style={styles.title}>Preparation overview</Text>
      <Text>
        {preparation.blockers.length
          ? `${preparation.blockers.length} confirmed Task blockers still need attention.`
          : 'No unresolved confirmed Task blockers.'}
      </Text>
      {preparation.remainingChecklistCount ? (
        <Text style={styles.body}>
          {preparation.remainingChecklistCount} preparation checklist items
          remaining.
        </Text>
      ) : null}
      {event.status === 'planned' ? (
        <Button
          tone="secondary"
          disabled={disabled}
          onPress={() =>
            router.push({
              pathname: '/work-plans/new',
              params: { eventId: event.id, vehicleId: event.vehicleId },
            })
          }
        >
          <ButtonText>Plan Remaining Prep</ButtonText>
        </Button>
      ) : null}
      {preparation.maintenance.length ? (
        <Disclosure
          title={`Maintenance due now (${preparation.maintenance.length})`}
          expanded={expanded.includes('maintenance')}
          onToggle={() => toggle('maintenance')}
        >
          {preparation.maintenance.map((item) => (
            <View key={item.instance.id} style={styles.row}>
              <Text>
                {item.rule.title} · {item.assessment.status}
              </Text>
              <Text style={styles.body}>
                {item.assessment.reasons.join(' ')}
              </Text>
              <Text style={styles.body}>
                Source: {item.instance.ruleSnapshot.source.label} ·{' '}
                {item.instance.ruleSnapshot.source.version}
              </Text>
            </View>
          ))}
          <Button
            tone="secondary"
            disabled={disabled}
            onPress={() =>
              router.push({
                pathname: '/vehicles/[vehicleId]/maintenance',
                params: { vehicleId: event.vehicleId },
              })
            }
          >
            <ButtonText>Review Maintenance and Why</ButtonText>
          </Button>
        </Disclosure>
      ) : null}
      {preparation.unknownMaintenanceCount ? (
        <View style={styles.row}>
          <Text style={styles.body}>
            {preparation.unknownMaintenanceCount} maintenance routines have
            unknown history; they are not treated as overdue.
          </Text>
          {!preparation.maintenance.length ? (
            <Button
              tone="secondary"
              disabled={disabled}
              onPress={() =>
                router.push({
                  pathname: '/vehicles/[vehicleId]/maintenance',
                  params: { vehicleId: event.vehicleId },
                })
              }
            >
              <ButtonText>Review maintenance history</ButtonText>
            </Button>
          ) : null}
        </View>
      ) : null}
      {preparation.issues.length ? (
        <Disclosure
          title={`Open observations (${preparation.issues.length})`}
          expanded={expanded.includes('issues')}
          onToggle={() => toggle('issues')}
        >
          <Text style={styles.body}>
            Observations to review, without an inferred diagnosis or automatic
            blocker.
          </Text>
          {preparation.issues.map((issue) => (
            <View key={issue.id} style={styles.row}>
              <Text>
                {issue.title} · {issue.severity.replaceAll('_', ' ')}
              </Text>
              <Button
                tone="secondary"
                disabled={disabled}
                accessibilityLabel={`Review observation ${issue.title}`}
                onPress={() =>
                  router.push({
                    pathname: '/issues/[issueId]',
                    params: { issueId: issue.id },
                  })
                }
              >
                <ButtonText>Review Issue</ButtonText>
              </Button>
            </View>
          ))}
        </Disclosure>
      ) : null}
      {otherTasks.length ? (
        <Disclosure
          title={`Other open Tasks (${otherTasks.length})`}
          expanded={expanded.includes('tasks')}
          onToggle={() => toggle('tasks')}
        >
          <Text style={styles.body}>
            Current Vehicle work to review. These Tasks are not Event blockers
            unless you confirm them.
          </Text>
          {otherTasks.map((task) => (
            <View key={task.id} style={styles.row}>
              <Text>
                {task.title} · {task.status.replaceAll('_', ' ')}
              </Text>
              {task.eventId === event.id ? (
                <Text style={styles.body}>Linked to this Event.</Text>
              ) : null}
              <Button
                tone="secondary"
                disabled={disabled}
                accessibilityLabel={`Review Task ${task.title}`}
                onPress={() =>
                  router.push({
                    pathname: '/tasks/[taskId]',
                    params: { taskId: task.id },
                  })
                }
              >
                <ButtonText>Review Task</ButtonText>
              </Button>
            </View>
          ))}
        </Disclosure>
      ) : null}
      {preparation.parts.length ? (
        <Disclosure
          title={`Owned and ordered Parts (${preparation.parts.length})`}
          expanded={expanded.includes('parts')}
          onToggle={() => toggle('parts')}
        >
          {preparation.parts.map((part) => {
            const links = part.taskRelations.flatMap((relation) => {
              const task = preparation.tasks.find(
                (task) => task.id === relation.taskId,
              );
              return task ? [`${relation.type}: ${task.title}`] : [];
            });
            return (
              <View key={part.vehiclePart.id} style={styles.row}>
                <Text>
                  {part.part.name} · {part.vehiclePart.status}
                </Text>
                <Text style={styles.body}>
                  {links.length
                    ? links.join('; ')
                    : 'No open Task link; review its relevance.'}
                </Text>
                <Text style={styles.body}>
                  Fitment: {part.vehiclePart.fitmentStatus}.
                </Text>
                <Button
                  tone="secondary"
                  disabled={disabled}
                  accessibilityLabel={`Review Part ${part.part.name}`}
                  onPress={() =>
                    router.push({
                      pathname: '/parts/[vehiclePartId]',
                      params: { vehiclePartId: part.vehiclePart.id },
                    })
                  }
                >
                  <ButtonText>Review Part</ButtonText>
                </Button>
              </View>
            );
          })}
        </Disclosure>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  content: { gap: 12 },
  row: { gap: 8 },
  title: { color: tokens.colors.text, fontSize: 20, fontWeight: '600' },
  body: { color: tokens.colors.muted, fontSize: 15 },
});
