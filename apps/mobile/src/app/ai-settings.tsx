import { Button, ButtonText, FormScrollView } from '@project-car-garage/ui';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { SupabaseAIService, type AISettings } from '../services/ai';
import AIOperationAvailability from '../components/AIOperationAvailability';

export default function AISettingsScreen() {
  const { session } = useAuth();
  const owner = session?.user.id;
  const [value, setValue] = useState<AISettings | null>(null),
    [choice, setChoice] = useState<AISettings['mode']>('on_demand');
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null);
  const generation = useRef(0),
    pending = useRef(false);
  useEffect(() => {
    const current = ++generation.current;
    pending.current = false;
    void (async () => {
      setBusy(false);
      setValue(null);
      setError(null);
      setNotice(null);
      setLoading(true);
      try {
        if (!supabase || !owner) throw Error('Sign in to manage AI.');
        const result = await new SupabaseAIService(supabase).getSettings();
        if (generation.current === current) {
          setValue(result);
          setChoice(result.mode);
        }
      } catch {
        if (generation.current === current)
          setError('AI settings could not be loaded. Retry when connected.');
      } finally {
        if (generation.current === current) setLoading(false);
      }
    })();
    return () => {
      generation.current = current + 1;
    };
  }, [owner, retry]);
  async function save() {
    if (!supabase || !owner || !value || pending.current) return;
    const current = generation.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await new SupabaseAIService(supabase).saveMode(choice);
      if (generation.current === current) {
        setValue(result);
        setChoice(result.mode);
        setNotice('AI mode saved.');
      }
    } catch {
      if (generation.current === current)
        setError(
          'AI mode could not be saved. Your selection is retained; retry.',
        );
    } finally {
      if (generation.current === current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 48 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '700' }}>Optional AI</Text>
      <Text>
        Core garage workflows use no AI. On-demand shares selected text or audio
        with configured providers only after you request it. AI cannot decide
        readiness, diagnose faults or change maintenance.
      </Text>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading AI settings" />
      ) : null}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {!loading && !value ? (
        <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
          <ButtonText>Reload AI settings</ButtonText>
        </Button>
      ) : null}
      {value ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['off', 'on_demand'] as const).map((mode) => (
              <Button
                key={mode}
                tone="secondary"
                disabled={busy}
                accessibilityState={{ selected: choice === mode }}
                onPress={() => {
                  setChoice(mode);
                  setNotice(null);
                }}
              >
                <ButtonText>
                  {mode === 'off' ? 'Off' : 'On-demand'}
                  {choice === mode ? ' (selected)' : ''}
                </ButtonText>
              </Button>
            ))}
          </View>
          <Button
            tone="primary"
            disabled={busy || choice === value.mode}
            onPress={() => void save()}
          >
            <ButtonText>{busy ? 'Saving...' : 'Save AI mode'}</ButtonText>
          </Button>
          {notice ? (
            <Text accessibilityLiveRegion="polite">{notice}</Text>
          ) : null}
          <Text>
            Inbox AI policy:{' '}
            {value.configured
              ? `configured (${value.model})`
              : 'not configured; manual workflows remain available'}
            .
          </Text>
          <Text>
            Monthly project cap: ${value.monthlyBudgetUsd.toFixed(2)} USD.
            Remaining: ${value.projectRemainingUsd.toFixed(4)}.
          </Text>
          <Text>
            Your estimated usage and reserved requests: $
            {value.ownReservedOrEstimatedUsd.toFixed(4)} USD.
          </Text>
          <Text>
            Usage is an estimate using server-configured pricing, not a provider
            invoice. Unconfirmed requests retain their reservation. The project
            cap and model are configured only on the server. A request already
            sent can finish after you select Off.
          </Text>
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => setRetry(retry + 1)}
          >
            <ButtonText>Refresh usage</ButtonText>
          </Button>
          <AIOperationAvailability />
        </>
      ) : null}
    </FormScrollView>
  );
}
