import type {
  KnowledgeClaim,
  KnowledgeMatch,
  Uuid,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  EvidenceSummary,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseKnowledgeService } from '../../services/knowledge';
export default function KnowledgeScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId?: string }>();
  const router = useRouter();
  const [items, setItems] = useState<
      readonly { claim: KnowledgeClaim; match: KnowledgeMatch | null }[]
    >([]),
    [query, setQuery] = useState(''),
    [broaden, setBroaden] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [retry, setRetry] = useState(0);
  const request = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const token = ++request.current;
      setLoading(true);
      setError(null);
      setItems([]);
      void (async () => {
        try {
          if (!supabase) throw Error('Knowledge is unavailable.');
          const service = new SupabaseKnowledgeService(supabase);
          const result =
            vehicleId && !broaden
              ? await service.getRelevantKnowledge(vehicleId as Uuid, query)
              : await service.searchKnowledge(query);
          if (token !== request.current) return;
          if (!result.ok) {
            setError(result.error.message);
            return;
          }
          setItems(
            result.data.map((value) =>
              'claim' in value ? value : { claim: value, match: null },
            ),
          );
        } catch {
          if (token === request.current)
            setError('Knowledge could not be loaded. Retry when connected.');
        } finally {
          if (token === request.current) setLoading(false);
        }
      })();
      return () => {
        request.current++;
      };
      // Search is explicit, rather than issuing a request on every keystroke.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [vehicleId, broaden, retry]),
  );
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '700' }}>Knowledge</Text>
      <Text>
        Reviewed sources and applicability. A Known Issue is not proof that your
        vehicle has the fault.
      </Text>
      <TextInput
        accessibilityLabel="Search Knowledge"
        value={query}
        onChangeText={setQuery}
        maxLength={200}
        placeholder="Search reviewed Knowledge"
        style={{
          borderWidth: 1,
          borderColor: tokens.colors.border,
          padding: 12,
          borderRadius: 8,
        }}
      />
      <Button
        tone="secondary"
        disabled={loading}
        onPress={() => setRetry(retry + 1)}
      >
        <ButtonText>Search Knowledge</ButtonText>
      </Button>
      {vehicleId ? (
        <Button
          tone="selection"
          accessibilityState={{ selected: broaden }}
          onPress={() => setBroaden(!broaden)}
        >
          <ButtonText>
            {broaden
              ? 'Show matches for this Vehicle'
              : 'Browse all reviewed Knowledge'}
          </ButtonText>
        </Button>
      ) : null}
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading Knowledge" />
      ) : error ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry Knowledge</ButtonText>
          </Button>
        </>
      ) : items.length ? (
        items.map(({ claim, match }) => (
          <View key={claim.id} style={{ gap: 8 }}>
            <Button
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/knowledge/[claimId]',
                  params: {
                    claimId: claim.id,
                    ...(vehicleId ? { vehicleId } : {}),
                  },
                })
              }
            >
              <ButtonText>{claim.title}</ButtonText>
            </Button>
            <EvidenceSummary
              evidence={claim.evidence}
              applicability={match?.level ?? null}
            />
            {claim.sources.some((source) => source.stance === 'contradicts') ? (
              <Text>Conflicting evidence is recorded.</Text>
            ) : null}
          </View>
        ))
      ) : (
        <>
          <Text>
            {vehicleId && !broaden
              ? 'No published claims match the recorded current configuration. Unknown components are not inferred.'
              : 'No reviewed claims match this search. Curated V1 content is added separately; private saves do not appear here.'}
          </Text>
          <Button
            tone="secondary"
            onPress={() =>
              router.push({
                pathname: '/references',
                params: vehicleId ? { vehicleId } : {},
              })
            }
          >
            <ButtonText>Open private References</ButtonText>
          </Button>
        </>
      )}
    </FormScrollView>
  );
}
