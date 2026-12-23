import { Button, ButtonText, Disclosure } from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import {
  SupabaseAssistanceService,
  assistanceMessage,
  type AssistanceResult,
} from '../services/assistance';

export default function SourceAssistance({
  targetId,
  kind,
}: {
  targetId: string;
  kind: 'reference' | 'knowledge';
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<AssistanceResult | null>(null),
    [message, setMessage] = useState<string | null>(null);
  const generation = useRef(0),
    pending = useRef(false);
  useEffect(() => {
    const current = ++generation.current;
    return () => {
      generation.current = current + 1;
    };
  }, []);
  async function request() {
    if (!supabase || pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage(null);
    const current = generation.current;
    try {
      const data = await new SupabaseAssistanceService(supabase).request(
        'source_summary',
        targetId,
        kind,
        Crypto.randomUUID(),
      );
      if (current !== generation.current) return;
      if (
        ['completed', 'cached'].includes(data.status) &&
        data.output?.excerpts &&
        data.context?.sources
      )
        setResult(data);
      else setMessage(assistanceMessage(data.status));
    } catch {
      if (current === generation.current)
        setMessage(assistanceMessage('unavailable'));
    } finally {
      if (current === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <Disclosure
      title="Optional source assistance"
      expanded={open}
      onToggle={() => setOpen(!open)}
    >
      <View style={{ gap: 12 }}>
        <Text>
          Select key excerpts from saved source text using the configured AI
          provider. This does not fetch the linked page or change evidence.
        </Text>
        {!result ? (
          <Button
            tone="secondary"
            disabled={busy || !supabase}
            onPress={() => void request()}
          >
            <ButtonText>
              {busy ? 'Selecting excerpts...' : 'Summarize saved source text'}
            </ButtonText>
          </Button>
        ) : null}
        {message ? (
          <Text accessibilityLiveRegion="polite">{message}</Text>
        ) : null}
        {result ? (
          <Text>
            AI-selected excerpts. Verify the original source; evidence and
            applicability are unchanged.
          </Text>
        ) : null}
        {result?.output?.excerpts?.map((excerpt) => {
          const source = result.context?.sources?.find(
            (s) => s.id === excerpt.sourceId,
          );
          if (!source || !/^https?:\/\//i.test(source.url)) return null;
          return (
            <View key={excerpt.sourceId} style={{ gap: 8 }}>
              <Text>{excerpt.quote}</Text>
              <Button
                tone="secondary"
                onPress={() =>
                  void Linking.openURL(source.url).catch(() =>
                    setMessage('Unable to open the original source.'),
                  )
                }
              >
                <ButtonText>{source.title}</ButtonText>
              </Button>
            </View>
          );
        })}
      </View>
    </Disclosure>
  );
}
