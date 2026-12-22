import type { Attachment, InboxItem, Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, Disclosure, tokens } from '@project-car-garage/ui';
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { SupabaseInboxService } from '../services/inbox';
import { pendingInboxCaptureStore } from '../services/inboxQueue';
import { SavedAttachmentPreview } from './SavedAttachmentPreview';
import { mapAttachment, type AttachmentRow } from '../services/attachments';

export default function EventCaptures({ eventId }: { eventId: Uuid }) {
  const [items, setItems] = useState<readonly InboxItem[]>([]);
  const [attachments, setAttachments] = useState<readonly Attachment[]>([]);
  const [pending, setPending] = useState<readonly string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!supabase) return;
      setItems([]);
      setAttachments([]);
      setPending([]);
      setError(null);
      void Promise.allSettled([
        new SupabaseInboxService(supabase).list(true),
        pendingInboxCaptureStore.list(),
      ])
        .then(async ([saved, queued]) => {
          if (!active) return;
          if (queued.status === 'fulfilled')
            setPending(
              queued.value
                .filter((item) => item.input.eventId === eventId)
                .map(
                  (item) => item.input.rawText || 'Photo or voice observation',
                ),
            );
          else
            setError(
              'Locally pending observations could not be loaded. Retry to review them.',
            );
          if (saved.status === 'fulfilled' && saved.value.ok) {
            const scoped = saved.value.data.filter(
              (item) => item.eventId === eventId,
            );
            setItems(scoped);
            const ids = scoped.flatMap((item) => item.attachmentIds);
            if (ids.length && supabase) {
              const media = await supabase
                .from('attachments')
                .select('*')
                .in('id', ids);
              if (!active) return;
              if (media.error)
                setError(
                  'Observation media could not be loaded. Retry when connected.',
                );
              else
                setAttachments(
                  (media.data as AttachmentRow[]).map(mapAttachment),
                );
            } else setAttachments([]);
          } else
            setError(
              'Synced observations could not be loaded. Locally pending captures remain available below.',
            );
        })
        .catch(() => {
          if (active)
            setError(
              'Observations could not be loaded. Your captures remain saved; retry when connected.',
            );
        });
      return () => {
        active = false;
      };
      // Retry restarts the focus request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId, retry]),
  );
  async function open(url: string) {
    try {
      if (!/^https?:\/\//.test(url)) return;
      await Linking.openURL(url);
    } catch {
      setError('Unable to open the saved URL.');
    }
  }
  return (
    <View style={{ gap: 8 }}>
      {error ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry observations</ButtonText>
          </Button>
        </>
      ) : null}
      {items.length || pending.length ? (
        <Disclosure
          title={`Event observations (${items.length + pending.length})`}
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
        >
          {pending.map((text, index) => (
            <Text key={index}>{text} · Saved locally, pending sync</Text>
          ))}
          {items.map((item) => (
            <View key={item.id} style={{ gap: 8 }}>
              {item.rawText ? <Text>{item.rawText}</Text> : null}
              {item.savedUrl ? (
                <Button
                  tone="secondary"
                  onPress={() => void open(item.savedUrl!)}
                >
                  <ButtonText>Open observation URL</ButtonText>
                </Button>
              ) : null}
              {attachments
                .filter((media) => item.attachmentIds.includes(media.id))
                .map((attachment) => (
                  <SavedAttachmentPreview
                    key={attachment.id}
                    attachment={attachment}
                  />
                ))}
            </View>
          ))}
        </Disclosure>
      ) : (
        <Text style={{ color: tokens.colors.muted }}>
          Use Quick Add for text, photos or voice observations.
        </Text>
      )}
    </View>
  );
}
