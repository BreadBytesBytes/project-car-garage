import {
  describeMaintenanceSchedule,
  inspectionOutcomeLabels,
  type MaintenanceInspectionOutcome,
  type MaintenanceStatusItem,
  type Uuid,
  type Vehicle,
  type VehiclePartDetail,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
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
import { SupabasePartService } from '../../../services/parts';
import { SupabaseVehicleService } from '../../../services/vehicles';

export default function CompleteMaintenanceScreen() {
  const { vehicleId, instanceId } = useLocalSearchParams<{
    vehicleId: string;
    instanceId: string;
  }>();
  const router = useRouter();
  const [item, setItem] = useState<MaintenanceStatusItem | null>(null);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [parts, setParts] = useState<readonly VehiclePartDetail[]>([]);
  const [partIds, setPartIds] = useState<readonly Uuid[]>([]);
  const [showParts, setShowParts] = useState(false);
  const [mileage, setMileage] = useState('');
  const [notes, setNotes] = useState('');
  const [outcome, setOutcome] = useState<MaintenanceInspectionOutcome | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const completionId = useRef<Uuid | null>(null);
  // Keep the draft when returning from a native interruption such as Control Center.
  const loadedInstance = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (loadedInstance.current === instanceId) return;
      setLoading(true);
      setItem(null);
      setError(null);
      if (!supabase || !vehicleId || !instanceId) {
        setLoading(false);
        setError('Maintenance completion is unavailable.');
        return;
      }
      void Promise.all([
        new SupabaseMaintenanceService(supabase).getMaintenanceStatus(
          vehicleId as Uuid,
        ),
        new SupabaseVehicleService(supabase).getVehicle(vehicleId as Uuid),
        new SupabasePartService(supabase).listVehicleParts({
          vehicleId: vehicleId as Uuid,
        }),
      ])
        .then(([status, vehicleResult, partResult]) => {
          if (!active) return;
          if (!status.ok) setError(status.error.message);
          else if (!vehicleResult.ok) setError(vehicleResult.error.message);
          else if (!partResult.ok) setError(partResult.error.message);
          else {
            const selected = status.data.find(
              (entry) =>
                entry.instance.id === instanceId &&
                entry.assessment.status !== 'not_applicable',
            );
            if (!selected || !vehicleResult.data) {
              setError(
                'Maintenance changed. Go back and reload before completing it.',
              );
              return;
            }
            setItem(selected);
            setVehicle(vehicleResult.data);
            setParts(
              partResult.data.filter(
                (part) => part.vehiclePart.status === 'owned',
              ),
            );
            setMileage(String(vehicleResult.data.currentMileage));
            setNotes('');
            setOutcome(null);
            setPartIds([]);
            setShowParts(false);
            completionId.current = Crypto.randomUUID() as Uuid;
            loadedInstance.current = instanceId;
          }
        })
        .catch(() => {
          if (active)
            setError(
              'Unable to load maintenance. Check your connection and retry.',
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // Retry must recreate the focus callback after a failed initial load.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [vehicleId, instanceId, retry]),
  );

  async function complete() {
    if (!supabase || !item || !vehicle || !completionId.current || saving)
      return;
    if (!mileage.trim()) {
      setError('Enter the completion mileage.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await new SupabaseMaintenanceService(
        supabase,
      ).completeMaintenance(item.instance.id, {
        completionId: completionId.current,
        mileage: Number(mileage),
        mileageUnit: vehicle.mileageUnit,
        inspectionOutcome: outcome,
        installedVehiclePartIds: partIds,
        notes,
      });
      if (!result.ok) {
        setError(
          result.error.code === 'CONFLICT'
            ? 'Maintenance or Vehicle mileage changed. Go back and reload. If an earlier save succeeded, its Work Record is in Vehicle History.'
            : result.error.message,
        );
        return;
      }
      router.replace({
        pathname: '/work-records/[workRecordId]',
        params: { workRecordId: result.data.record.id },
      });
    } catch {
      setError(
        'Unable to confirm completion. Your entries are still here; reconnect and retry without changing them.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormScrollView contentContainerStyle={styles.content}>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading maintenance completion" />
      ) : null}
      {!loading && !item ? (
        <Button onPress={() => setRetry(retry + 1)} tone="secondary">
          <ButtonText>Retry loading</ButtonText>
        </Button>
      ) : null}
      {item && vehicle ? (
        <>
          <Text style={styles.heading}>{item.rule.title}</Text>
          <Text style={styles.body}>
            {describeMaintenanceSchedule(item.instance.ruleSnapshot.schedule)}
          </Text>
          <Text style={styles.body}>
            Save only after doing the work. This creates a Work Record and
            starts the next maintenance instance. An internet connection is
            required.
          </Text>
          <Text style={styles.body}>
            Completion mileage ({vehicle.mileageUnit})
          </Text>
          <TextInput
            accessibilityLabel="Completion mileage"
            value={mileage}
            onChangeText={setMileage}
            editable={!saving}
            keyboardType="number-pad"
            style={styles.input}
          />
          {item.rule.kind === 'inspection' ? (
            <View style={styles.group}>
              <Text style={styles.body}>Inspection outcome (required)</Text>
              {(
                Object.keys(
                  inspectionOutcomeLabels,
                ) as MaintenanceInspectionOutcome[]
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
              {outcome === 'needs_attention' ? (
                <Text style={styles.body}>
                  The inspection will be recorded as completed; its attention
                  signal remains. You can review it as an Issue from
                  Maintenance.
                </Text>
              ) : null}
            </View>
          ) : null}
          <Text style={styles.body}>
            Work notes and consumables used (optional)
          </Text>
          <TextInput
            accessibilityLabel="Completion notes and consumables"
            value={notes}
            onChangeText={setNotes}
            editable={!saving}
            multiline
            maxLength={10000}
            style={styles.input}
            placeholder="What was done? Include any supplies and quantities used."
          />
          {parts.length ? (
            <>
              <Button
                disabled={saving}
                accessibilityState={{ expanded: showParts }}
                onPress={() => setShowParts(!showParts)}
                tone="secondary"
              >
                <ButtonText>
                  Installed Parts (optional)
                  {partIds.length ? ` · ${partIds.length} selected` : ''}
                </ButtonText>
              </Button>
              {showParts ? (
                <View style={styles.group}>
                  <Text style={styles.body}>
                    Select only Parts installed during this work. Selected Parts
                    change from Owned to Installed when you save.
                  </Text>
                  {parts.map(({ part, vehiclePart }) => (
                    <Button
                      key={vehiclePart.id}
                      disabled={saving}
                      accessibilityLabel={`Install ${part.name}`}
                      accessibilityState={{
                        selected: partIds.includes(vehiclePart.id),
                      }}
                      onPress={() =>
                        setPartIds((ids) =>
                          ids.includes(vehiclePart.id)
                            ? ids.filter((id) => id !== vehiclePart.id)
                            : [...ids, vehiclePart.id],
                        )
                      }
                      tone="selection"
                    >
                      <ButtonText>{part.name}</ButtonText>
                    </Button>
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
          <Button
            disabled={saving || (item.rule.kind === 'inspection' && !outcome)}
            accessibilityLabel="Save maintenance completion"
            onPress={() => void complete()}
            tone="primary"
          >
            <ButtonText>
              {saving ? 'Saving…' : 'Save maintenance completion'}
            </ButtonText>
          </Button>
        </>
      ) : null}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: tokens.spacing.md, gap: 12, paddingBottom: 48 },
  group: { gap: 12 },
  heading: { color: tokens.colors.text, fontSize: 24, fontWeight: '700' },
  body: { color: tokens.colors.muted, fontSize: 16, lineHeight: 23 },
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
