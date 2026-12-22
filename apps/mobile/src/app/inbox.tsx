import type {
  InboxDestinationType,
  InboxItem,
  Uuid,
} from '@project-car-garage/domain';
import { Button, ButtonText, EmptyState, tokens } from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { LocalAttachmentPreview } from '../components/QuickAddMedia';
import { supabase } from '../lib/supabase';
import {
  localAttachmentStore,
  type LocalAttachment,
} from '../services/attachmentQueue';
import { SupabaseInboxService } from '../services/inbox';
import { syncPendingInbox } from '../services/inboxSync';

const destinations: readonly Readonly<{
  type: InboxDestinationType;
  label: string;
}>[] = [
  { type: 'issue', label: 'Issue' },
  { type: 'task', label: 'Task' },
  { type: 'part', label: 'Part' },
  { type: 'research', label: 'Research' },
  { type: 'note', label: 'Note' },
];

type PendingAction = Readonly<{
  itemId: Uuid;
  destination: InboxDestinationType | null;
}>;

export default function GarageInboxScreen() {
  const router = useRouter();
  const { inboxItemId } = useLocalSearchParams<{ inboxItemId?: string }>();
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<readonly InboxItem[]>([]);
  const [localAttachments, setLocalAttachments] = useState<
    Readonly<Record<string, readonly LocalAttachment[]>>
  >({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );
  const [workingId, setWorkingId] = useState<Uuid | null>(null);

  const load = useCallback(async () => {
    if (!supabase) {
      setError('Garage Inbox is unavailable until Supabase is configured.');
      setLoading(false);
      return;
    }
    setError(null);
    setLoading(true);
    setItems([]);
    try {
      const sync = await syncPendingInbox(supabase);
      const service = new SupabaseInboxService(supabase);
      const result = inboxItemId
        ? await service.get(inboxItemId as Uuid)
        : await service.list();
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      const visibleItems = Array.isArray(result.data)
        ? result.data
        : [result.data];
      setItems(visibleItems);
      const attachmentsByInbox: Record<string, readonly LocalAttachment[]> = {};
      for (const item of visibleItems) {
        attachmentsByInbox[item.id] = await localAttachmentStore.listForInbox(
          item.id,
        );
      }
      setLocalAttachments(attachmentsByInbox);
      if (sync.captures.synced > 0) {
        setNotice(
          `${sync.captures.synced} locally saved capture${sync.captures.synced === 1 ? '' : 's'} synced.`,
        );
      }
    } catch {
      setError('Unable to load the Garage Inbox. Try again.');
    } finally {
      setLoading(false);
    }
  }, [inboxItemId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function completeAction(action: PendingAction) {
    if (!supabase) return;
    setError(null);
    setNotice(null);
    setWorkingId(action.itemId);
    try {
      const service = new SupabaseInboxService(supabase);
      const result = action.destination
        ? await service.process(action.itemId, action.destination)
        : await service.dismiss(action.itemId);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setItems((current) =>
        current.filter((item) => item.id !== action.itemId),
      );
      setPendingAction(null);
      setNotice(
        action.destination
          ? `Classified as ${destinationLabel(action.destination)}. The original capture remains preserved.`
          : 'Dismissed from the active Inbox. The original capture remains preserved.',
      );
    } catch {
      setError('Unable to update this Inbox item. Try again.');
    } finally {
      setWorkingId(null);
    }
  }

  async function openUrl(url: string) {
    setError(null);
    try {
      await Linking.openURL(url);
    } catch {
      setError('Unable to open the saved link.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Garage Inbox</Text>
          <Text style={styles.body}>
            Review captures when it is useful. There is no requirement to clear
            everything.
          </Text>
        </View>
        <Button
          accessibilityLabel="Refresh Garage Inbox"
          disabled={loading}
          onPress={() => void load()}
          style={styles.refreshButton}
        >
          <ButtonText style={styles.refreshText}>Refresh</ButtonText>
        </Button>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {loading ? (
        <ActivityIndicator
          accessibilityLabel="Loading Garage Inbox"
          size="large"
        />
      ) : items.length === 0 ? (
        <EmptyState
          body="New captures will appear here when you choose to organize them."
          title={
            inboxItemId
              ? 'Saved capture not found'
              : 'Nothing waiting for review'
          }
        />
      ) : (
        items.map((item) => (
          <InboxCard
            item={item}
            key={item.id}
            localAttachments={localAttachments[item.id] ?? []}
            onOpenUrl={openUrl}
            onSelectAction={(action) => {
              if (action?.destination === 'research') {
                router.push({
                  pathname: '/references/new',
                  params: {
                    inboxItemId: item.id,
                    ...(item.vehicleId ? { vehicleId: item.vehicleId } : {}),
                  },
                });
                return;
              }
              if (action?.destination === 'issue') {
                router.push({
                  pathname: '/issues/new',
                  params: {
                    inboxItemId: item.id,
                    ...(item.vehicleId ? { vehicleId: item.vehicleId } : {}),
                  },
                });
                return;
              }
              setPendingAction(action);
            }}
            pendingAction={
              pendingAction?.itemId === item.id ? pendingAction : null
            }
            working={workingId === item.id}
            onConfirm={completeAction}
          />
        ))
      )}
    </ScrollView>
  );
}

function InboxCard({
  item,
  localAttachments,
  onConfirm,
  onOpenUrl,
  onSelectAction,
  pendingAction,
  working,
}: {
  item: InboxItem;
  localAttachments: readonly LocalAttachment[];
  onConfirm(action: PendingAction): Promise<void>;
  onOpenUrl(url: string): Promise<void>;
  onSelectAction(action: PendingAction | null): void;
  pendingAction: PendingAction | null;
  working: boolean;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.capturedAt}>
        Captured {new Date(item.createdAt).toLocaleString()}
      </Text>
      {item.rawText ? <Text style={styles.rawText}>{item.rawText}</Text> : null}
      {item.savedUrl ? (
        <Button
          accessibilityLabel="Open Inbox saved link"
          onPress={() => void onOpenUrl(item.savedUrl!)}
          style={styles.linkButton}
        >
          <ButtonText numberOfLines={2} style={styles.linkText}>
            {item.savedUrl}
          </ButtonText>
        </Button>
      ) : null}
      <CaptureContext item={item} />
      {localAttachments.map((attachment) => (
        <LocalAttachmentPreview
          attachment={attachment}
          key={attachment.id}
          statusLabel={attachmentStatus(attachment)}
        />
      ))}
      {item.attachmentIds.length > 0 ? (
        <Text style={styles.meta}>
          {item.attachmentIds.length} attachment
          {item.attachmentIds.length === 1 ? '' : 's'}
        </Text>
      ) : null}
      {item.attachmentIds.length > localAttachments.length ? (
        <Text style={styles.meta}>
          Some attachment previews are unavailable on this device.
        </Text>
      ) : null}
      {item.status === 'active' ? (
        <>
          <Text style={styles.suggestion}>
            {item.suggestedType
              ? `Suggested destination: ${destinationLabel(item.suggestedType)} (advisory only)`
              : 'Suggested destination: none yet — choose manually.'}
          </Text>
          <Text style={styles.actionLabel}>Classify as</Text>
          <View style={styles.destinationRow}>
            {destinations.map((destination) => (
              <Button
                accessibilityLabel={`Classify capture as ${destination.label}`}
                disabled={working}
                key={destination.type}
                onPress={() =>
                  onSelectAction({
                    itemId: item.id,
                    destination: destination.type,
                  })
                }
                style={styles.destinationButton}
              >
                <ButtonText style={styles.destinationText}>
                  {destination.label}
                </ButtonText>
              </Button>
            ))}
          </View>
          <Button
            accessibilityLabel="Dismiss Inbox capture"
            disabled={working}
            onPress={() =>
              onSelectAction({ itemId: item.id, destination: null })
            }
            style={styles.dismissButton}
          >
            <ButtonText style={styles.dismissText}>
              Dismiss from Inbox
            </ButtonText>
          </Button>
          {pendingAction ? (
            <View style={styles.confirmation}>
              <Text style={styles.confirmationTitle}>
                {pendingAction.destination
                  ? `Classify as ${destinationLabel(pendingAction.destination)}?`
                  : 'Dismiss this capture?'}
              </Text>
              <Text style={styles.meta}>
                The original text, link, attachments, and context will remain
                preserved.
              </Text>
              <View style={styles.confirmationActions}>
                <Button
                  accessibilityLabel="Confirm Inbox action"
                  disabled={working}
                  onPress={() => void onConfirm(pendingAction)}
                  style={styles.confirmButton}
                >
                  {working ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <ButtonText style={styles.confirmText}>Confirm</ButtonText>
                  )}
                </Button>
                <Button
                  accessibilityLabel="Cancel Inbox action"
                  disabled={working}
                  onPress={() => onSelectAction(null)}
                  style={styles.cancelButton}
                >
                  <ButtonText style={styles.cancelText}>Cancel</ButtonText>
                </Button>
              </View>
            </View>
          ) : null}
        </>
      ) : (
        <Text style={styles.meta}>
          Saved as {item.processedDestinationType ?? item.status}
        </Text>
      )}
    </View>
  );
}

function CaptureContext({ item }: { item: InboxItem }) {
  const contexts = [
    item.vehicleId ? 'Vehicle' : null,
    item.eventId ? 'Event' : null,
    item.workPlanId ? 'Work session' : null,
  ].filter(Boolean);
  return contexts.length > 0 ? (
    <Text style={styles.meta}>Context: {contexts.join(' · ')}</Text>
  ) : (
    <Text style={styles.meta}>Garage-wide capture</Text>
  );
}

function destinationLabel(destination: InboxDestinationType) {
  return (
    destinations.find((item) => item.type === destination)?.label ?? destination
  );
}

function attachmentStatus(attachment: LocalAttachment) {
  if (attachment.status === 'uploaded') return 'Uploaded privately';
  if (attachment.status === 'failed') return 'Saved locally · Upload pending';
  return 'Saved locally';
}

const styles = StyleSheet.create({
  actionLabel: { color: tokens.colors.text, fontSize: 14, fontWeight: '700' },
  body: { color: tokens.colors.muted, fontSize: 15, lineHeight: 22 },
  cancelButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    flex: 1,
    minHeight: 44,
    padding: 11,
  },
  cancelText: { color: tokens.colors.text, fontWeight: '700' },
  capturedAt: { color: tokens.colors.muted, fontSize: 12 },
  card: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 12,
    padding: tokens.spacing.md,
    width: '100%',
  },
  confirmation: {
    backgroundColor: tokens.colors.background,
    borderRadius: tokens.radius,
    gap: 10,
    padding: 12,
  },
  confirmationActions: { flexDirection: 'row', gap: 10 },
  confirmationTitle: {
    color: tokens.colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  confirmButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    flex: 1,
    minHeight: 44,
    padding: 11,
  },
  confirmText: { color: '#ffffff', fontWeight: '700' },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignItems: 'center',
    gap: 14,
    padding: tokens.spacing.lg,
    paddingBottom: 48,
  },
  destinationButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  destinationRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  destinationText: {
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  dismissButton: {
    alignItems: 'center',
    minHeight: 44,
    padding: 11,
  },
  dismissText: { color: tokens.colors.muted, fontWeight: '700' },
  error: { color: '#b91c1c', fontSize: 15, maxWidth: 720, width: '100%' },
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 16,
    justifyContent: 'space-between',
    maxWidth: 720,
    width: '100%',
  },
  headerText: { flex: 1, gap: 6 },
  linkButton: {
    alignItems: 'flex-start',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 10,
  },
  linkText: { color: tokens.colors.accent, fontSize: 14 },
  meta: { color: tokens.colors.muted, fontSize: 13, lineHeight: 19 },
  notice: { color: '#166534', fontSize: 15, maxWidth: 720, width: '100%' },
  rawText: { color: tokens.colors.text, fontSize: 17, lineHeight: 24 },
  refreshButton: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  refreshText: { color: tokens.colors.text, fontWeight: '700' },
  suggestion: {
    backgroundColor: '#fff7ed',
    borderRadius: 8,
    color: tokens.colors.muted,
    fontSize: 13,
    lineHeight: 19,
    padding: 10,
  },
  title: { color: tokens.colors.text, fontSize: 28, fontWeight: '700' },
});
