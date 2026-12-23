import { Button, ButtonText, Disclosure } from '@project-car-garage/ui';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { SupabaseAssistanceService } from '../services/assistance';

export default function AIOperationAvailability() {
  const [open, setOpen] = useState(false),
    [retry, setRetry] = useState(0),
    [value, setValue] = useState<Record<
      string,
      { configured: boolean; model: string | null }
    > | null>(null),
    [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    if (!open) return;
    void (async () => {
      try {
        if (!supabase) throw Error();
        const result = await new SupabaseAssistanceService(
          supabase,
        ).operationSettings();
        if (current) {
          setValue(result);
          setError(false);
        }
      } catch {
        if (current) setError(true);
      }
    })();
    return () => {
      current = false;
    };
    // Refresh checks server availability without changing mode or making an AI call.
  }, [open, retry]);
  const labels = {
    transcription: 'Voice transcription',
    source_summary: 'Saved source excerpts',
    related_reasoning: 'Other Task connections',
  };
  return (
    <Disclosure
      title="Operation availability"
      expanded={open}
      onToggle={() => setOpen(!open)}
    >
      <View style={{ gap: 8 }}>
        {error ? (
          <Text>Availability could not be loaded. Your mode is unchanged.</Text>
        ) : null}
        {value
          ? Object.entries(labels).map(([key, label]) => (
              <Text key={key}>
                {label}:{' '}
                {value[key]?.configured
                  ? `configured (${value[key].model})`
                  : 'not configured'}
              </Text>
            ))
          : null}
        <Text>
          Automatic transcription is off. All operations require an explicit
          request and share the server budget.
        </Text>
        <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
          <ButtonText>Refresh operation availability</ButtonText>
        </Button>
      </View>
    </Disclosure>
  );
}
