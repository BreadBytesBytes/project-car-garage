import type { Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { QuickAddMedia } from '../components/QuickAddMedia';
import { supabase } from '../lib/supabase';
import {
  localAttachmentStore,
  type LocalAttachment,
  uploadPendingAttachments,
} from '../services/attachmentQueue';
import { SupabaseAttachmentService } from '../services/attachments';
import { isHttpUrl, SupabaseInboxService } from '../services/inbox';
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
  const [lastSavedUrl, setLastSavedUrl] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<readonly LocalAttachment[]>(
    [],
  );
  const [rawText, setRawText] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const drafts = await localAttachmentStore.listDrafts();
        setAttachments(
          drafts.filter(
            (attachment) => attachment.vehicleId === (vehicleId ?? null),
          ),
        );
        if (!supabase) return;
        await retryPendingInboxCaptures(
          new SupabaseInboxService(supabase),
          pendingInboxCaptureStore,
          async (item, input) => {
            await localAttachmentStore.attachToInbox(
              input.attachmentIds ?? [],
              item.id,
            );
          },
        );
        const uploads = await uploadPendingAttachments(
          new SupabaseAttachmentService(supabase),
          localAttachmentStore,
        );
        if (uploads.pending > 0) {
          setMessage(
            `${uploads.pending} attachment${uploads.pending === 1 ? '' : 's'} saved locally and pending upload.`,
          );
        }
      } catch {
        setError('Unable to restore locally saved attachments.');
      }
    })();
  }, [vehicleId]);

  async function save() {
    const note = rawText.trim();
    const url = savedUrl.trim();
    if (!note && !url && attachments.length === 0) {
      setError('Enter a note, reference URL, photo, or voice note to capture.');
      return;
    }
    if (url && !isHttpUrl(url)) {
      setError('Enter a valid HTTP or HTTPS URL.');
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
          rawText: note || undefined,
          savedUrl: url || undefined,
          vehicleId: vehicleId as Uuid | undefined,
          eventId: eventId as Uuid | undefined,
          workPlanId: workPlanId as Uuid | undefined,
          attachmentIds: attachments.map((attachment) => attachment.id),
        },
        async (item, input) => {
          await localAttachmentStore.attachToInbox(
            input.attachmentIds ?? [],
            item.id,
          );
        },
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setRawText('');
      setSavedUrl('');
      setLastSavedUrl(url || null);
      if (result.data.state === 'queued') {
        await localAttachmentStore.markPendingInbox(
          attachments.map((attachment) => attachment.id),
        );
        setMessage(
          'Saved offline. It will retry when Quick Add is opened online.',
        );
      } else if (supabase && attachments.length > 0) {
        const uploads = await uploadPendingAttachments(
          new SupabaseAttachmentService(supabase),
          localAttachmentStore,
        );
        setMessage(
          uploads.pending > 0
            ? `Saved to Inbox. ${uploads.pending} attachment${uploads.pending === 1 ? '' : 's'} saved locally and pending upload.`
            : 'Saved to Inbox. Attachments uploaded privately.',
        );
      } else {
        setMessage('Saved to Inbox.');
      }
      setAttachments([]);
    } catch {
      setError('Unable to save this capture locally. Try again.');
    } finally {
      setSaving(false);
    }
  }

  async function openLastSavedUrl() {
    if (!lastSavedUrl) return;
    setError(null);
    try {
      await Linking.openURL(lastSavedUrl);
    } catch {
      setError('Unable to open the saved link.');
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
        <Text style={styles.label}>Note (optional)</Text>
        <TextInput
          accessibilityLabel="Quick Add text"
          maxLength={10000}
          multiline
          onChangeText={setRawText}
          placeholder="Passenger rear wheel bearing making noise"
          style={styles.input}
          textAlignVertical="top"
          value={rawText}
        />
        <Text style={styles.label}>Reference URL (optional)</Text>
        <TextInput
          accessibilityLabel="Quick Add reference URL"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={setSavedUrl}
          placeholder="https://example.com/product-or-forum-post"
          style={styles.urlInput}
          value={savedUrl}
        />
        <Text style={styles.helper}>
          Saved links stay private and are organized later. Page details are not
          downloaded automatically.
        </Text>
        <QuickAddMedia
          attachments={attachments}
          onAdded={(attachment) =>
            setAttachments((current) => [...current, attachment])
          }
          onError={(mediaError) => setError(mediaError || null)}
          onRemoved={(id) =>
            setAttachments((current) =>
              current.filter((attachment) => attachment.id !== id),
            )
          }
          vehicleId={vehicleId as Uuid | undefined}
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
        {lastSavedUrl ? (
          <View style={styles.savedLinkCard}>
            <Text style={styles.savedLink} numberOfLines={2}>
              {lastSavedUrl}
            </Text>
            <Button
              accessibilityLabel="Open saved link"
              onPress={() => void openLastSavedUrl()}
              style={styles.openButton}
            >
              <ButtonText style={styles.openText}>Open saved link</ButtonText>
            </Button>
          </View>
        ) : null}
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
  helper: { color: tokens.colors.muted, fontSize: 13, lineHeight: 19 },
  label: { color: tokens.colors.text, fontSize: 15, fontWeight: '600' },
  message: { color: '#166534', fontSize: 15 },
  openButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 48,
    padding: 13,
  },
  openText: { color: tokens.colors.text, fontWeight: '700' },
  saveButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 14,
  },
  saveText: { color: '#ffffff', fontWeight: '700' },
  savedLink: { color: tokens.colors.accent, fontSize: 14 },
  savedLinkCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  title: { color: tokens.colors.text, fontSize: 26, fontWeight: '700' },
  urlInput: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    color: tokens.colors.text,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 14,
  },
});
