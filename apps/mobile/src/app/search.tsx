import type { GarageSearchResult, Uuid } from '@project-car-garage/domain';
import {
  FormScrollView,
  Button,
  ButtonText,
  OverviewSection,
  tokens,
} from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import { isHttpUrl } from '../services/inbox';
import { SupabaseSearchService } from '../services/search';

export default function SearchScreen() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId?: string }>();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [garageScope, setGarageScope] = useState(false);
  const [results, setResults] = useState<readonly GarageSearchResult[] | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const scope = garageScope ? undefined : vehicleId;
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );

  async function search() {
    const current = ++request.current;
    setError(null);
    setResults(null);
    if (!supabase) {
      setError('Search is unavailable.');
      return;
    }
    setLoading(true);
    try {
      const result = await new SupabaseSearchService(supabase).search(
        query,
        scope as Uuid | undefined,
      );
      if (request.current !== current) return;
      if (result.ok) setResults(result.data);
      else setError(result.error.message);
    } catch {
      if (request.current === current)
        setError('Unable to search. Check your connection and retry.');
    } finally {
      if (request.current === current) setLoading(false);
    }
  }

  function clearResults() {
    request.current++;
    setResults(null);
    setLoading(false);
    setError(null);
  }

  function open(result: GarageSearchResult) {
    const id = result.entityId;
    switch (result.entityType) {
      case 'vehicle':
        router.push({
          pathname:
            result.type === 'configuration'
              ? '/vehicles/[vehicleId]/history'
              : '/vehicles/[vehicleId]',
          params: { vehicleId: id },
        });
        break;
      case 'issue':
        router.push({ pathname: '/issues/[issueId]', params: { issueId: id } });
        break;
      case 'task':
        router.push({ pathname: '/tasks/[taskId]', params: { taskId: id } });
        break;
      case 'work_plan':
        router.push({
          pathname: '/work-plans/[workPlanId]',
          params: { workPlanId: id },
        });
        break;
      case 'work_record':
        router.push({
          pathname: '/work-records/[workRecordId]',
          params: { workRecordId: id },
        });
        break;
      case 'vehicle_part':
        router.push({
          pathname: '/parts/[vehiclePartId]',
          params: { vehiclePartId: id },
        });
        break;
      case 'inbox_item':
        router.push({ pathname: '/inbox', params: { inboxItemId: id } });
        break;
    }
  }

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      style={styles.container}
    >
      <Text>{scope ? 'Searching this vehicle' : 'Searching your garage'}</Text>
      {vehicleId ? (
        <Button
          accessibilityLabel={
            garageScope
              ? 'Search only this vehicle'
              : 'Broaden search to garage'
          }
          onPress={() => {
            clearResults();
            setGarageScope(!garageScope);
          }}
          style={styles.button}
        >
          <ButtonText>
            {garageScope ? 'Search only this vehicle' : 'Search whole garage'}
          </ButtonText>
        </Button>
      ) : null}
      <Text>Search text</Text>
      <TextInput
        accessibilityLabel="Search your garage"
        value={query}
        maxLength={200}
        onChangeText={(text) => {
          clearResults();
          setQuery(text);
        }}
        onSubmitEditing={() => void search()}
        returnKeyType="search"
        autoCapitalize="none"
        style={styles.input}
      />
      <Button
        accessibilityLabel="Run search"
        disabled={loading || !query.trim()}
        accessibilityState={{ disabled: loading || !query.trim() }}
        onPress={() => void search()}
        style={styles.button}
      >
        <ButtonText>Search</ButtonText>
      </Button>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Searching garage" />
      ) : null}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {results?.length === 0 ? (
        <Text accessibilityLiveRegion="polite">No matching records.</Text>
      ) : null}
      {results && results.length > 0 ? (
        <Text accessibilityLiveRegion="polite">
          {results.length} matches
          {results.length === 50
            ? ' · Showing up to 50; refine your search for more specific results.'
            : ''}
        </Text>
      ) : null}
      {results?.map((result) => (
        <OverviewSection
          key={`${result.type}:${result.id}`}
          title={result.title}
        >
          <Text>
            {result.type.replaceAll('_', ' ')} ·{' '}
            {new Date(result.occurredAt).toLocaleString()}
          </Text>
          <Text>{result.excerpt}</Text>
          <View style={styles.actions}>
            <Button
              accessibilityLabel={`Open ${result.title}`}
              onPress={() => open(result)}
              style={styles.button}
            >
              <ButtonText>View details</ButtonText>
            </Button>
            {result.savedUrl && isHttpUrl(result.savedUrl) ? (
              <Button
                accessibilityLabel="Open saved URL"
                onPress={() =>
                  void Linking.openURL(result.savedUrl!).catch(() =>
                    setError('Unable to open the saved URL.'),
                  )
                }
                style={styles.button}
              >
                <ButtonText>Open saved URL</ButtonText>
              </Button>
            ) : null}
          </View>
        </OverviewSection>
      ))}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: 14, padding: tokens.spacing.lg, paddingBottom: 48 },
  input: {
    minHeight: 48,
    padding: 12,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    color: tokens.colors.text,
  },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
