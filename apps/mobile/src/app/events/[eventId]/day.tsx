import { type EventDetail, type Uuid } from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  DateField,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../../../lib/supabase';
import { SupabaseEventService } from '../../../services/events';
import EventCaptures from '../../../components/EventCaptures';

export default function EventDayScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [completing, setCompleting] = useState(false);
  const [occurredOn, setOccurredOn] = useState('');
  const [motorsport, setMotorsport] = useState(false);
  const [notes, setNotes] = useState('');
  const completionId = useRef<Uuid | null>(null);
  const editing = useRef(false);
  const loaded = useRef<string | null>(null);
  const current = useRef(eventId);
  useEffect(() => {
    current.current = eventId;
  }, [eventId]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (loaded.current === eventId && editing.current) return;
      if (loaded.current !== eventId) {
        setDetail(null);
        setCompleting(false);
        setNotes('');
        editing.current = false;
        completionId.current = null;
      }
      setLoading(true);
      setError(null);
      setBusy(false);
      if (!supabase) {
        setError('Events are unavailable.');
        setLoading(false);
        return;
      }
      void new SupabaseEventService(supabase)
        .getEvent(eventId as Uuid)
        .then((result) => {
          if (!active) return;
          if (!result.ok) setError(result.error.message);
          else {
            setDetail(result.data);
            loaded.current = eventId;
            setOccurredOn(result.data.event.eventOn);
            setMotorsport(
              !['show_meet', 'other'].includes(result.data.event.type),
            );
          }
        })
        .catch(() => {
          if (active)
            setError(
              'Unable to load Event Day. Check your connection and retry.',
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // Retry intentionally restarts the focus request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId, retry]),
  );
  async function toggle(id: Uuid, status: 'pending' | 'completed') {
    if (!supabase || !detail || busy || detail.event.id !== eventId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await new SupabaseEventService(
        supabase,
      ).setChecklistStatus(detail.event.id, id, detail.event.revision, status);
      if (!mounted.current || current.current !== eventId) return;
      if (result.ok) setDetail(result.data);
      else setError(result.error.message);
    } catch {
      if (!mounted.current || current.current !== eventId) return;
      setError(
        'Unable to confirm the change. Reload to check its saved status.',
      );
    } finally {
      if (mounted.current && current.current === eventId) setBusy(false);
    }
  }
  async function complete() {
    if (!supabase || !detail || busy || detail.event.id !== eventId) return;
    setBusy(true);
    setError(null);
    try {
      completionId.current ??= Crypto.randomUUID() as Uuid;
      const result = await new SupabaseEventService(supabase).completeEvent(
        detail.event.id,
        {
          completionId: completionId.current,
          revision: detail.event.revision,
          occurredOn,
          motorsport,
          notes,
        },
      );
      if (!mounted.current || current.current !== eventId) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setDetail(result.data);
      setCompleting(false);
      editing.current = false;
    } catch {
      if (!mounted.current || current.current !== eventId) return;
      setError(
        'Unable to confirm completion. Your entries remain here; reconnect and retry unchanged.',
      );
    } finally {
      if (mounted.current && current.current === eventId) setBusy(false);
    }
  }
  async function openUrl(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      setError('Unable to open the Event URL.');
    }
  }
  const event = detail?.event;
  return (
    <FormScrollView contentContainerStyle={styles.content}>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading Event Day" />
      ) : null}
      {error && !completing ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {!loading && !detail ? (
        <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
          <ButtonText>Retry</ButtonText>
        </Button>
      ) : null}
      {detail && event ? (
        <>
          <Text style={styles.heading}>{event.name}</Text>
          <Text>
            {event.eventOn} · {event.status}
          </Text>
          {event.url ? (
            <Button tone="secondary" onPress={() => void openUrl(event.url!)}>
              <ButtonText>Open Event URL</ButtonText>
            </Button>
          ) : null}
          <Button
            tone="primary"
            disabled={busy || completing}
            onPress={() =>
              router.push({
                pathname: '/quick-add',
                params: { eventId: event.id, vehicleId: event.vehicleId },
              })
            }
          >
            <ButtonText>Quick Add observation</ButtonText>
          </Button>
          {detail.usage ? (
            <View style={styles.row}>
              <Text accessibilityLiveRegion="polite">
                Completed: {detail.usage.occurredOn}.{' '}
                {detail.usage.motorsport
                  ? 'One motorsport Event recorded.'
                  : 'Attendance recorded without a motorsport count.'}
              </Text>
              {detail.usage.notes ? <Text>{detail.usage.notes}</Text> : null}
            </View>
          ) : null}
          {!completing ? (
            <>
              <Text style={styles.title}>
                {event.status === 'completed'
                  ? 'After the Event'
                  : 'Event Day checklist'}
              </Text>
              {detail.items
                .filter(
                  (item) =>
                    item.source !== 'task' &&
                    (event.status === 'completed'
                      ? item.phase === 'post_event'
                      : item.phase !== 'post_event'),
                )
                .map((item) => (
                  <Button
                    key={item.id}
                    tone="selection"
                    accessibilityRole="checkbox"
                    accessibilityLabel={`${item.status === 'completed' ? 'Undo' : 'Complete'} ${item.title}`}
                    accessibilityState={{
                      checked: item.status === 'completed',
                      selected: item.status === 'completed',
                    }}
                    disabled={busy || event.status === 'canceled'}
                    onPress={() =>
                      void toggle(
                        item.id,
                        item.status === 'completed' ? 'pending' : 'completed',
                      )
                    }
                  >
                    <ButtonText>{item.title}</ButtonText>
                  </Button>
                ))}
              {detail.items
                .filter((item) => item.source === 'task' && item.isBlocker)
                .map((item) => (
                  <View key={item.id} style={styles.row}>
                    <Text>
                      {item.title} ·{' '}
                      {detail.tasks.find(
                        (task) => task.id === item.sourceEntityId,
                      )?.status ?? 'Task unavailable'}
                    </Text>
                    <Button
                      tone="secondary"
                      onPress={() =>
                        router.push({
                          pathname: '/tasks/[taskId]',
                          params: { taskId: item.sourceEntityId! },
                        })
                      }
                    >
                      <ButtonText>Review confirmed Task</ButtonText>
                    </Button>
                  </View>
                ))}
              {event.status === 'planned' ? (
                <Button
                  tone="secondary"
                  disabled={busy}
                  onPress={() => {
                    setCompleting(true);
                    editing.current = true;
                  }}
                >
                  <ButtonText>Complete Event</ButtonText>
                </Button>
              ) : null}
              <EventCaptures eventId={event.id} />
            </>
          ) : (
            <View style={styles.row}>
              <Text style={styles.title}>Record the completed Event</Text>
              <DateField
                label="Actual Event date"
                value={occurredOn}
                onChange={setOccurredOn}
                disabled={busy}
              />
              {event.type !== 'show_meet' ? (
                <Button
                  tone="selection"
                  accessibilityState={{ selected: motorsport }}
                  disabled={busy}
                  onPress={() => setMotorsport(!motorsport)}
                >
                  <ButtonText>
                    Record actual motorsport participation
                  </ButtonText>
                </Button>
              ) : null}
              <Text>
                {motorsport
                  ? 'Adds one motorsport Event to usage history.'
                  : 'Records attendance without increasing motorsport usage.'}{' '}
                Tasks and maintenance remain separate work.
              </Text>
              <TextInput
                accessibilityLabel="Event completion notes"
                value={notes}
                onChangeText={setNotes}
                multiline
                editable={!busy}
                maxLength={10000}
                placeholder="Observations (optional)"
                style={styles.input}
              />
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <Button
                tone="primary"
                disabled={busy}
                onPress={() => void complete()}
              >
                <ButtonText>
                  {busy ? 'Saving…' : 'Save Event completion'}
                </ButtonText>
              </Button>
              <Button
                tone="secondary"
                disabled={busy}
                onPress={() => {
                  setCompleting(false);
                  editing.current = false;
                  setError(null);
                }}
              >
                <ButtonText>Cancel completion</ButtonText>
              </Button>
            </View>
          )}
          <Button
            tone="secondary"
            disabled={busy || completing}
            onPress={() => setRetry(retry + 1)}
          >
            <ButtonText>Reload Event Day</ButtonText>
          </Button>
        </>
      ) : null}
    </FormScrollView>
  );
}
const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  row: { gap: 10 },
  heading: { fontSize: 26, fontWeight: '700', color: tokens.colors.text },
  title: { fontSize: 20, fontWeight: '600', color: tokens.colors.text },
  error: { color: tokens.colors.danger },
  input: {
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    padding: 12,
    minHeight: 80,
    fontSize: 16,
  },
});
