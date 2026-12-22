import { classifyInbox, type Classification } from '@project-car-garage/ai';
import { Button, ButtonText } from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { SupabaseAIService } from '../services/ai';

export default function InboxSuggestion({
  text,
  savedUrl,
}: {
  text: string;
  savedUrl: string | null;
}) {
  const rule = classifyInbox(text, savedUrl);
  const [suggestion, setSuggestion] = useState<Classification | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState<string | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    const current = ++generation.current;
    return () => {
      generation.current = current + 1;
    };
  }, []);
  async function request() {
    if (!supabase || pending.current || rule) return;
    pending.current = true;
    setBusy(true);
    setMessage(null);
    const current = generation.current;
    try {
      const result = await new SupabaseAIService(supabase).classify(
        text,
        Crypto.randomUUID(),
      );
      if (current !== generation.current) return;
      setSuggestion(result.classification ?? null);
      setMessage(result.message ?? null);
    } catch {
      if (current === generation.current)
        setMessage(
          'Suggestion unavailable. Your capture is unchanged; choose manually.',
        );
    } finally {
      if (current === generation.current) {
        setBusy(false);
        pending.current = false;
      }
    }
  }
  const result = rule ?? suggestion;
  return (
    <View style={{ gap: 8 }}>
      {result ? (
        <Text>
          Suggested destination: {result.destination} (
          {result.method === 'rules' ? 'rules; no AI call' : 'AI-assisted'};
          advisory only). {result.reason}
        </Text>
      ) : (
        <Text>Choose a destination manually.</Text>
      )}
      {!rule && text.trim() && !suggestion ? (
        <>
          <Text>
            Optional: send this capture text to the configured AI provider for a
            suggestion.
          </Text>
          <Button
            tone="secondary"
            disabled={busy || !supabase}
            onPress={() => void request()}
          >
            <ButtonText>
              {busy ? 'Requesting suggestion...' : 'Request AI suggestion'}
            </ButtonText>
          </Button>
        </>
      ) : null}
      {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
    </View>
  );
}
