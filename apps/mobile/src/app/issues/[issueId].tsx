import type { IssueDetail, Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, EmptyState, tokens } from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LocalAttachmentPreview } from '../../components/QuickAddMedia';
import { supabase } from '../../lib/supabase';
import {
  localAttachmentStore,
  type LocalAttachment,
} from '../../services/attachmentQueue';
import { SupabaseIssueService } from '../../services/issues';

export default function IssueDetailScreen() {
  const { issueId } = useLocalSearchParams<{ issueId: string }>();
  const router = useRouter();
  const [confirmation, setConfirmation] = useState<
    'resolve' | 'dismiss' | null
  >(null);
  const [detail, setDetail] = useState<IssueDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpMileage, setFollowUpMileage] = useState('');
  const [loading, setLoading] = useState(true);
  const [localAttachments, setLocalAttachments] = useState<
    readonly LocalAttachment[]
  >([]);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [taskDescription, setTaskDescription] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !issueId) return;
    setError(null);
    setLoading(true);
    try {
      const result = await new SupabaseIssueService(supabase).getIssueDetail(
        issueId as Uuid,
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setDetail(result.data);
      setFollowUpDate(result.data.issue.monitoringOn ?? '');
      setFollowUpMileage(result.data.issue.monitoringMileage?.toString() ?? '');
      setLocalAttachments(
        result.data.issue.sourceInboxItemId
          ? await localAttachmentStore.listForInbox(
              result.data.issue.sourceInboxItemId,
            )
          : [],
      );
    } catch {
      setError('Unable to load the Issue. Try again.');
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function closeIssue(action: 'resolve' | 'dismiss') {
    if (!supabase || !issueId) return;
    setError(null);
    setNotice(null);
    setWorking(true);
    try {
      const service = new SupabaseIssueService(supabase);
      const result =
        action === 'resolve'
          ? await service.resolveIssue(issueId as Uuid)
          : await service.dismissIssue(issueId as Uuid);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setConfirmation(null);
      setNotice(action === 'resolve' ? 'Issue resolved.' : 'Issue dismissed.');
      await load();
    } catch {
      setError('Unable to update the Issue. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function monitor() {
    if (!supabase || !issueId) return;
    setWorking(true);
    setError(null);
    try {
      const result = await new SupabaseIssueService(supabase).setMonitoring(
        issueId as Uuid,
        {
          followUpDate: followUpDate || undefined,
          followUpMileage: followUpMileage
            ? Number(followUpMileage)
            : undefined,
        },
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setNotice('Monitoring follow-up saved.');
      await load();
    } catch {
      setError('Unable to set monitoring. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function addNote() {
    if (!supabase || !issueId) return;
    setWorking(true);
    setError(null);
    try {
      const result = await new SupabaseIssueService(supabase).addNote(
        issueId as Uuid,
        note,
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setNote('');
      setNotice('Note added.');
      await load();
    } catch {
      setError('Unable to add the note. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function createTask() {
    if (!supabase || !issueId) return;
    setWorking(true);
    setError(null);
    try {
      const result = await new SupabaseIssueService(
        supabase,
      ).createTaskFromIssue(issueId as Uuid, {
        title: taskTitle,
        description: taskDescription || undefined,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setTaskTitle('');
      setTaskDescription('');
      setNotice('Task created. The Issue remains open until you resolve it.');
      await load();
    } catch {
      setError('Unable to create the Task. Try again.');
    } finally {
      setWorking(false);
    }
  }

  if (loading && !detail) {
    return (
      <ActivityIndicator accessibilityLabel="Loading Issue" size="large" />
    );
  }
  if (!detail) {
    return (
      <EmptyState
        body={error ?? 'Issue not found.'}
        title="Unable to open Issue"
      />
    );
  }

  const { issue } = detail;
  const closed = issue.status === 'resolved' || issue.status === 'dismissed';

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={styles.container}
    >
      <Text style={styles.eyebrow}>Observation · {label(issue.status)}</Text>
      <Text style={styles.title}>{issue.title}</Text>
      {issue.description ? (
        <Text style={styles.body}>{issue.description}</Text>
      ) : null}
      <Text style={styles.meta}>
        Observed {issue.observedDate}
        {issue.observedMileage !== null
          ? ` · Odometer ${issue.observedMileage.toLocaleString()}`
          : ''}
        {issue.componentArea ? ` · ${issue.componentArea}` : ''}
      </Text>
      <Text style={styles.meta}>Severity: {label(issue.severity)}</Text>
      <Text style={styles.advisory}>
        This is the observation you recorded, not an automatic diagnosis.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      {detail.sourceCapture ? (
        <Section title="Original capture">
          {detail.sourceCapture.rawText ? (
            <Text style={styles.body}>{detail.sourceCapture.rawText}</Text>
          ) : null}
          {detail.sourceCapture.savedUrl ? (
            <Text style={styles.body}>{detail.sourceCapture.savedUrl}</Text>
          ) : null}
          {localAttachments.map((attachment) => (
            <LocalAttachmentPreview
              attachment={attachment}
              key={attachment.id}
              statusLabel="Original capture attachment"
            />
          ))}
          {detail.attachmentIds.length > localAttachments.length ? (
            <Text style={styles.meta}>
              Some attachment previews are unavailable on this device.
            </Text>
          ) : null}
        </Section>
      ) : null}

      {!closed ? (
        <Section title="Monitor">
          <Text style={styles.body}>
            Set at least one date or mileage for a deliberate recheck.
          </Text>
          <TextInput
            accessibilityLabel="Issue follow-up date"
            onChangeText={setFollowUpDate}
            placeholder="YYYY-MM-DD"
            style={styles.input}
            value={followUpDate}
          />
          <TextInput
            accessibilityLabel="Issue follow-up mileage"
            keyboardType="number-pad"
            onChangeText={setFollowUpMileage}
            placeholder="Follow-up mileage"
            style={styles.input}
            value={followUpMileage}
          />
          <Button
            disabled={working}
            onPress={() => void monitor()}
            style={styles.secondaryButton}
          >
            <ButtonText style={styles.secondaryText}>Set monitoring</ButtonText>
          </Button>
        </Section>
      ) : null}

      <Section title="Notes">
        {detail.notes.length === 0 ? (
          <Text style={styles.meta}>No notes yet.</Text>
        ) : (
          detail.notes.map((item) => (
            <View key={item.id} style={styles.listItem}>
              <Text style={styles.body}>{item.body}</Text>
              <Text style={styles.meta}>
                {new Date(item.createdAt).toLocaleString()}
              </Text>
            </View>
          ))
        )}
        <TextInput
          accessibilityLabel="New Issue note"
          multiline
          onChangeText={setNote}
          placeholder="Add what you observed next"
          style={[styles.input, styles.multiline]}
          value={note}
        />
        <Button
          disabled={working}
          onPress={() => void addNote()}
          style={styles.secondaryButton}
        >
          <ButtonText style={styles.secondaryText}>Add note</ButtonText>
        </Button>
      </Section>

      <Section title="Tasks">
        {detail.tasks.length === 0 ? (
          <Text style={styles.meta}>No Tasks linked yet.</Text>
        ) : (
          detail.tasks.map((task) => (
            <View key={task.id} style={styles.listItem}>
              <Text style={styles.itemTitle}>{task.title}</Text>
              <Text style={styles.meta}>{label(task.status)}</Text>
            </View>
          ))
        )}
        {!closed ? (
          <>
            <TextInput
              accessibilityLabel="Task title from Issue"
              onChangeText={setTaskTitle}
              placeholder="Inspect the wheel bearing"
              style={styles.input}
              value={taskTitle}
            />
            <TextInput
              accessibilityLabel="Task details from Issue"
              multiline
              onChangeText={setTaskDescription}
              placeholder="Optional Task details"
              style={[styles.input, styles.multiline]}
              value={taskDescription}
            />
            <Button
              disabled={working}
              onPress={() => void createTask()}
              style={styles.secondaryButton}
            >
              <ButtonText style={styles.secondaryText}>Create Task</ButtonText>
            </Button>
          </>
        ) : null}
      </Section>

      <Section title="Lifecycle history">
        {detail.history.map((entry) => (
          <View key={entry.id} style={styles.listItem}>
            <Text style={styles.itemTitle}>
              {historyLabel(entry.eventType)}
            </Text>
            {entry.details ? (
              <Text style={styles.body}>{entry.details}</Text>
            ) : null}
            <Text style={styles.meta}>
              {new Date(entry.occurredAt).toLocaleString()}
            </Text>
          </View>
        ))}
      </Section>

      {!closed ? (
        <Section title="Close Issue">
          <Text style={styles.body}>
            Completing a linked Task never resolves this Issue automatically.
          </Text>
          <Button
            onPress={() => setConfirmation('resolve')}
            style={styles.secondaryButton}
          >
            <ButtonText style={styles.secondaryText}>Resolve Issue</ButtonText>
          </Button>
          <Button
            onPress={() => setConfirmation('dismiss')}
            style={styles.dismissButton}
          >
            <ButtonText style={styles.dismissText}>Dismiss Issue</ButtonText>
          </Button>
          {confirmation ? (
            <View style={styles.confirmation}>
              <Text style={styles.itemTitle}>
                {confirmation === 'resolve'
                  ? 'Resolve this Issue?'
                  : 'Dismiss this Issue?'}
              </Text>
              <Button
                disabled={working}
                onPress={() => void closeIssue(confirmation)}
                style={styles.closeButton}
              >
                {working ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <ButtonText style={styles.closeText}>Confirm</ButtonText>
                )}
              </Button>
              <Button
                onPress={() => setConfirmation(null)}
                style={styles.secondaryButton}
              >
                <ButtonText style={styles.secondaryText}>Cancel</ButtonText>
              </Button>
            </View>
          ) : null}
        </Section>
      ) : (
        <Button onPress={() => router.back()} style={styles.secondaryButton}>
          <ButtonText style={styles.secondaryText}>Back</ButtonText>
        </Button>
      )}
    </ScrollView>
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

function historyLabel(value: string) {
  return value === 'observed' ? 'Observation recorded' : label(value);
}

const styles = StyleSheet.create({
  advisory: {
    backgroundColor: '#fff7ed',
    borderRadius: 8,
    color: tokens.colors.text,
    padding: 12,
  },
  body: { color: tokens.colors.muted, fontSize: 15, lineHeight: 22 },
  closeButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 13,
  },
  closeText: { color: '#ffffff', fontWeight: '700' },
  confirmation: {
    backgroundColor: tokens.colors.background,
    borderRadius: tokens.radius,
    gap: 8,
    padding: 12,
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
  dismissButton: { alignItems: 'center', minHeight: 48, padding: 13 },
  dismissText: { color: '#b91c1c', fontWeight: '700' },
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
  multiline: { minHeight: 88, paddingVertical: 12, textAlignVertical: 'top' },
  notice: { color: '#166534', fontSize: 15 },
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
  title: { color: tokens.colors.text, fontSize: 27, fontWeight: '700' },
});
