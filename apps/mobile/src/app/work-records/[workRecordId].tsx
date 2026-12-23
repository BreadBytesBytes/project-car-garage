import {
  describeMaintenanceSchedule,
  inspectionOutcomeLabels,
  type Uuid,
  type WorkRecordDetail,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  OverviewSection,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SavedAttachmentPreview } from '../../components/SavedAttachmentPreview';
import { supabase } from '../../lib/supabase';
import { SupabaseHistoryService } from '../../services/history';

export default function WorkRecordScreen() {
  const { workRecordId } = useLocalSearchParams<{ workRecordId: string }>();
  const [detail, setDetail] = useState<WorkRecordDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [duration, setDuration] = useState('');
  const [reason, setReason] = useState('');
  const [retry, setRetry] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setDetail(null);
      setEditing(false);
      setError(null);
      if (!supabase || !workRecordId) {
        setError('Work Record is unavailable.');
        return;
      }
      void new SupabaseHistoryService(supabase)
        .getRecord(workRecordId as Uuid)
        .then((result) => {
          if (!active) return;
          if (result.ok) setDetail(result.data);
          else setError(result.error.message);
        })
        .catch(() => {
          if (active)
            setError(
              'Unable to load Work Record. Check your connection and retry.',
            );
        });
      return () => {
        active = false;
      };
      // Retry must invalidate the focus callback to restart the request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [workRecordId, retry]),
  );

  async function save() {
    if (!supabase || !detail || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await new SupabaseHistoryService(supabase).correctRecord({
        workRecordId: detail.record.id,
        title,
        notes,
        actualDurationMinutes: duration.trim() ? Number(duration) : null,
        reason,
      });
      if (result.ok) {
        setDetail(result.data);
        setEditing(false);
      } else setError(result.error.message);
    } catch {
      setError(
        'Correction could not be saved. Check your connection and retry.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {!detail ? (
        error ? (
          <Button onPress={() => setRetry(retry + 1)} tone="secondary">
            <ButtonText>Retry</ButtonText>
          </Button>
        ) : (
          <ActivityIndicator accessibilityLabel="Loading Work Record" />
        )
      ) : (
        <>
          <OverviewSection title={detail.record.title}>
            <Text>{new Date(detail.record.completedAt).toLocaleString()}</Text>
            <Text>
              Mileage:{' '}
              {detail.record.mileage?.toLocaleString() ?? 'Not recorded'}
              {detail.maintenance ? ` ${detail.maintenance.mileageUnit}` : ''}
            </Text>
            <Text>
              Duration:{' '}
              {detail.record.actualDurationMinutes === null
                ? 'Not recorded'
                : `${detail.record.actualDurationMinutes} minutes`}
            </Text>
            {detail.record.notes ? <Text>{detail.record.notes}</Text> : null}
          </OverviewSection>
          {detail.maintenance ? (
            <OverviewSection title="Completed maintenance">
              <Text>
                {detail.maintenance.kind === 'inspection'
                  ? 'Inspection'
                  : 'Service'}
              </Text>
              {detail.maintenance.inspectionOutcome ? (
                <Text>
                  Outcome:{' '}
                  {
                    inspectionOutcomeLabels[
                      detail.maintenance.inspectionOutcome
                    ]
                  }
                </Text>
              ) : null}
              <Text>
                Schedule at completion:{' '}
                {describeMaintenanceSchedule(
                  detail.maintenance.ruleSnapshot.schedule,
                )}
              </Text>
              <Text>
                Original recommendation:{' '}
                {describeMaintenanceSchedule(
                  detail.maintenance.ruleSnapshot.sourceSchedule,
                )}
              </Text>
              <Text>
                Source: {detail.maintenance.ruleSnapshot.source.label} ·{' '}
                {detail.maintenance.ruleSnapshot.source.version} · Rule version{' '}
                {detail.maintenance.ruleSnapshot.version}
              </Text>
              {detail.maintenance.ruleSnapshot.source.url ? (
                <Text selectable>
                  {detail.maintenance.ruleSnapshot.source.url}
                </Text>
              ) : null}
            </OverviewSection>
          ) : null}
          {!detail.maintenance || detail.tasks.length > 0 ? (
            <OverviewSection title="Completed Tasks">
              {detail.tasks.length ? (
                detail.tasks.map((task) => (
                  <View key={task.taskId} style={{ gap: 8 }}>
                    <Text>{task.taskTitle}</Text>
                    {task.knowledgeSources?.map((source) => (
                      <View key={source.claimId} style={{ gap: 4 }}>
                        <Text>
                          Cited Knowledge: {source.title} · Version{' '}
                          {source.version} (at completion)
                        </Text>
                        {source.urls.map((url) => (
                          <Text key={url} selectable>
                            {url}
                          </Text>
                        ))}
                      </View>
                    ))}
                  </View>
                ))
              ) : (
                <Text>No Tasks recorded.</Text>
              )}
            </OverviewSection>
          ) : null}
          {!detail.maintenance || detail.parts.length > 0 ? (
            <OverviewSection title="Parts">
              {detail.parts.length ? (
                detail.parts.map((part) => (
                  <Text key={`${part.vehiclePartId}:${part.action}`}>
                    {part.partName} · {part.action} · {part.occurredOn}
                  </Text>
                ))
              ) : (
                <Text>No Parts recorded.</Text>
              )}
            </OverviewSection>
          ) : null}
          {!detail.maintenance ||
          detail.notes.length > 0 ||
          detail.attachments.length > 0 ? (
            <OverviewSection title="Notes and attachments">
              {detail.notes.map((note) => (
                <Text key={note.id}>
                  {note.body}
                  {!note.audioAttachmentId && note.transcript
                    ? `\n${note.transcript}`
                    : ''}
                </Text>
              ))}
              {detail.attachments.map((attachment) => (
                <SavedAttachmentPreview
                  key={attachment.id}
                  attachment={attachment}
                />
              ))}
            </OverviewSection>
          ) : null}
          {editing ? (
            <OverviewSection title="Correct Work Record">
              <Text>
                Correct the title, notes, or duration. A reason is required and
                the original values are retained.
              </Text>
              <Text>Title</Text>
              <TextInput
                accessibilityLabel="Corrected title"
                value={title}
                onChangeText={setTitle}
                maxLength={200}
                style={styles.input}
                editable={!saving}
              />
              <Text>Notes (optional)</Text>
              <TextInput
                accessibilityLabel="Corrected notes"
                value={notes}
                onChangeText={setNotes}
                multiline
                maxLength={10000}
                style={styles.input}
                editable={!saving}
              />
              <Text>Duration in minutes (optional)</Text>
              <TextInput
                accessibilityLabel="Corrected duration in minutes"
                value={duration}
                onChangeText={setDuration}
                keyboardType="number-pad"
                style={styles.input}
                editable={!saving}
              />
              <Text>Correction reason</Text>
              <TextInput
                accessibilityLabel="Correction reason"
                value={reason}
                onChangeText={setReason}
                multiline
                maxLength={1000}
                style={styles.input}
                editable={!saving}
              />
              <Button
                disabled={saving}
                accessibilityState={{ disabled: saving }}
                onPress={() => void save()}
                tone="primary"
              >
                <ButtonText>
                  {saving ? 'Saving…' : 'Save correction'}
                </ButtonText>
              </Button>
              <Button
                disabled={saving}
                accessibilityState={{ disabled: saving }}
                onPress={() => {
                  setEditing(false);
                  setError(null);
                }}
                tone="secondary"
              >
                <ButtonText>Cancel</ButtonText>
              </Button>
            </OverviewSection>
          ) : (
            <Button
              onPress={() => {
                setTitle(detail.record.title);
                setNotes(detail.record.notes ?? '');
                setDuration(
                  detail.record.actualDurationMinutes?.toString() ?? '',
                );
                setReason('');
                setEditing(true);
              }}
              tone="secondary"
            >
              <ButtonText>Correct Work Record</ButtonText>
            </Button>
          )}
        </>
      )}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: 14, padding: tokens.spacing.lg, paddingBottom: 48 },
  input: {
    minHeight: 48,
    padding: 12,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    marginTop: 8,
    color: tokens.colors.text,
  },
});
