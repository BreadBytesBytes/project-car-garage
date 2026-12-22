import {
  describeMaintenanceSchedule,
  groupMaintenanceStatusItems,
  inspectionOutcomeLabels,
  type MaintenanceInspectionOutcome,
  type MaintenanceStatusItem,
  type Uuid,
  type Vehicle,
  type VehicleComponent,
  type KnowledgeMaintenanceTemplate,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  Disclosure,
  FormScrollView,
  tokens,
  EvidenceSummary,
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
import { supabase } from '../../../lib/supabase';
import { SupabaseMaintenanceService } from '../../../services/maintenanceRules';
import { SupabaseVehicleService } from '../../../services/vehicles';
import { SupabaseKnowledgeService } from '../../../services/knowledge';

export default function MaintenanceScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId: string }>();
  const router = useRouter();
  const [items, setItems] = useState<readonly MaintenanceStatusItem[]>([]);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [components, setComponents] = useState<readonly VehicleComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [whyId, setWhyId] = useState<Uuid | null>(null);
  const [lookAhead, setLookAhead] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'service' | 'inspection'>('service');
  const [templates, setTemplates] = useState<
    readonly KnowledgeMaintenanceTemplate[]
  >([]);
  const [selectedTemplate, setSelectedTemplate] =
    useState<KnowledgeMaintenanceTemplate | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [creationId, setCreationId] = useState<Uuid | null>(null);
  const [inspection, setInspection] = useState<MaintenanceStatusItem | null>(
    null,
  );
  const [observationId, setObservationId] = useState<Uuid | null>(null);
  const [outcome, setOutcome] = useState<MaintenanceInspectionOutcome | null>(
    null,
  );
  const [notes, setNotes] = useState('');
  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    if (!supabase || !vehicleId) {
      setLoading(false);
      setError('Maintenance is unavailable.');
      return;
    }
    setLoading(true);
    setError(null);
    setItems([]);
    try {
      const client = new SupabaseVehicleService(supabase);
      const [status, vehicleResult, configuration] = await Promise.all([
        new SupabaseMaintenanceService(supabase).getMaintenanceStatus(
          vehicleId as Uuid,
          lookAhead ? { days: 7, mileage: 100, events: 1 } : undefined,
        ),
        client.getVehicle(vehicleId as Uuid),
        client.getVehicleConfiguration(vehicleId as Uuid),
      ]);
      if (version !== loadVersion.current) return;
      if (!status.ok) setError(status.error.message);
      else if (!vehicleResult.ok) setError(vehicleResult.error.message);
      else if (!vehicleResult.data) setError('Vehicle not found.');
      else if (!configuration.ok) setError(configuration.error.message);
      else {
        setItems(status.data);
        setVehicle(vehicleResult.data);
        setComponents(configuration.data.components);
      }
    } catch {
      if (version === loadVersion.current)
        setError(
          'Unable to load maintenance. Check your connection and retry.',
        );
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [vehicleId, lookAhead]);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        loadVersion.current++;
      };
    }, [load]),
  );
  async function beginRoutine() {
    setAdding(true);
    setTitle('');
    setKind('service');
    setError(null);
    setSelectedTemplate(null);
    setTemplates([]);
    setTemplateError(null);
    setShowTemplates(false);
    setCreationId(Crypto.randomUUID() as Uuid);
    if (!supabase) return;
    const version = loadVersion.current;
    try {
      const result = await new SupabaseKnowledgeService(
        supabase,
      ).getMaintenanceTemplates(vehicleId as Uuid);
      if (version !== loadVersion.current) return;
      if (result.ok) setTemplates(result.data);
      else
        setTemplateError(
          'Source templates could not load. You can still add an owner-custom routine.',
        );
    } catch {
      if (version === loadVersion.current)
        setTemplateError(
          'Source templates could not load. You can still add an owner-custom routine.',
        );
    }
  }
  async function createRoutine() {
    if (!supabase || saving || !creationId) return;
    setSaving(true);
    setError(null);
    try {
      let selected = selectedTemplate;
      if (selected) {
        const current = await new SupabaseKnowledgeService(
          supabase,
        ).getMaintenanceTemplates(vehicleId as Uuid);
        if (
          !current.ok ||
          !current.data.some((template) => template.id === selected!.id)
        ) {
          setError(
            'Template or Vehicle configuration changed. Reload before choosing this source.',
          );
          return;
        }
        selected = current.data.find(
          (template) => template.id === selected!.id,
        )!;
      }
      const source = selected?.claim.sources.find(
        (citation) => citation.stance === 'supports',
      );
      if (selected && !source) {
        setError(
          'This template has no supporting source. Reload before saving.',
        );
        return;
      }
      const result = await new SupabaseMaintenanceService(supabase).createRule(
        vehicleId as Uuid,
        {
          title,
          requestId: creationId,
          kind,
          origin: selected
            ? source?.type === 'oem'
              ? 'manufacturer'
              : 'motorsport'
            : 'user_custom',
          source: source
            ? {
                label: source.title,
                version: `${source.version} · claim v${selected!.claim.version}`,
                url: source.url,
              }
            : { label: 'Owner custom routine', version: '1', url: null },
          ...(selected?.componentId
            ? { componentId: selected.componentId }
            : {}),
          schedule: { mode: 'manual' },
        },
      );
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setAdding(false);
      setTitle('');
      await load();
    } catch {
      setError(
        'Unable to save the routine. Your entry is still here; retry after checking your connection.',
      );
    } finally {
      setSaving(false);
    }
  }
  async function saveObservation() {
    if (!supabase || !inspection || !observationId || !outcome || saving)
      return;
    setSaving(true);
    setError(null);
    try {
      const result = await new SupabaseMaintenanceService(
        supabase,
      ).recordInspectionObservation(
        inspection.instance.id,
        observationId,
        outcome,
        notes,
      );
      if (!result.ok) {
        setError(
          result.error.code === 'CONFLICT'
            ? 'Maintenance changed. Cancel and reload before recording another observation.'
            : result.error.message,
        );
        return;
      }
      setInspection(null);
      setObservationId(null);
      setOutcome(null);
      setNotes('');
      await load();
    } catch {
      setError(
        'Unable to save the observation. Your entry is still here; check your connection and retry.',
      );
    } finally {
      setSaving(false);
    }
  }
  async function openSource(url: string) {
    try {
      if (!/^https?:\/\//.test(url)) throw new Error('Unsupported URL');
      await Linking.openURL(url);
    } catch {
      setError('Unable to open this source. Try again.');
    }
  }
  const inspectionForm = inspection ? (
    <View style={styles.card}>
      <Text style={styles.title}>
        Inspection observation: {inspection.rule.title}
      </Text>
      <Text style={styles.body}>
        Record only what you observed. This leaves the maintenance schedule
        unchanged.
      </Text>
      {(
        Object.keys(inspectionOutcomeLabels) as MaintenanceInspectionOutcome[]
      ).map((value) => (
        <Button
          key={value}
          disabled={saving}
          accessibilityState={{ selected: outcome === value }}
          onPress={() => setOutcome(value)}
          tone="selection"
        >
          <ButtonText>{inspectionOutcomeLabels[value]}</ButtonText>
        </Button>
      ))}
      <TextInput
        accessibilityLabel="Inspection observation notes"
        editable={!saving}
        value={notes}
        onChangeText={setNotes}
        multiline
        maxLength={10000}
        placeholder="What did you observe?"
        style={styles.input}
      />
      <Button
        disabled={saving || !outcome}
        onPress={() => void saveObservation()}
        tone="primary"
      >
        <ButtonText>Save inspection observation</ButtonText>
      </Button>
      <Button
        disabled={saving}
        onPress={() => {
          setInspection(null);
          setObservationId(null);
        }}
        tone="secondary"
      >
        <ButtonText>Cancel</ButtonText>
      </Button>
    </View>
  ) : null;
  return (
    <FormScrollView contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Maintenance</Text>
      <Text style={styles.body}>
        {vehicle
          ? vehicle.nickname ||
            `${vehicle.year} ${vehicle.make} ${vehicle.model}`
          : ''}
      </Text>
      <Text style={styles.body}>
        Unknown history is not overdue. Inspection observations do not complete
        maintenance or reset an interval.
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading maintenance" />
      ) : null}
      <Disclosure
        title="Maintenance options"
        expanded={showOptions || !!error}
        onToggle={() => setShowOptions(!showOptions)}
      >
        <Button
          disabled={saving || adding || !!inspection}
          onPress={() => void load()}
          tone="secondary"
        >
          <ButtonText>Reload maintenance</ButtonText>
        </Button>
        <Button
          disabled={saving || adding || !!inspection}
          accessibilityState={{ selected: lookAhead }}
          onPress={() => setLookAhead((value) => !value)}
          tone="selection"
        >
          <ButtonText>
            Show upcoming within 7 days, 100 mi/km, or 1 Event
          </ButtonText>
        </Button>
        <Text style={styles.body}>
          The mileage window uses each routine’s unit. This changes the view
          only; it does not change service intervals.
        </Text>
        <Button
          disabled={saving || adding || !!inspection}
          onPress={() =>
            router.push({
              pathname: '/vehicles/[vehicleId]/maintenance-baseline',
              params: { vehicleId },
            })
          }
          tone="secondary"
        >
          <ButtonText>Baseline, previous service & intervals</ButtonText>
        </Button>
      </Disclosure>
      {!adding && !inspection ? (
        <Button
          disabled={saving || loading}
          onPress={() => void beginRoutine()}
          tone="secondary"
        >
          <ButtonText>+ Add manual routine</ButtonText>
        </Button>
      ) : null}
      {adding ? (
        <View style={styles.card}>
          <Text style={styles.title}>Add a manual routine</Text>
          <Text style={styles.body}>
            Choose Service or Inspection. Set any confirmed recurring interval
            in Baseline after saving.
          </Text>
          {templateError ? (
            <Text accessibilityRole="alert" style={styles.body}>
              {templateError}
            </Text>
          ) : null}
          {templates.length ? (
            <Disclosure
              title="Use a reviewed source template (optional)"
              expanded={showTemplates}
              onToggle={() => setShowTemplates(!showTemplates)}
            >
              {templates.map((template) => (
                <Button
                  key={template.id}
                  tone="selection"
                  disabled={saving}
                  accessibilityState={{
                    selected: template.id === selectedTemplate?.id,
                  }}
                  onPress={() => {
                    setSelectedTemplate(template);
                    setTitle(template.title);
                    setKind(template.kind);
                  }}
                >
                  <ButtonText>{template.title}</ButtonText>
                </Button>
              ))}
              <Button
                tone="secondary"
                disabled={saving}
                onPress={() => setSelectedTemplate(null)}
              >
                <ButtonText>Use my own source</ButtonText>
              </Button>
            </Disclosure>
          ) : null}
          {selectedTemplate ? (
            <View style={{ gap: 8 }}>
              <EvidenceSummary
                evidence={selectedTemplate.claim.evidence}
                applicability={selectedTemplate.match.level}
              />
              <Text style={styles.body}>
                Manual schedule. No service history, recurring interval or Event
                blocker is assumed. Creating the routine requires Save.
              </Text>
              <Button
                tone="secondary"
                onPress={() =>
                  router.push({
                    pathname: '/knowledge/[claimId]',
                    params: { claimId: selectedTemplate.claim.id, vehicleId },
                  })
                }
              >
                <ButtonText>Review template source</ButtonText>
              </Button>
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="Routine name"
            editable={!saving}
            value={title}
            onChangeText={setTitle}
            maxLength={200}
            style={styles.input}
          />
          {(['service', 'inspection'] as const).map((value) => (
            <Button
              key={value}
              disabled={saving}
              accessibilityState={{ selected: kind === value }}
              onPress={() => setKind(value)}
              tone="selection"
            >
              <ButtonText>
                {value === 'service' ? 'Service' : 'Inspection'}
              </ButtonText>
            </Button>
          ))}
          <Button
            disabled={saving}
            onPress={() => void createRoutine()}
            tone="primary"
          >
            <ButtonText>Save routine</ButtonText>
          </Button>
          <Button
            disabled={saving}
            onPress={() => setAdding(false)}
            tone="secondary"
          >
            <ButtonText>Cancel</ButtonText>
          </Button>
        </View>
      ) : null}
      {inspection &&
      !items.some((item) => item.instance.id === inspection.instance.id)
        ? inspectionForm
        : null}
      {!loading && items.length === 0 ? (
        <Text style={styles.body}>No maintenance routines recorded yet.</Text>
      ) : null}
      {groupMaintenanceStatusItems(items).map((group) => (
        <View key={group.status} style={styles.group}>
          <Text style={styles.title}>
            {group.label} ({group.items.length})
          </Text>
          {group.items.map((item) => {
            const snapshot = item.instance.ruleSnapshot;
            const last = item.instance.lastService;
            const observation = item.latestInspection;
            const component = components.find(
              (candidate) => candidate.id === item.rule.componentId,
            );
            return (
              <View key={item.instance.id} style={styles.card}>
                <Text style={styles.title}>{item.rule.title}</Text>
                <Text style={styles.body}>
                  {item.rule.kind === 'inspection' ? 'Inspection' : 'Service'} ·{' '}
                  {group.label}
                </Text>
                <Text style={styles.body}>
                  {describeMaintenanceSchedule(snapshot.schedule)}
                </Text>
                {observation ? (
                  <Text style={styles.body}>
                    Latest inspection:{' '}
                    {inspectionOutcomeLabels[observation.outcome]} ·{' '}
                    {observation.observedOn}
                    {observation.notes ? ` · ${observation.notes}` : ''}
                  </Text>
                ) : null}
                <Button
                  accessibilityLabel={`Why ${item.rule.title}`}
                  accessibilityState={{ expanded: whyId === item.instance.id }}
                  onPress={() =>
                    setWhyId(
                      whyId === item.instance.id ? null : item.instance.id,
                    )
                  }
                  tone="secondary"
                >
                  <ButtonText>Why?</ButtonText>
                </Button>
                {whyId === item.instance.id ? (
                  <View style={styles.group}>
                    <Text style={styles.body}>
                      Last recorded service:{' '}
                      {last.completedOn ?? 'date unknown'} ·{' '}
                      {last.mileage === null
                        ? 'mileage unknown'
                        : `${last.mileage} ${last.mileageUnit}`}
                    </Text>
                    {last.notes ? (
                      <Text style={styles.body}>
                        Service note: {last.notes}
                      </Text>
                    ) : null}
                    <Text style={styles.body}>
                      Schedule: {describeMaintenanceSchedule(snapshot.schedule)}
                    </Text>
                    <Text style={styles.body}>
                      Original recommendation:{' '}
                      {describeMaintenanceSchedule(snapshot.sourceSchedule)}
                    </Text>
                    <Text style={styles.body}>
                      Source: {snapshot.source.label} ·{' '}
                      {snapshot.source.version} ·{' '}
                      {snapshot.origin.replaceAll('_', ' ')} · Rule version{' '}
                      {snapshot.version}
                    </Text>
                    <Text style={styles.body}>
                      Applies to:{' '}
                      {item.rule.componentId === null
                        ? 'Whole Vehicle'
                        : component
                          ? [
                              component.componentType,
                              component.manufacturer,
                              component.family,
                              component.model,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Specific component; details unavailable'}
                    </Text>
                    {item.assessment.reasons.map((reason, index) => (
                      <Text key={index} style={styles.body}>
                        {reason}
                      </Text>
                    ))}
                    {snapshot.source.url ? (
                      <Button
                        onPress={() => void openSource(snapshot.source.url!)}
                        tone="secondary"
                      >
                        <ButtonText>Open source</ButtonText>
                      </Button>
                    ) : null}
                  </View>
                ) : null}
                {inspection?.instance.id === item.instance.id
                  ? inspectionForm
                  : null}
                <View style={styles.actionRow}>
                  {item.assessment.status !== 'not_applicable' ? (
                    <Button
                      disabled={saving || adding || !!inspection}
                      accessibilityLabel={`Complete ${item.rule.title}`}
                      style={styles.cardAction}
                      onPress={() =>
                        router.push({
                          pathname:
                            '/vehicles/[vehicleId]/maintenance-complete',
                          params: { vehicleId, instanceId: item.instance.id },
                        })
                      }
                      tone="secondary"
                    >
                      <ButtonText>Complete maintenance</ButtonText>
                    </Button>
                  ) : null}
                  {item.rule.kind === 'inspection' &&
                  item.assessment.status !== 'not_applicable' ? (
                    <Button
                      disabled={saving || adding || !!inspection}
                      style={styles.cardAction}
                      onPress={() => {
                        setInspection(item);
                        setObservationId(Crypto.randomUUID() as Uuid);
                        setOutcome(null);
                        setNotes('');
                        setError(null);
                      }}
                      tone="secondary"
                    >
                      <ButtonText>Record inspection observation</ButtonText>
                    </Button>
                  ) : null}
                  {observation?.outcome === 'needs_attention' ? (
                    <Button
                      disabled={saving || adding || !!inspection}
                      style={styles.cardAction}
                      onPress={() =>
                        router.push({
                          pathname: '/issues/new',
                          params: {
                            vehicleId,
                            inspectionObservationId: observation.id,
                          },
                        })
                      }
                      tone="secondary"
                    >
                      <ButtonText>Review observation as an Issue</ButtonText>
                    </Button>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </FormScrollView>
  );
}
const styles = StyleSheet.create({
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cardAction: { flexGrow: 1, flexBasis: 140 },
  content: { padding: tokens.spacing.md, gap: 12, paddingBottom: 48 },
  group: { gap: 12 },
  heading: { color: tokens.colors.text, fontSize: 24, fontWeight: '700' },
  title: { color: tokens.colors.text, fontSize: 18, fontWeight: '700' },
  body: { color: tokens.colors.muted, fontSize: 16, lineHeight: 23 },
  card: {
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radius,
    padding: tokens.spacing.md,
    gap: 12,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: tokens.colors.text,
  },
  error: { color: '#b91c1c', fontSize: 16 },
});
