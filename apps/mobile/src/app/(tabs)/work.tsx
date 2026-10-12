import type { Issue } from '@project-car-garage/domain';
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

export default function WorkScreen() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [loading, setLoading] = useState(true);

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
      void new SupabaseIssueService(supabase)
        .listIssues()
        .then((result) => {
          if (!active) return;
          if (result.ok) setIssues(result.data);
          else setError(result.error.message);
        })
        .catch(() => {
          if (active) setError('Unable to load active Issues. Try again.');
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
        <ActivityIndicator accessibilityLabel="Loading Issues" size="large" />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!loading && !error && issues.length === 0 ? (
        <EmptyState
          body="Record what you observe first. Tasks are the actions you decide to take later."
          title="No active Issues"
        />
      ) : null}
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
  title: { color: tokens.colors.text, fontSize: 28, fontWeight: '700' },
});
