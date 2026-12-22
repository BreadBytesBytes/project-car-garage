import {
  eventPhaseLabels,
  eventTypeLabels,
  type EventDetail,
  type EventFields,
  type EventPhase,
  type EventType,
  type SaveEventChecklistInput,
  type ServiceResult,
  type Uuid,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  DateField,
  Disclosure,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseEventService } from '../../services/events';
import EventPreparationSection from '../../components/EventPreparationSection';
import CalendarActions from '../../components/CalendarActions';

export default function EventDetailScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const [showTasks, setShowTasks] = useState(false);
  const [fields, setFields] = useState<EventFields | null>(null);
  const [item, setItem] = useState<SaveEventChecklistInput | null>(null);
  const editing = useRef(false);
  const loaded = useRef<string | null>(null);
  const currentEvent = useRef(eventId);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      currentEvent.current = eventId;
      if (loaded.current === eventId && editing.current) return;
      setLoading(true);
      setBusy(false);
      setError(null);
      setDetail(null);
      setFields(null);
      setItem(null);
      editing.current = false;
      if (!supabase) {
        setLoading(false);
        setError('Events are unavailable.');
        return;
      }
      void new SupabaseEventService(supabase)
        .getEvent(eventId as Uuid)
        .then((result) => {
          if (!active) return;
          if (result.ok) {
            setDetail(result.data);
            loaded.current = eventId;
          } else setError(result.error.message);
        })
        .catch(() => {
          if (active)
            setError('Unable to load Event. Check your connection and retry.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // Retry recreates the focus callback after a failed load.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId, retry]),
  );
  async function run(
    action: (
      client: SupabaseEventService,
    ) => Promise<ServiceResult<EventDetail>>,
    closeEditor = false,
  ) {
    if (!supabase || busy) return;
    const requestedEvent = eventId;
    setBusy(true);
    setError(null);
    try {
      const result = await action(new SupabaseEventService(supabase));
      if (currentEvent.current !== requestedEvent) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setDetail(result.data);
      if (closeEditor) {
        setFields(null);
        setItem(null);
        editing.current = false;
      }
    } catch {
      if (currentEvent.current === requestedEvent)
        setError(
          'Unable to confirm the save. Your entry is still here; reconnect and retry unchanged.',
        );
    } finally {
      if (currentEvent.current === requestedEvent) setBusy(false);
    }
  }
  function cancelEdit() {
    setFields(null);
    setItem(null);
    editing.current = false;
    setError(null);
  }
  async function openUrl(url: string) {
    try {
      if (!/^https?:\/\//.test(url)) throw new Error('Unsupported URL');
      await Linking.openURL(url);
    } catch {
      setError('Unable to open the Event URL. Try again.');
    }
  }
  const event = detail?.event;
  const canEdit = event?.status === 'planned' && !fields && !item;
  const blockers =
    detail?.items.filter(
      (entry) => entry.source === 'task' && entry.isBlocker,
    ) ?? [];
  const blockedIds = blockers.map((entry) => entry.sourceEntityId);
  return (
    <FormScrollView contentContainerStyle={styles.content}>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading Event" />
      ) : null}
      {!loading && !detail ? (
        <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
          <ButtonText>Retry</ButtonText>
        </Button>
      ) : null}
      {detail && event ? (
        <>
          <Text style={styles.heading}>{event.name}</Text>
          <Button
            tone="secondary"
            disabled={busy || !!fields || !!item}
            onPress={() =>
              router.push({
                pathname: '/events/[eventId]/day',
                params: { eventId: event.id },
              })
            }
          >
            <ButtonText>
              {event.status === 'completed'
                ? 'Completed Event and observations'
                : 'Open Event Day'}
            </ButtonText>
          </Button>
          <Text style={styles.body}>
            {event.eventOn} · {eventTypeLabels[event.type]} · {event.status}
          </Text>
          {event.venue ? <Text>{event.venue}</Text> : null}
          <CalendarActions
            disabled={busy || !!fields || !!item}
            source={{
              kind: 'event',
              id: event.id,
              title: event.name,
              on: event.eventOn,
              url: event.url,
              venue: event.venue,
              notes: event.notes,
            }}
          />
          {event.url ? (
            <Button
              tone="secondary"
              disabled={busy}
              onPress={() => void openUrl(event.url!)}
            >
              <ButtonText>Open Event URL</ButtonText>
            </Button>
          ) : null}
          <Button
            tone="secondary"
            disabled={busy || !!fields || !!item}
            onPress={() =>
              router.push({
                pathname: '/quick-add',
                params: { vehicleId: event.vehicleId, eventId: event.id },
              })
            }
          >
            <ButtonText>Quick Add Event note</ButtonText>
          </Button>
          {!fields && !item ? (
            <EventPreparationSection
              eventId={event.id}
              revision={event.revision}
              disabled={busy}
            />
          ) : null}
          {fields ? (
            <View style={styles.card}>
              <Text style={styles.title}>Edit Event</Text>
              <Field
                label="Event name"
                value={fields.name}
                onChange={(name) => setFields({ ...fields, name })}
                disabled={busy}
              />
              <DateField
                label="Event date"
                value={fields.eventOn}
                onChange={(eventOn) => setFields({ ...fields, eventOn })}
                disabled={busy}
              />
              <Text style={styles.body}>
                Changing the date reschedules pending items. Completed and
                skipped items keep their dates. Changing the type keeps your
                existing checklist.
              </Text>
              <View style={styles.choices}>
                {(Object.keys(eventTypeLabels) as EventType[]).map((type) => (
                  <Button
                    key={type}
                    tone="selection"
                    disabled={busy}
                    accessibilityState={{ selected: fields.type === type }}
                    onPress={() => setFields({ ...fields, type })}
                  >
                    <ButtonText>{eventTypeLabels[type]}</ButtonText>
                  </Button>
                ))}
              </View>
              <Field
                label="Event venue"
                value={fields.venue ?? ''}
                onChange={(venue) => setFields({ ...fields, venue })}
                disabled={busy}
              />
              <Field
                label="Event URL"
                value={fields.url ?? ''}
                onChange={(url) => setFields({ ...fields, url })}
                disabled={busy}
              />
              <Field
                label="Event notes"
                value={fields.notes ?? ''}
                onChange={(notes) => setFields({ ...fields, notes })}
                disabled={busy}
                multiline
              />
              <Button
                tone="primary"
                disabled={busy}
                onPress={() =>
                  void run(
                    (client) =>
                      client.updateEvent(event.id, event.revision, fields),
                    true,
                  )
                }
              >
                <ButtonText>Save Event</ButtonText>
              </Button>
              <Button tone="secondary" disabled={busy} onPress={cancelEdit}>
                <ButtonText>Cancel edit</ButtonText>
              </Button>
            </View>
          ) : (
            <Disclosure
              title="Event details"
              expanded={showDetails}
              onToggle={() => setShowDetails(!showDetails)}
            >
              {event.notes ? <Text>{event.notes}</Text> : null}
              <Text>
                Template:{' '}
                {event.templateSnapshot
                  ? `${event.templateSnapshot.name} · v${event.templateSnapshot.version}`
                  : 'Blank checklist'}
              </Text>
              {canEdit ? (
                <Button
                  tone="secondary"
                  disabled={busy}
                  onPress={() => {
                    setFields({
                      name: event.name,
                      type: event.type,
                      eventOn: event.eventOn,
                      venue: event.venue ?? '',
                      url: event.url ?? '',
                      notes: event.notes ?? '',
                    });
                    editing.current = true;
                  }}
                >
                  <ButtonText>Edit Event</ButtonText>
                </Button>
              ) : null}
              {event.status !== 'completed' ? (
                <Button
                  tone={event.status === 'canceled' ? 'secondary' : 'danger'}
                  disabled={busy || !!item}
                  onPress={() =>
                    void run((client) =>
                      client.setCanceled(event.id, event.status !== 'canceled'),
                    )
                  }
                >
                  <ButtonText>
                    {event.status === 'canceled'
                      ? 'Restore planned Event'
                      : 'Cancel Event'}
                  </ButtonText>
                </Button>
              ) : null}
            </Disclosure>
          )}
          <Text style={styles.title}>Preparation checklist</Text>
          <Text style={styles.body}>
            Timing is an editable planning default. Follow the organizer and
            confirmed technical sources for requirements.
          </Text>
          {canEdit ? (
            <Button
              tone="secondary"
              disabled={busy}
              onPress={() => {
                setItem({
                  id: Crypto.randomUUID() as Uuid,
                  title: '',
                  phase: 'prepare_now',
                  status: 'pending',
                });
                editing.current = true;
              }}
            >
              <ButtonText>+ Add checklist item</ButtonText>
            </Button>
          ) : null}
          {item ? (
            <View style={styles.card}>
              <Field
                label="Checklist title"
                value={item.title}
                onChange={(title) => setItem({ ...item, title })}
                disabled={busy}
              />
              <Text>Timing</Text>
              <View style={styles.choices}>
                {(Object.keys(eventPhaseLabels) as EventPhase[]).map(
                  (phase) => (
                    <Button
                      key={phase}
                      tone="selection"
                      disabled={busy}
                      accessibilityState={{ selected: item.phase === phase }}
                      onPress={() => setItem({ ...item, phase })}
                    >
                      <ButtonText>{eventPhaseLabels[phase]}</ButtonText>
                    </Button>
                  ),
                )}
              </View>
              <Text>Status</Text>
              <View style={styles.choices}>
                {(['pending', 'completed', 'skipped'] as const).map(
                  (status) => (
                    <Button
                      key={status}
                      tone="selection"
                      disabled={busy}
                      accessibilityState={{ selected: item.status === status }}
                      onPress={() => setItem({ ...item, status })}
                    >
                      <ButtonText>{status}</ButtonText>
                    </Button>
                  ),
                )}
              </View>
              <Button
                tone="primary"
                disabled={busy}
                onPress={() =>
                  void run(
                    (client) =>
                      client.saveChecklistItem(event.id, event.revision, item),
                    true,
                  )
                }
              >
                <ButtonText>Save checklist item</ButtonText>
              </Button>
              <Button tone="secondary" disabled={busy} onPress={cancelEdit}>
                <ButtonText>Cancel edit</ButtonText>
              </Button>
            </View>
          ) : null}
          {(Object.keys(eventPhaseLabels) as EventPhase[]).map((phase) => {
            const items = detail.items.filter(
              (entry) => entry.source !== 'task' && entry.targetPhase === phase,
            );
            return items.length ? (
              <View key={phase} style={styles.group}>
                <Text style={styles.title}>{eventPhaseLabels[phase]}</Text>
                {items.map((entry) => (
                  <View key={entry.id} style={styles.card}>
                    <Text>{entry.title}</Text>
                    {!fields &&
                    !item &&
                    (event.status === 'planned' ||
                      (event.status === 'completed' &&
                        entry.phase === 'post_event')) ? (
                      <Button
                        tone="selection"
                        disabled={busy}
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${entry.status === 'completed' ? 'Undo' : 'Complete'} ${entry.title}`}
                        accessibilityState={{
                          checked: entry.status === 'completed',
                          selected: entry.status === 'completed',
                        }}
                        onPress={() =>
                          void run((client) =>
                            client.setChecklistStatus(
                              event.id,
                              entry.id,
                              event.revision,
                              entry.status === 'completed'
                                ? 'pending'
                                : 'completed',
                            ),
                          )
                        }
                      >
                        <ButtonText>
                          {entry.status === 'completed'
                            ? 'Completed'
                            : 'Mark complete'}
                        </ButtonText>
                      </Button>
                    ) : null}
                    <Text style={styles.body}>
                      {entry.targetOn} · {entry.status} ·{' '}
                      {entry.source === 'template' ? 'Template' : 'Owner item'}
                    </Text>
                    {canEdit ? (
                      <Button
                        tone="secondary"
                        disabled={busy}
                        accessibilityLabel={`Edit ${entry.title}`}
                        onPress={() => {
                          setItem({
                            id: entry.id,
                            title: entry.title,
                            phase: entry.phase,
                            status: entry.status,
                          });
                          editing.current = true;
                        }}
                      >
                        <ButtonText>Edit item</ButtonText>
                      </Button>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null;
          })}
          {detail.items.filter((entry) => entry.source !== 'task').length ===
          0 ? (
            <Text style={styles.body}>
              Add a checklist item to start preparing.
            </Text>
          ) : null}
          <Text style={styles.title}>
            User-confirmed Task blockers ({blockers.length})
          </Text>
          <Text style={styles.body}>
            Only Tasks you explicitly confirm appear here. Task completion stays
            in Work.
          </Text>
          {blockers.map((entry) => {
            const task = detail.tasks.find(
              (task) => task.id === entry.sourceEntityId,
            );
            return (
              <View key={entry.id} style={styles.card}>
                <Text>
                  {task?.title ?? entry.title} ·{' '}
                  {task?.status ?? 'Task unavailable'}
                </Text>
                {task ? (
                  <Button
                    tone="secondary"
                    disabled={busy || !!fields || !!item}
                    onPress={() =>
                      router.push({
                        pathname: '/tasks/[taskId]',
                        params: { taskId: task.id },
                      })
                    }
                  >
                    <ButtonText>View Task</ButtonText>
                  </Button>
                ) : null}
                {canEdit ? (
                  <Button
                    tone="secondary"
                    disabled={busy}
                    onPress={() =>
                      void run((client) =>
                        client.setBlocker(
                          event.id,
                          entry.sourceEntityId!,
                          false,
                        ),
                      )
                    }
                  >
                    <ButtonText>Remove blocker confirmation</ButtonText>
                  </Button>
                ) : null}
              </View>
            );
          })}
          {canEdit ? (
            <Disclosure
              title="Choose Task blockers"
              expanded={showTasks}
              onToggle={() => setShowTasks(!showTasks)}
            >
              {detail.tasks
                .filter(
                  (task) =>
                    !blockedIds.includes(task.id) &&
                    !['completed', 'canceled'].includes(task.status),
                )
                .map((task) => (
                  <Button
                    key={task.id}
                    tone="secondary"
                    disabled={busy}
                    accessibilityLabel={`Confirm blocker ${task.title}`}
                    onPress={() =>
                      void run((client) =>
                        client.setBlocker(event.id, task.id, true),
                      )
                    }
                  >
                    <ButtonText>Confirm blocker: {task.title}</ButtonText>
                  </Button>
                ))}
              {detail.tasks.filter(
                (task) => !['completed', 'canceled'].includes(task.status),
              ).length === 0 ? (
                <Text>
                  No open Tasks. Create a Task in Work before choosing it as a
                  blocker.
                </Text>
              ) : null}
            </Disclosure>
          ) : null}
          <Button
            tone="secondary"
            disabled={busy || !!fields || !!item}
            onPress={() => setRetry(retry + 1)}
          >
            <ButtonText>Reload Event</ButtonText>
          </Button>
        </>
      ) : null}
    </FormScrollView>
  );
}
function Field({
  label,
  value,
  onChange,
  disabled,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  disabled: boolean;
  multiline?: boolean;
}) {
  return (
    <>
      <Text>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        editable={!disabled}
        multiline={multiline}
        autoCapitalize="none"
        style={styles.input}
      />
    </>
  );
}
const styles = StyleSheet.create({
  content: { padding: tokens.spacing.md, gap: 12, paddingBottom: 48 },
  group: { gap: 10 },
  heading: { fontSize: 26, fontWeight: '700', color: tokens.colors.text },
  title: { fontSize: 18, fontWeight: '600', color: tokens.colors.text },
  body: { fontSize: 15, color: tokens.colors.muted, lineHeight: 22 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: tokens.colors.text,
  },
  card: {
    padding: tokens.spacing.md,
    gap: 10,
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radius,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
