import { Button, ButtonText, Disclosure } from '@project-car-garage/ui';
import * as Crypto from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';
import {
  SupabaseAssistanceService,
  assistanceMessage,
  type AudioTranscript,
} from '../services/assistance';

export default function VoiceTranscript({
  attachmentId,
}: {
  attachmentId: string;
}) {
  const [value, setValue] = useState<AudioTranscript | null>(null),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState(false),
    [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const generation = useRef(0),
    pending = useRef(false),
    editRevision = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const current = ++generation.current;
      pending.current = false;
      setBusy(false);
      setError(null);
      setValue(null);
      setNotice(null);
      void (async () => {
        try {
          if (!supabase) throw Error();
          const result = await new SupabaseAssistanceService(
            supabase,
          ).getTranscript(attachmentId);
          if (current === generation.current) {
            setValue(result);
            editRevision.current = result.revision;
          }
        } catch {
          if (current === generation.current)
            setError(
              'Transcript could not be loaded. Reload before changing it.',
            );
        }
      })();
      return () => {
        generation.current = current + 1;
      };
      // Retry restarts loading while retaining an unsaved edit.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attachmentId, retry]),
  );
  async function perform(action: 'transcribe' | 'save') {
    if (!supabase || !value || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    const current = generation.current;
    try {
      const service = new SupabaseAssistanceService(supabase);
      if (action === 'save') {
        const result = await service.saveTranscript(
          attachmentId,
          editRevision.current,
          draft,
        );
        if (current !== generation.current) return;
        setValue(result);
        setEditing(false);
        setOpen(true);
        setNotice('Transcript saved.');
      } else {
        const result = await service.request(
          'transcription',
          attachmentId,
          'attachment',
          Crypto.randomUUID(),
        );
        if (current !== generation.current) return;
        if (
          !['completed', 'existing', 'already_finished'].includes(result.status)
        ) {
          setError(assistanceMessage(result.status));
          return;
        }
        const saved = await service.getTranscript(attachmentId);
        if (current !== generation.current) return;
        setValue(saved);
        setOpen(true);
        setNotice('Transcript available. Original audio retained.');
      }
    } catch (e) {
      if (current === generation.current)
        setError(
          e instanceof Error
            ? e.message
            : 'Transcript could not be saved. Your text and audio are retained.',
        );
    } finally {
      if (current === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <View style={{ gap: 8 }}>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}
      {!value && !error ? <Text>Loading transcript...</Text> : null}
      {!value && error ? (
        <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
          <ButtonText>Reload transcript</ButtonText>
        </Button>
      ) : null}
      {value?.transcript && !editing ? (
        <Disclosure
          title="Transcript"
          expanded={open}
          onToggle={() => setOpen(!open)}
        >
          <Text>{value.transcript}</Text>
          <Text>
            {value.editedAt
              ? 'Edited transcript.'
              : value.model
                ? 'Machine transcript; verify against the original audio.'
                : 'Saved transcript; verify against the original audio.'}
          </Text>
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => {
              setDraft(value.transcript ?? '');
              editRevision.current = value.revision;
              setEditing(true);
              setError(null);
            }}
          >
            <ButtonText>Edit transcript</ButtonText>
          </Button>
        </Disclosure>
      ) : null}
      {editing ? (
        <>
          <TextInput
            accessibilityLabel="Voice transcript"
            multiline
            value={draft}
            onChangeText={setDraft}
            style={{
              minHeight: 120,
              borderWidth: 1,
              borderColor: '#cbd5e1',
              padding: 12,
              borderRadius: 10,
            }}
          />
          {value?.transcript ? (
            <Text>Saved version: {value.transcript}</Text>
          ) : null}
          <Button
            tone="primary"
            disabled={busy || !value || !draft.trim()}
            onPress={() => void perform('save')}
          >
            <ButtonText>Save transcript</ButtonText>
          </Button>
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => {
              setEditing(false);
              setError(null);
            }}
          >
            <ButtonText>Cancel editing</ButtonText>
          </Button>
        </>
      ) : value && !value.transcript ? (
        <>
          <Text>
            Optional: send this recording to the configured transcription
            provider. Original audio is retained.
          </Text>
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => void perform('transcribe')}
          >
            <ButtonText>
              {busy
                ? 'Transcribing...'
                : value.status === 'failed'
                  ? 'Retry transcription'
                  : 'Transcribe voice note'}
            </ButtonText>
          </Button>
        </>
      ) : null}
      {value && (error || editing || value.status === 'pending') ? (
        <Button
          tone="secondary"
          disabled={busy}
          onPress={() => setRetry(retry + 1)}
        >
          <ButtonText>Refresh transcript</ButtonText>
        </Button>
      ) : null}
    </View>
  );
}
