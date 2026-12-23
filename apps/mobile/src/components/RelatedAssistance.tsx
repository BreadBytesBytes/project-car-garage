import { Button, ButtonText, Disclosure } from '@project-car-garage/ui';
import type { Uuid } from '@project-car-garage/domain';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import {
  SupabaseAssistanceService,
  assistanceMessage,
  type AssistanceResult,
} from '../services/assistance';
import { SupabaseRecommendationService } from '../services/recommendations';

export default function RelatedAssistance({
  workPlanId,
  onChanged,
}: {
  workPlanId: string;
  onChanged: () => void;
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
        'related_reasoning',
        workPlanId,
        'work_plan',
        Crypto.randomUUID(),
      );
      if (current !== generation.current) return;
      if (
        ['completed', 'cached'].includes(data.status) &&
        data.output?.connections &&
        data.context?.candidates
      ) {
        setResult(data);
        if (!data.output.connections.length)
          setMessage('No additional connections were suggested.');
      } else setMessage(assistanceMessage(data.status));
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
  async function act(id: string, action: 'add' | 'deferred' | 'rejected') {
    if (!supabase || pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage(null);
    const current = generation.current;
    try {
      const service = new SupabaseRecommendationService(supabase),
        saved =
          action === 'add'
            ? await service.acceptRecommendation(id as Uuid)
            : await service.recordFeedback(id as Uuid, action);
      if (current !== generation.current) return;
      if (!saved.ok) {
        setMessage(saved.error.message);
        return;
      }
      setResult((previous) =>
        previous
          ? {
              ...previous,
              output: {
                ...previous.output,
                connections: previous.output?.connections?.filter(
                  (c) => c.recommendationId !== id,
                ),
              },
            }
          : previous,
      );
      setMessage(
        action === 'add'
          ? 'Existing Task added to the plan.'
          : action === 'deferred'
            ? 'Connection deferred.'
            : 'Connection hidden for this Work Plan.',
      );
      onChanged();
    } catch {
      if (current === generation.current)
        setMessage(
          'The action could not be confirmed. Reload and retry; no new Task was created.',
        );
    } finally {
      if (current === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <Disclosure
      title="Explore other connections (optional AI)"
      expanded={open}
      onToggle={() => setOpen(!open)}
    >
      <View style={{ gap: 12 }}>
        <Text>
          After the ordinary suggestions, AI can compare short saved notes from
          existing Tasks. Connections are advisory. It cannot create work,
          diagnose faults or decide readiness.
        </Text>
        {!result ? (
          <Button
            tone="secondary"
            disabled={busy || !supabase}
            onPress={() => void request()}
          >
            <ButtonText>
              {busy ? 'Comparing saved tasks...' : 'Request other connections'}
            </ButtonText>
          </Button>
        ) : null}
        {message ? (
          <Text accessibilityLiveRegion="polite">{message}</Text>
        ) : null}
        {result?.output?.connections?.map((c) => {
          const candidate = result.context?.candidates?.find(
              (v) => v.id === c.recommendationId,
            ),
            planned = result.context?.planned?.find(
              (v) => v.id === c.plannedTaskId,
            );
          if (!candidate || !planned) return null;
          return (
            <View key={c.recommendationId} style={{ gap: 8 }}>
              <Text style={{ fontWeight: '700' }}>{candidate.title}</Text>
              <Text>
                AI-assisted connection to {planned.title}; verify relevance.
              </Text>
              <Text>Planned note: {c.plannedQuote}</Text>
              <Text>Candidate note: {c.candidateQuote}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  tone="secondary"
                  disabled={busy}
                  onPress={() => void act(c.recommendationId, 'add')}
                >
                  <ButtonText>Add existing Task</ButtonText>
                </Button>
                <Button
                  tone="secondary"
                  disabled={busy}
                  onPress={() => void act(c.recommendationId, 'deferred')}
                >
                  <ButtonText>Later</ButtonText>
                </Button>
                <Button
                  tone="secondary"
                  disabled={busy}
                  onPress={() => void act(c.recommendationId, 'rejected')}
                >
                  <ButtonText>Not relevant</ButtonText>
                </Button>
              </View>
            </View>
          );
        })}
      </View>
    </Disclosure>
  );
}
