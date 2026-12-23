import {
  resolveKnowledgeApplicability,
  type KnowledgeClaim,
  type KnowledgeContext,
  type Uuid,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  EvidenceSummary,
  Disclosure,
  FormScrollView,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseKnowledgeService } from '../../services/knowledge';
import { SupabaseVehicleService } from '../../services/vehicles';
import SourceAssistance from '../../components/SourceAssistance';
export default function KnowledgeDetailScreen() {
  const { claimId, vehicleId } = useLocalSearchParams<{
    claimId: string;
    vehicleId?: string;
  }>();
  const [claim, setClaim] = useState<KnowledgeClaim | null>(null),
    [context, setContext] = useState<KnowledgeContext | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [contextError, setContextError] = useState<string | null>(null),
    [details, setDetails] = useState(false),
    [retry, setRetry] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      setError(null);
      setClaim(null);
      setContext(null);
      setContextError(null);
      void (async () => {
        try {
          if (!supabase) throw Error('Knowledge is unavailable.');
          const result = await new SupabaseKnowledgeService(supabase).getClaim(
            claimId as Uuid,
          );
          if (!active) return;
          if (!result.ok) {
            setError(result.error.message);
            return;
          }
          setClaim(result.data);
          if (vehicleId) {
            const vehicles = new SupabaseVehicleService(supabase);
            const [vehicle, configuration] = await Promise.all([
              vehicles.getVehicle(vehicleId as Uuid),
              vehicles.getVehicleConfiguration(vehicleId as Uuid),
            ]);
            if (!active) return;
            if (vehicle.ok && vehicle.data && configuration.ok)
              setContext({
                vehicle: vehicle.data,
                configuration: configuration.data,
              });
            else
              setContextError(
                'Vehicle applicability could not be checked. Retry when connected.',
              );
          }
        } catch {
          if (active)
            setError('Knowledge could not be loaded. Retry when connected.');
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
      };
      // Retry restarts the focus request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [claimId, vehicleId, retry]),
  );
  async function open(url: string) {
    try {
      if (!/^https?:\/\/[^\s]+$/.test(url)) throw Error('Invalid URL');
      await Linking.openURL(url);
    } catch {
      setError('Unable to open the original source.');
    }
  }
  const match =
    claim && context
      ? resolveKnowledgeApplicability(claim.applicability, context)
      : null;
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
    >
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading Knowledge claim" />
      ) : null}
      {error || contextError ? (
        <>
          <Text accessibilityRole="alert">{error || contextError}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry claim</ButtonText>
          </Button>
        </>
      ) : null}
      {claim ? (
        <>
          <Text style={{ fontSize: 26, fontWeight: '700' }}>{claim.title}</Text>
          <EvidenceSummary
            evidence={claim.evidence}
            applicability={
              context
                ? (match?.level ?? 'no match to recorded current configuration')
                : vehicleId
                  ? 'not checked'
                  : null
            }
          />
          <Text>
            Version {claim.version} · {claim.status}
          </Text>
          {claim.status === 'retired' ? (
            <Text>
              This version is retired. Retained for provenance; use current
              reviewed information before taking action.
            </Text>
          ) : null}
          {claim.kind === 'known_issue' ? (
            <Text>
              A Known Issue is not proof that your vehicle has this fault. This
              is background knowledge, not a diagnosis.
            </Text>
          ) : null}
          {claim.safetyCritical ? (
            <Text>
              Safety-critical subject: follow the cited authoritative
              instructions for the exact current configuration. No specification
              is generated here.
            </Text>
          ) : null}
          <Text>{claim.body}</Text>
          {match?.reasons.map((reason) => (
            <Text key={reason}>{reason}</Text>
          ))}
          {claim.sources.some((source) => source.stance === 'contradicts') ? (
            <Text>
              Conflicting evidence is preserved below. The app has not resolved
              the disagreement.
            </Text>
          ) : null}
          <Text style={{ fontSize: 20, fontWeight: '600' }}>
            Original sources
          </Text>
          {claim.sources.map((source) => (
            <View key={source.id} style={{ gap: 8 }}>
              <Text>
                {source.stance} · {source.type.replaceAll('_', ' ')} ·{' '}
                {source.publisher} · {source.version}
              </Text>
              <Text>{source.citation}</Text>
              <Button tone="secondary" onPress={() => void open(source.url)}>
                <ButtonText>{source.title}</ButtonText>
              </Button>
            </View>
          ))}
          {!claim.safetyCritical &&
          claim.status === 'published' &&
          claim.sources.length ? (
            <SourceAssistance
              key={`${claim.id}:${claim.version}`}
              targetId={claim.id}
              kind="knowledge"
            />
          ) : null}
          <Disclosure
            title="Review and applicability details"
            expanded={details}
            onToggle={() => setDetails(!details)}
          >
            <Text>{claim.reviewNotes}</Text>
            <Text>
              Human review: {new Date(claim.reviewedAt).toLocaleDateString()}.
              AI contributes zero evidence.
            </Text>
            <Text>
              Each group is an alternative; every condition within a group must
              match.
            </Text>
            {claim.applicability.map((rule) => (
              <Text key={rule.id}>
                {rule.group}: {rule.dimension} {rule.value}
                {rule.manufacturer ? ' · ' + rule.manufacturer : ''}
                {rule.yearFrom !== null || rule.yearTo !== null
                  ? ` · vehicle years ${rule.yearFrom ?? 'any'}–${rule.yearTo ?? 'any'}`
                  : ''}{' '}
                · {rule.level}
              </Text>
            ))}
          </Disclosure>
        </>
      ) : null}
    </FormScrollView>
  );
}
