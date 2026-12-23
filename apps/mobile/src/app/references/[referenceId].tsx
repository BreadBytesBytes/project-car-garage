import type { PrivateReference, Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, FormScrollView } from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseReferenceService } from '../../services/references';
import SourceAssistance from '../../components/SourceAssistance';
export default function ReferenceDetailScreen() {
  const { referenceId } = useLocalSearchParams<{ referenceId: string }>();
  const router = useRouter();
  const [reference, setReference] = useState<PrivateReference | null>(null),
    [error, setError] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const active = useRef(false);
  const generation = useRef(0);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      generation.current++;
      active.current = true;
      setReference(null);
      setLoading(true);
      setError(null);
      setBusy(false);
      if (!supabase) {
        setError('References are unavailable.');
        setLoading(false);
        return;
      }
      void new SupabaseReferenceService(supabase)
        .get(referenceId as Uuid)
        .then((result) => {
          if (!current) return;
          if (result.ok) setReference(result.data);
          else setError(result.error.message);
        })
        .catch(() => {
          if (current)
            setError('Reference could not be loaded. Retry when connected.');
        })
        .finally(() => {
          if (current) setLoading(false);
        });
      return () => {
        current = false;
        active.current = false;
        generation.current++;
      };
      // Retry restarts this focus request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [referenceId, retry]),
  );
  async function archive() {
    if (!supabase || !reference || busy) return;
    setBusy(true);
    setError(null);
    const currentGeneration = generation.current;
    try {
      const result = await new SupabaseReferenceService(supabase).archive(
        reference.id,
        !reference.archivedAt,
      );
      if (!active.current || currentGeneration !== generation.current) return;
      if (result.ok) setReference(result.data);
      else setError(result.error.message);
    } catch {
      if (active.current && currentGeneration === generation.current)
        setError('Archive state could not be confirmed. Reload and retry.');
    } finally {
      if (active.current && currentGeneration === generation.current)
        setBusy(false);
    }
  }
  async function open() {
    if (!reference?.url) return;
    try {
      await Linking.openURL(reference.url);
    } catch {
      if (active.current) setError('Unable to open the saved URL.');
    }
  }
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
    >
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading reference" />
      ) : null}
      {error ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => setRetry(retry + 1)}
          >
            <ButtonText>Reload reference</ButtonText>
          </Button>
        </>
      ) : null}
      {reference ? (
        <>
          <Text style={{ fontSize: 26, fontWeight: '700' }}>
            {reference.title}
          </Text>
          <Text>
            Private · Unverified · {reference.kind}
            {reference.archivedAt ? ' · Archived' : ''}
          </Text>
          <Text>
            This is your saved research, not reviewed Product Knowledge or proof
            of a fault.
          </Text>
          {reference.url ? (
            <Button tone="secondary" onPress={() => void open()}>
              <ButtonText>Open original URL</ButtonText>
            </Button>
          ) : null}
          {reference.notes ? <Text>{reference.notes}</Text> : null}
          {reference.notes && reference.url && !reference.archivedAt ? (
            <SourceAssistance
              key={`${reference.id}:${reference.revision}`}
              targetId={reference.id}
              kind="reference"
            />
          ) : null}
          {reference.sourceInboxItemId ? (
            <Button
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/inbox',
                  params: { inboxItemId: reference.sourceInboxItemId! },
                })
              }
            >
              <ButtonText>Original capture and attachments</ButtonText>
            </Button>
          ) : null}
          {reference.taskId ? (
            <Button
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/tasks/[taskId]',
                  params: { taskId: reference.taskId! },
                })
              }
            >
              <ButtonText>Linked Task</ButtonText>
            </Button>
          ) : null}
          {reference.vehicleId ? (
            <Button
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/vehicles/[vehicleId]',
                  params: { vehicleId: reference.vehicleId! },
                })
              }
            >
              <ButtonText>Linked Vehicle</ButtonText>
            </Button>
          ) : null}
          {!reference.archivedAt ? (
            <Button
              tone="secondary"
              disabled={busy}
              onPress={() =>
                router.push({
                  pathname: '/references/new',
                  params: { referenceId: reference.id },
                })
              }
            >
              <ButtonText>Edit reference</ButtonText>
            </Button>
          ) : null}
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => void archive()}
          >
            <ButtonText>
              {reference.archivedAt ? 'Restore reference' : 'Archive reference'}
            </ButtonText>
          </Button>
        </>
      ) : null}
    </FormScrollView>
  );
}
