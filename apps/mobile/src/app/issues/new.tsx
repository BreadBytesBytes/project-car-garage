import type {
  InboxItem,
  IssueSeverity,
  Uuid,
  Vehicle,
} from '@project-car-garage/domain';
import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabaseInboxService } from '../../services/inbox';
import { SupabaseIssueService } from '../../services/issues';
import { SupabaseVehicleService } from '../../services/vehicles';

const severities: readonly Readonly<{
  value: IssueSeverity;
  label: string;
}>[] = [
  { value: 'unassessed', label: 'Not assessed' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'safety_critical', label: 'Safety critical' },
];

function localDate() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function NewIssueScreen() {
  const params = useLocalSearchParams<{
    inboxItemId?: string;
    vehicleId?: string;
  }>();
  const router = useRouter();
  const [componentArea, setComponentArea] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [observedDate, setObservedDate] = useState(localDate);
  const [observedMileage, setObservedMileage] = useState('');
  const [saving, setSaving] = useState(false);
  const [severity, setSeverity] = useState<IssueSeverity>('unassessed');
  const [sourceCapture, setSourceCapture] = useState<InboxItem | null>(null);
  const [title, setTitle] = useState('');
  const [vehicleId, setVehicleId] = useState(params.vehicleId ?? '');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);

  useEffect(() => {
    void (async () => {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }
      try {
        const [vehicleResult, inboxResult] = await Promise.all([
          new SupabaseVehicleService(supabase).listVehicles(),
          params.inboxItemId
            ? new SupabaseInboxService(supabase).list(true)
            : Promise.resolve(null),
        ]);
        if (!vehicleResult.ok) {
          setError(vehicleResult.error.message);
          return;
        }
        setVehicles(vehicleResult.data);
        if (!params.vehicleId && vehicleResult.data.length === 1) {
          setVehicleId(vehicleResult.data[0].id);
        }
        if (params.inboxItemId && inboxResult) {
          if (!inboxResult.ok) {
            setError(inboxResult.error.message);
            return;
          }
          const capture = inboxResult.data.find(
            (item) => item.id === params.inboxItemId,
          );
          if (!capture) {
            setError('Inbox capture not found.');
            return;
          }
          setSourceCapture(capture);
          if (capture.vehicleId) setVehicleId(capture.vehicleId);
          if (capture.rawText) {
            setTitle(capture.rawText.slice(0, 200));
            if (capture.rawText.length > 200) setDescription(capture.rawText);
          }
        }
      } catch {
        setError('Unable to prepare the Issue form. Try again.');
      } finally {
        setLoading(false);
      }
    })();
  }, [params.inboxItemId, params.vehicleId]);

  async function save() {
    if (!supabase) return;
    if (!vehicleId) {
      setError('Choose the Vehicle where you observed this Issue.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const result = await new SupabaseIssueService(supabase).createIssue({
        vehicleId: vehicleId as Uuid,
        title,
        description: description || undefined,
        severity,
        observedDate,
        observedMileage: observedMileage ? Number(observedMileage) : undefined,
        componentArea: componentArea || undefined,
        sourceInboxItemId: params.inboxItemId as Uuid | undefined,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/issues/[issueId]',
        params: { issueId: result.data.id },
      });
    } catch {
      setError('Unable to create the Issue. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <ActivityIndicator accessibilityLabel="Loading Issue form" size="large" />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={styles.container}
    >
      <Text style={styles.title}>Record an observation</Text>
      <Text style={styles.body}>
        Describe what you observed. Do not assume a diagnosis or cause.
      </Text>
      {sourceCapture ? (
        <View style={styles.sourceCard}>
          <Text style={styles.label}>Original Inbox capture</Text>
          <Text style={styles.body}>
            {sourceCapture.rawText || sourceCapture.savedUrl || 'Media capture'}
          </Text>
          <Text style={styles.helper}>
            The original capture and attachments will remain preserved.
          </Text>
        </View>
      ) : null}
      <Text style={styles.label}>Vehicle</Text>
      {vehicles.length === 0 ? (
        <View style={styles.sourceCard}>
          <Text style={styles.body}>
            Add a Vehicle before recording an Issue.
          </Text>
          <Button
            onPress={() => router.replace('/vehicles/new')}
            style={styles.option}
          >
            <ButtonText style={styles.optionText}>Add vehicle</ButtonText>
          </Button>
        </View>
      ) : null}
      <View style={styles.options}>
        {vehicles.map((vehicle) => (
          <Button
            accessibilityLabel={`Choose ${vehicle.nickname || `${vehicle.year} ${vehicle.make} ${vehicle.model}`}`}
            key={vehicle.id}
            onPress={() => setVehicleId(vehicle.id)}
            style={
              vehicleId === vehicle.id ? styles.selectedOption : styles.option
            }
          >
            <ButtonText style={styles.optionText}>
              {vehicle.nickname ||
                `${vehicle.year} ${vehicle.make} ${vehicle.model}`}
            </ButtonText>
          </Button>
        ))}
      </View>
      <Text style={styles.label}>Observation title</Text>
      <TextInput
        accessibilityLabel="Issue title"
        maxLength={200}
        onChangeText={setTitle}
        placeholder="Passenger rear wheel making noise"
        style={styles.input}
        value={title}
      />
      <Text style={styles.label}>Details (optional)</Text>
      <TextInput
        accessibilityLabel="Issue details"
        maxLength={10000}
        multiline
        onChangeText={setDescription}
        style={[styles.input, styles.multiline]}
        value={description}
      />
      <Text style={styles.label}>Severity</Text>
      <View style={styles.options}>
        {severities.map((option) => (
          <Button
            accessibilityLabel={`Set severity ${option.label}`}
            key={option.value}
            onPress={() => setSeverity(option.value)}
            style={
              severity === option.value ? styles.selectedOption : styles.option
            }
          >
            <ButtonText style={styles.optionText}>{option.label}</ButtonText>
          </Button>
        ))}
      </View>
      <Text style={styles.label}>Observed date</Text>
      <TextInput
        accessibilityLabel="Issue observed date"
        onChangeText={setObservedDate}
        placeholder="YYYY-MM-DD"
        style={styles.input}
        value={observedDate}
      />
      <Text style={styles.label}>Observed mileage (optional)</Text>
      <TextInput
        accessibilityLabel="Issue observed mileage"
        keyboardType="number-pad"
        onChangeText={setObservedMileage}
        style={styles.input}
        value={observedMileage}
      />
      <Text style={styles.label}>Component area (optional)</Text>
      <TextInput
        accessibilityLabel="Issue component area"
        maxLength={100}
        onChangeText={setComponentArea}
        placeholder="Rear suspension"
        style={styles.input}
        value={componentArea}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        accessibilityLabel="Create Issue"
        disabled={saving}
        onPress={() => void save()}
        style={styles.saveButton}
      >
        {saving ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <ButtonText style={styles.saveText}>Create Issue</ButtonText>
        )}
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { color: tokens.colors.muted, fontSize: 15, lineHeight: 22 },
  container: { backgroundColor: tokens.colors.background, flex: 1 },
  content: {
    alignSelf: 'center',
    gap: 12,
    maxWidth: 720,
    padding: 20,
    width: '100%',
  },
  error: { color: '#b91c1c', fontSize: 15 },
  helper: { color: tokens.colors.muted, fontSize: 13 },
  input: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    color: tokens.colors.text,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 14,
  },
  label: { color: tokens.colors.text, fontSize: 15, fontWeight: '700' },
  multiline: { minHeight: 110, paddingVertical: 12, textAlignVertical: 'top' },
  option: {
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    padding: 11,
  },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optionText: { color: tokens.colors.text, fontWeight: '600' },
  saveButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    minHeight: 48,
    padding: 14,
  },
  saveText: { color: '#ffffff', fontWeight: '700' },
  selectedOption: {
    backgroundColor: '#dbeafe',
    borderColor: tokens.colors.accent,
    borderRadius: tokens.radius,
    borderWidth: 2,
    minHeight: 44,
    padding: 10,
  },
  sourceCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    gap: 6,
    padding: 14,
  },
  title: { color: tokens.colors.text, fontSize: 26, fontWeight: '700' },
});
