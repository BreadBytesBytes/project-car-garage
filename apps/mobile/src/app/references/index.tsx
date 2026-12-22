import type { PrivateReference, Uuid } from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseReferenceService } from '../../services/references';
export default function ReferencesScreen() {
  const { vehicleId, taskId } = useLocalSearchParams<{
    vehicleId?: string;
    taskId?: string;
  }>();
  const router = useRouter();
  const [items, setItems] = useState<readonly PrivateReference[]>([]),
    [query, setQuery] = useState(''),
    [archived, setArchived] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [retry, setRetry] = useState(0);
  const request = useRef(0);
  const load = useCallback(() => {
    const token = ++request.current;
    setLoading(true);
    setError(null);
    if (!supabase) {
      setLoading(false);
      setError('References are unavailable.');
      return;
    }
    void new SupabaseReferenceService(supabase)
      .list({
        vehicleId: vehicleId as Uuid | undefined,
        taskId: taskId as Uuid | undefined,
        includeArchived: archived,
        query,
      })
      .then((result) => {
        if (token !== request.current) return;
        if (result.ok) setItems(result.data);
        else setError(result.error.message);
      })
      .catch(() => {
        if (token === request.current)
          setError('References could not be loaded. Retry when connected.');
      })
      .finally(() => {
        if (token === request.current) setLoading(false);
      });
    // Query is submitted explicitly by Search, not while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId, taskId, archived, retry]);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        request.current++;
      };
    }, [load]),
  );
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '700' }}>
        Private References
      </Text>
      <Text>
        Save research, forum, product and video links for your garage. Private
        saves are Unverified; they are not published Knowledge.
      </Text>
      <Button
        tone="primary"
        onPress={() =>
          router.push({
            pathname: '/references/new',
            params: {
              ...(vehicleId ? { vehicleId } : {}),
              ...(taskId ? { taskId } : {}),
            },
          })
        }
      >
        <ButtonText>Save a reference</ButtonText>
      </Button>
      <TextInput
        accessibilityLabel="Search private references"
        value={query}
        onChangeText={setQuery}
        maxLength={200}
        style={{
          borderWidth: 1,
          borderColor: tokens.colors.border,
          borderRadius: 8,
          padding: 12,
        }}
      />
      <Button
        tone="secondary"
        disabled={loading}
        onPress={() => setRetry(retry + 1)}
      >
        <ButtonText>Search references</ButtonText>
      </Button>
      <Button
        tone="selection"
        accessibilityState={{ selected: archived }}
        onPress={() => setArchived(!archived)}
      >
        <ButtonText>Include archived references</ButtonText>
      </Button>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading references" />
      ) : error ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry references</ButtonText>
          </Button>
        </>
      ) : items.length ? (
        items.map((item) => (
          <View key={item.id} style={{ gap: 8 }}>
            <Button
              tone="secondary"
              onPress={() =>
                router.push({
                  pathname: '/references/[referenceId]',
                  params: { referenceId: item.id },
                })
              }
            >
              <ButtonText>{item.title}</ButtonText>
            </Button>
            <Text>
              {item.kind} · Private · Unverified
              {item.archivedAt ? ' · Archived' : ''}
            </Text>
          </View>
        ))
      ) : (
        <Text>
          {query
            ? 'No matching private references. Try a different search.'
            : 'Save a reference here or choose Research on an Inbox capture.'}
        </Text>
      )}
    </FormScrollView>
  );
}
