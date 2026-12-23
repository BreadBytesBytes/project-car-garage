import type { Attachment } from '@project-car-garage/domain';
import { Button, ButtonText, FormScrollView } from '@project-car-garage/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { SavedAttachmentPreview } from '../components/SavedAttachmentPreview';
import { supabase } from '../lib/supabase';
import { SupabaseAssistanceService } from '../services/assistance';

export default function VoiceNotesScreen() {
  const [items, setItems] = useState<readonly Attachment[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const generation = useRef(0),
    pending = useRef(false);
  const load = useCallback(
    async (append = false) => {
      if (!supabase || pending.current) return;
      pending.current = true;
      setBusy(true);
      setError(null);
      const current = generation.current;
      try {
        const cursor = append ? items.at(-1) : undefined;
        const result = await new SupabaseAssistanceService(supabase).voices(
          cursor ? { createdAt: cursor.createdAt, id: cursor.id } : undefined,
        );
        if (current !== generation.current) return;
        setItems((previous) =>
          append
            ? [
                ...previous,
                ...result.items.filter(
                  (v) => !previous.some((p) => p.id === v.id),
                ),
              ]
            : result.items,
        );
        setMore(result.hasMore);
      } catch {
        if (current === generation.current)
          setError('Voice notes could not be loaded. Retry when connected.');
      } finally {
        if (current === generation.current) {
          pending.current = false;
          setBusy(false);
        }
      }
    },
    [items],
  );
  useFocusEffect(
    useCallback(() => {
      const current = ++generation.current;
      pending.current = false;
      setSelected(null);
      void load();
      return () => {
        generation.current = current + 1;
      };
      // Only focus changes restart this request; pagination uses the current list.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '700' }}>Voice notes</Text>
      <Text>
        Saved recordings remain usable without AI. Open a recording to play it,
        request transcription or edit its transcript.
      </Text>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      <Button tone="secondary" disabled={busy} onPress={() => void load()}>
        <ButtonText>
          {busy ? 'Loading voice notes...' : 'Refresh voice notes'}
        </ButtonText>
      </Button>
      {!busy && !error && !items.length ? (
        <Text>
          No uploaded voice notes yet. Record in Quick Add; pending uploads
          remain on that device.
        </Text>
      ) : null}
      {items.map((a) => (
        <View key={a.id} style={{ gap: 12 }}>
          <Button
            tone="secondary"
            accessibilityState={{ expanded: selected === a.id }}
            onPress={() => setSelected(selected === a.id ? null : a.id)}
          >
            <ButtonText>
              Voice note: {new Date(a.createdAt).toLocaleString()} (
              {a.entityType.replaceAll('_', ' ')})
            </ButtonText>
          </Button>
          {selected === a.id ? <SavedAttachmentPreview attachment={a} /> : null}
        </View>
      ))}
      {more ? (
        <Button
          tone="secondary"
          disabled={busy}
          onPress={() => void load(true)}
        >
          <ButtonText>Load older voice notes</ButtonText>
        </Button>
      ) : null}
    </FormScrollView>
  );
}
