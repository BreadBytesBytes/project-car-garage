import {
  eventTypeLabels,
  type EventTemplate,
  type EventType,
  type Uuid,
  type Vehicle,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  DateField,
  Disclosure,
  EmptyState,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseEventService } from '../../services/events';
import { SupabaseVehicleService } from '../../services/vehicles';

export default function NewEventScreen() {
  const params = useLocalSearchParams<{ vehicleId?: string }>();
  const router = useRouter();
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);
  const [templates, setTemplates] = useState<readonly EventTemplate[]>([]);
  const [vehicleId, setVehicleId] = useState(params.vehicleId ?? '');
  const [name, setName] = useState('');
  const [eventOn, setEventOn] = useState('');
  const [type, setType] = useState<EventType>('track_day');
  const [templateId, setTemplateId] = useState<Uuid | null>(null);
  const [venue, setVenue] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const creationId = useRef<Uuid | null>(null);
  const scroll = useRef<ScrollView | null>(null);
  const revealedError = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase) {
        setError('Events are unavailable.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      await Promise.all([
        new SupabaseVehicleService(supabase).listVehicles(),
        new SupabaseEventService(supabase).listTemplates(),
      ])
        .then(([vehicleResult, templateResult]) => {
          if (!active) return;
          if (!vehicleResult.ok) setError(vehicleResult.error.message);
          else if (!templateResult.ok) setError(templateResult.error.message);
          else {
            setVehicles(vehicleResult.data);
            setTemplates(templateResult.data);
            setVehicleId(
              params.vehicleId ??
                (vehicleResult.data.length === 1
                  ? vehicleResult.data[0].id
                  : ''),
            );
            setTemplateId(
              templateResult.data.find(
                (entry) => entry.eventType === 'track_day',
              )?.id ?? null,
            );
          }
        })
        .catch(() => {
          if (active)
            setError(
              'Unable to load the Event form. Check your connection and retry.',
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    })();
    return () => {
      active = false;
    };
  }, [params.vehicleId, retry]);
  function chooseType(value: EventType) {
    setType(value);
    setTemplateId(
      templates.find((entry) => entry.eventType === value)?.id ??
        templates.find((entry) => entry.eventType === null)?.id ??
        null,
    );
  }
  async function save() {
    if (saving) return;
    if (!supabase) {
      setError('Events are unavailable. Check your connection and retry.');
      return;
    }
    if (!vehicleId) {
      setError('Choose a Vehicle.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (!creationId.current) creationId.current = Crypto.randomUUID() as Uuid;
      const result = await new SupabaseEventService(supabase).createEvent({
        id: creationId.current,
        vehicleId: vehicleId as Uuid,
        name,
        type,
        eventOn,
        templateId,
        venue,
        url,
        notes,
      });
      if (!mounted.current) return;
      if (!result.ok) {
        if (['venue', 'url', 'notes'].includes(result.error.field ?? ''))
          setShowDetails(true);
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/events/[eventId]',
        params: { eventId: result.data.event.id },
      });
    } catch {
      if (mounted.current)
        setError(
          'Unable to confirm the save. Your entries are still here; reconnect and retry unchanged.',
        );
    } finally {
      if (mounted.current) setSaving(false);
    }
  }
  const availableTemplates = templates.filter(
    (entry) => entry.eventType === null || entry.eventType === type,
  );
  return (
    <FormScrollView
      ref={scroll}
      contentContainerStyle={styles.content}
      onContentSizeChange={() => {
        if (revealedError.current === error) return;
        revealedError.current = error;
        if (error) scroll.current?.scrollToEnd({ animated: true });
      }}
    >
      <Text style={styles.heading}>Create Event</Text>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading Event form" />
      ) : null}
      {error && vehicles.length === 0 ? (
        <Text accessibilityRole="alert">{error}</Text>
      ) : null}
      {!loading && vehicles.length === 0 ? (
        <>
          <EmptyState
            title="Choose a Vehicle first"
            body="Add a Vehicle to organize its Event preparation."
          />
          <Button tone="secondary" onPress={() => router.push('/vehicles/new')}>
            <ButtonText>Add Vehicle</ButtonText>
          </Button>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry loading</ButtonText>
          </Button>
        </>
      ) : null}
      {!loading && vehicles.length > 0 ? (
        <>
          <Text>Vehicle</Text>
          <View style={styles.choices}>
            {vehicles.map((vehicle) => (
              <Button
                key={vehicle.id}
                tone="selection"
                disabled={saving}
                accessibilityState={{ selected: vehicleId === vehicle.id }}
                onPress={() => setVehicleId(vehicle.id)}
              >
                <ButtonText>
                  {vehicle.nickname ||
                    `${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                </ButtonText>
              </Button>
            ))}
          </View>
          <Text>Event name</Text>
          <TextInput
            accessibilityLabel="Event name"
            value={name}
            onChangeText={setName}
            editable={!saving}
            maxLength={200}
            style={styles.input}
          />
          <DateField
            label="Event date"
            value={eventOn}
            onChange={setEventOn}
            disabled={saving}
          />
          <Text>Type</Text>
          <View style={styles.choices}>
            {(Object.keys(eventTypeLabels) as EventType[]).map((value) => (
              <Button
                key={value}
                tone="selection"
                disabled={saving}
                accessibilityState={{ selected: type === value }}
                onPress={() => chooseType(value)}
              >
                <ButtonText>{eventTypeLabels[value]}</ButtonText>
              </Button>
            ))}
          </View>
          <Disclosure
            title="Template and details (optional)"
            expanded={showDetails}
            onToggle={() => setShowDetails(!showDetails)}
          >
            <Text>Preparation template</Text>
            {availableTemplates.map((template) => (
              <Button
                key={template.id}
                tone="selection"
                disabled={saving}
                accessibilityState={{ selected: templateId === template.id }}
                onPress={() => setTemplateId(template.id)}
              >
                <ButtonText>
                  {template.name} · v{template.version}
                </ButtonText>
              </Button>
            ))}
            <Button
              tone="selection"
              disabled={saving}
              accessibilityState={{ selected: templateId === null }}
              onPress={() => setTemplateId(null)}
            >
              <ButtonText>Blank checklist</ButtonText>
            </Button>
            <Text>Venue</Text>
            <TextInput
              accessibilityLabel="Event venue"
              value={venue}
              onChangeText={setVenue}
              editable={!saving}
              maxLength={200}
              style={styles.input}
            />
            <Text>Event URL</Text>
            <TextInput
              accessibilityLabel="Event URL"
              value={url}
              onChangeText={setUrl}
              editable={!saving}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={styles.input}
            />
            <Text>Notes</Text>
            <TextInput
              accessibilityLabel="Event notes"
              value={notes}
              onChangeText={setNotes}
              editable={!saving}
              multiline
              maxLength={10000}
              style={styles.input}
            />
          </Disclosure>
          <Text style={styles.body}>
            Template:{' '}
            {templates.find((entry) => entry.id === templateId)?.name ??
              'Blank checklist'}
            . Review and edit its checklist after saving.
          </Text>
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <Button tone="primary" disabled={saving} onPress={() => void save()}>
            <ButtonText>{saving ? 'Saving…' : 'Create Event'}</ButtonText>
          </Button>
        </>
      ) : null}
    </FormScrollView>
  );
}
const styles = StyleSheet.create({
  content: { padding: tokens.spacing.md, gap: 12, paddingBottom: 48 },
  heading: { fontSize: 26, fontWeight: '700', color: tokens.colors.text },
  body: { fontSize: 15, color: tokens.colors.muted },
  error: { color: tokens.colors.danger, fontSize: 16 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: tokens.colors.text,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
