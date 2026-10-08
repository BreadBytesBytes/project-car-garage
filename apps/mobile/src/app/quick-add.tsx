import type { Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import { SupabaseInboxService } from '../services/inbox';
import {
  pendingInboxCaptureStore,
  retryPendingInboxCaptures,
  saveInboxCapture,
} from '../services/inboxQueue';

export default function QuickAddScreen() {
  const { eventId, vehicleId, workPlanId } = useLocalSearchParams<{
    eventId?: string;
    vehicleId?: string;
    workPlanId?: string;
  }>();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rawText, setRawText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    void retryPendingInboxCaptures(
      new SupabaseInboxService(supabase),
      pendingInboxCaptureStore,
    );
  }, []);

  async function save() {
    if (!rawText.trim()) {
      setError('Enter a note to capture.');
      return;
    }

    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const result = await saveInboxCapture(
        supabase ? new SupabaseInboxService(supabase) : null,
        pendingInboxCaptureStore,
        {
          rawText,
          vehicleId: vehicleId as Uuid | undefined,
          eventId: eventId as Uuid | undefined,
          workPlanId: workPlanId as Uuid | undefined,
        },
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setRawText('');
      setMessage(
        result.data.state === 'saved'
          ? 'Saved to Inbox.'
          : 'Saved offline. It will retry when Quick Add is opened online.',
      );
    } catch {
      setError('Unable to save this capture locally. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Capture now, organize later</Text>
        <Text style={styles.body}>
          Save the observation exactly as you have it. Classification is
          optional and comes later.
        </Text>
        <ContextSummary
          eventId={eventId}
          vehicleId={vehicleId}
          workPlanId={workPlanId}
        />
        <TextInput
          accessibilityLabel="Quick Add text"
          autoFocus
          maxLength={10000}
          multiline
          onChangeText={setRawText}
          placeholder="Passenger rear wheel bearing making noise"
          style={styles.input}
          textAlignVertical="top"
          value={rawText}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {message ? (
          <Text accessibilityLiveRegion="polite" style={styles.message}>
            {message}
          </Text>
        ) : null}
        <Button
          accessibilityLabel="Save Quick Add"
          accessibilityState={{ disabled: saving }}
          disabled={saving}
          onPress={() => void save()}
          style={styles.saveButton}
        >
          {saving ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <ButtonText style={styles.saveText}>Save to Inbox</ButtonText>
          )}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ContextSummary({
  eventId,
  vehicleId,
  workPlanId,
}: {
  eventId?: string;
  vehicleId?: string;
  workPlanId?: string;
}) {
  if (!eventId && !vehicleId && !workPlanId) {
    return <Text style={styles.context}>Garage-wide capture</Text>;
  }
  return (
    <View style={styles.contextCard}>
      <Text style={styles.contextTitle}>Context attached</Text>
      {vehicleId ? <Text style={styles.context}>Current vehicle</Text> : null}
      {eventId ? <Text style={styles.context}>Current event</Text> : null}
      {workPlanId ? (
        <Text style={styles.context}>Current work session</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { color: tokens.colors.muted, fontSize: 16, lineHeight: 23 },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: { gap: 16, padding: tokens.spacing.lg },
  context: { color: tokens.colors.muted, fontSize: 14 },
  contextCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 4,
    padding: 12,
  },
  contextTitle: { color: tokens.colors.text, fontWeight: '700' },
  error: { color: '#b91c1c', fontSize: 15 },
  input: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    color: tokens.colors.text,
    fontSize: 17,
    minHeight: 150,
    padding: 14,
  },
  message: { color: '#166534', fontSize: 15 },
  saveButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 14,
  },
  saveText: { color: '#ffffff', fontWeight: '700' },
  title: { color: tokens.colors.text, fontSize: 26, fontWeight: '700' },
});
