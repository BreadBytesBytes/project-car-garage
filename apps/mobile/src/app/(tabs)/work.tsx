import type { Issue, Task, WorkPlan } from '@project-car-garage/domain';
import { Button, ButtonText, EmptyState, tokens } from '@project-car-garage/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabaseIssueService } from '../../services/issues';
import { SupabaseTaskService } from '../../services/tasks';
import { SupabaseWorkPlanService } from '../../services/workPlans';

export default function WorkScreen() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<readonly Task[]>([]);
  const [workPlans, setWorkPlans] = useState<readonly WorkPlan[]>([]);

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
        new SupabaseIssueService(supabase).listIssues(),
        new SupabaseTaskService(supabase).listTasks(),
        new SupabaseWorkPlanService(supabase).listPlans(),
      ])
        .then(([issueResult, taskResult, planResult]) => {
          if (!active) return;
          if (!issueResult.ok) setError(issueResult.error.message);
          else if (!taskResult.ok) setError(taskResult.error.message);
          else if (!planResult.ok) setError(planResult.error.message);
          else {
            setIssues(issueResult.data);
            setTasks(taskResult.data);
            setWorkPlans(planResult.data);
          }
        })
        .catch(() => {
          if (active) setError('Unable to load active work. Try again.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Work</Text>
          <Text style={styles.body}>
            Observed Issues and the work you choose to plan.
          </Text>
        </View>
        <Button
          accessibilityLabel="Record Issue"
          onPress={() => router.push('/issues/new')}
          style={styles.addButton}
        >
          <ButtonText style={styles.addText}>+ Issue</ButtonText>
        </Button>
      </View>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading work" size="large" />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!loading &&
      !error &&
      issues.length === 0 &&
      tasks.length === 0 &&
      workPlans.length === 0 ? (
        <EmptyState
          body="Record what you observe first. Tasks are the actions you decide to take later."
          title="No active work"
        />
      ) : null}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Work Plans</Text>
        <Button
          accessibilityLabel="Create Work Plan"
          onPress={() => router.push('/work-plans/new')}
          style={styles.smallButton}
        >
          <ButtonText style={styles.smallButtonText}>+ Plan</ButtonText>
        </Button>
      </View>
      {workPlans.length === 0 && !loading ? (
        <Text style={styles.meta}>No active Work Plans.</Text>
      ) : null}
      {workPlans.map((plan) => (
        <Button
          accessibilityLabel={`Open Work Plan ${plan.title}`}
          key={plan.id}
          onPress={() =>
            router.push({
              pathname: '/work-plans/[workPlanId]',
              params: { workPlanId: plan.id },
            })
          }
          style={styles.card}
        >
          <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>{plan.title}</Text>
            <Text style={styles.meta}>
              {workPlanStatus(plan)}
              {plan.plannedDate ? ` · ${plan.plannedDate}` : ''}
              {plan.availableTimeBucket
                ? ` · ${label(plan.availableTimeBucket)}`
                : ''}
            </Text>
          </View>
        </Button>
      ))}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Tasks</Text>
        <Button
          accessibilityLabel="Create Task"
          onPress={() => router.push('/tasks/new')}
          style={styles.smallButton}
        >
          <ButtonText style={styles.smallButtonText}>+ Task</ButtonText>
        </Button>
      </View>
      {tasks.length === 0 && !loading ? (
        <Text style={styles.meta}>No active Tasks.</Text>
      ) : null}
      {tasks.map((task) => (
        <Button
          accessibilityLabel={`Open Task ${task.title}`}
          key={task.id}
          onPress={() =>
            router.push({
              pathname: '/tasks/[taskId]',
              params: { taskId: task.id },
            })
          }
          style={styles.card}
        >
          <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>{task.title}</Text>
            <Text style={styles.meta}>
              {label(task.status)} · {label(task.priority)}
            </Text>
          </View>
        </Button>
      ))}
      <Text style={styles.sectionTitle}>Issues</Text>
      {issues.map((issue) => (
        <Button
          accessibilityLabel={`Open Issue ${issue.title}`}
          key={issue.id}
          onPress={() =>
            router.push({
              pathname: '/issues/[issueId]',
              params: { issueId: issue.id },
            })
          }
          style={styles.card}
        >
          <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>{issue.title}</Text>
            <Text style={styles.meta}>
              {label(issue.status)} · {label(issue.severity)} · Observed{' '}
              {issue.observedDate}
            </Text>
            {issue.componentArea ? (
              <Text style={styles.meta}>{issue.componentArea}</Text>
            ) : null}
          </View>
        </Button>
      ))}
    </ScrollView>
  );
}

function label(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function workPlanStatus(plan: WorkPlan) {
  if (plan.status === 'planned' && plan.lastSessionOutcome === 'partial') {
    return 'Partially Complete';
  }
  if (plan.status === 'planned' && plan.lastSessionOutcome === 'blocked') {
    return 'Blocked';
  }
  return label(plan.status);
}

const styles = StyleSheet.create({
  addButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  addText: { color: '#ffffff', fontWeight: '700' },
  body: { color: tokens.colors.muted, fontSize: 15, lineHeight: 22 },
  card: {
    alignItems: 'stretch',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 72,
    padding: 14,
    width: '100%',
  },
  cardContent: { alignItems: 'flex-start', gap: 5 },
  cardTitle: {
    color: tokens.colors.text,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'left',
  },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 14,
    maxWidth: 720,
    padding: 20,
    width: '100%',
  },
  error: { color: '#b91c1c', fontSize: 15 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'space-between',
  },
  headerText: { flex: 1, gap: 4 },
  meta: { color: tokens.colors.muted, fontSize: 13, textAlign: 'left' },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sectionTitle: { color: tokens.colors.text, fontSize: 20, fontWeight: '700' },
  smallButton: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  smallButtonText: { color: tokens.colors.text, fontWeight: '700' },
  title: { color: tokens.colors.text, fontSize: 28, fontWeight: '700' },
});
