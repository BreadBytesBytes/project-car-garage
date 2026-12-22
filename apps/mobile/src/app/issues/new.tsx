import type {
  InboxItem,
  MaintenanceInspectionObservation,
  IssueSeverity,
  Uuid,
  Vehicle,
} from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  Disclosure,
  tokens,
} from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../../lib/supabase';
import { SupabaseInboxService } from '../../services/inbox';
import { SupabaseIssueService } from '../../services/issues';
import { SupabaseVehicleService } from '../../services/vehicles';
import { SupabaseMaintenanceService } from '../../services/maintenanceRules';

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
    inspectionObservationId?: string;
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
  const [sourceInspection, setSourceInspection] =
    useState<MaintenanceInspectionObservation | null>(null);
  const [title, setTitle] = useState('');
  const [vehicleId, setVehicleId] = useState(params.vehicleId ?? '');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }
      try {
        if (params.inboxItemId && params.inspectionObservationId) {
          setError('Choose a single source for this Issue.');
          return;
        }
        const [vehicleResult, inboxResult, inspectionResult] =
          await Promise.all([
            new SupabaseVehicleService(supabase).listVehicles(),
            params.inboxItemId
              ? new SupabaseInboxService(supabase).list(true)
              : Promise.resolve(null),
            params.inspectionObservationId
              ? new SupabaseMaintenanceService(
                  supabase,
                ).getInspectionObservation(
                  params.inspectionObservationId as Uuid,
                )
              : Promise.resolve(null),
          ]);
        if (!active) return;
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
          setShowDetails(true);
          if (capture.vehicleId) setVehicleId(capture.vehicleId);
          if (capture.rawText) {
            setTitle(capture.rawText.slice(0, 200));
            if (capture.rawText.length > 200) setDescription(capture.rawText);
          }
        }
        if (inspectionResult) {
          if (!inspectionResult.ok) {
            setError(inspectionResult.error.message);
            return;
          }
          const observation = inspectionResult.data;
          if (observation.outcome !== 'needs_attention') {
            setError(
              'This inspection does not have a Needs Attention observation.',
            );
            return;
          }
          setSourceInspection(observation);
          setShowDetails(true);
          setVehicleId(observation.vehicleId);
          setTitle(`${observation.ruleTitle}: needs attention`.slice(0, 200));
          setDescription(observation.notes ?? '');
          setObservedDate(observation.observedOn);
          const vehicle = vehicleResult.data.find(
            (candidate) => candidate.id === observation.vehicleId,
          );
          if (vehicle?.mileageUnit === observation.mileageUnit)
            setObservedMileage(String(observation.mileage));
        }
      } catch {
        if (active) setError('Unable to prepare the Issue form. Try again.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [params.inboxItemId, params.vehicleId, params.inspectionObservationId]);

  async function save() {
    if (!supabase) return;
    if (
      params.inspectionObservationId &&
      (sourceInspection?.id !== params.inspectionObservationId ||
        params.inboxItemId)
    ) {
      setError('Reload the inspection observation before saving.');
      return;
    }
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
    <FormScrollView
      contentContainerStyle={styles.content}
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
      {sourceInspection ? (
        <View style={styles.sourceCard}>
          <Text style={styles.label}>Inspection observation</Text>
          <Text style={styles.body}>
            {sourceInspection.ruleTitle}: Needs Attention
          </Text>
          <Text style={styles.helper}>
            Review and edit the observation below. An Issue is created only when
            you save.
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
            tone="secondary"
          >
            <ButtonText>Add vehicle</ButtonText>
          </Button>
        </View>
      ) : null}
      <View style={styles.options}>
        {vehicles.map((vehicle) => (
          <Button
            accessibilityLabel={`Choose ${vehicle.nickname || `${vehicle.year} ${vehicle.make} ${vehicle.model}`}`}
            key={vehicle.id}
            disabled={
              !!sourceInspection && vehicle.id !== sourceInspection.vehicleId
            }
            onPress={() => setVehicleId(vehicle.id)}
            tone="selection"
            accessibilityState={{ selected: vehicleId === vehicle.id }}
          >
            <ButtonText>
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
            tone="selection"
            accessibilityState={{ selected: severity === option.value }}
          >
            <ButtonText>{option.label}</ButtonText>
          </Button>
        ))}
      </View>
      <Disclosure
        title="Observation details (optional)"
        expanded={showDetails || !!error}
        onToggle={() => setShowDetails(!showDetails)}
      >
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
      </Disclosure>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        accessibilityLabel="Create Issue"
        disabled={saving}
        onPress={() => void save()}
        tone="primary"
      >
        {saving ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <ButtonText>Create Issue</ButtonText>
        )}
      </Button>
    </FormScrollView>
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
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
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
