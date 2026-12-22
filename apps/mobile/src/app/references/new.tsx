import type {
  PrivateReference,
  ReferenceKind,
  Uuid,
  Vehicle,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  Disclosure,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { supabase } from '../../lib/supabase';
import { SupabaseReferenceService } from '../../services/references';
import { SupabaseInboxService } from '../../services/inbox';
import { SupabaseVehicleService } from '../../services/vehicles';
import { SupabaseTaskService } from '../../services/tasks';
export default function ReferenceFormScreen() {
  const params = useLocalSearchParams<{
    referenceId?: string;
    inboxItemId?: string;
    vehicleId?: string;
    taskId?: string;
  }>();
  const router = useRouter();
  const [original, setOriginal] = useState<PrivateReference | null>(null),
    [title, setTitle] = useState(''),
    [url, setUrl] = useState(''),
    [notes, setNotes] = useState(''),
    [kind, setKind] = useState<ReferenceKind>('other'),
    [vehicleId, setVehicleId] = useState(params.vehicleId ?? ''),
    [taskId, setTaskId] = useState(params.taskId ?? '');
  const [vehicles, setVehicles] = useState<readonly Vehicle[]>([]),
    [loading, setLoading] = useState(true),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [optional, setOptional] = useState(false),
    [error, setError] = useState<string | null>(null),
    [retry, setRetry] = useState(0);
  const id = useRef<Uuid | null>(null),
    active = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    const effectGeneration = ++generation.current;
    let current = true;
    active.current = true;
    void (async () => {
      setLoading(true);
      setReady(false);
      setError(null);
      setBusy(false);
      setOriginal(null);
      id.current = null;
      setTitle('');
      setUrl('');
      setNotes('');
      setKind('other');
      setVehicleId(params.vehicleId ?? '');
      setTaskId(params.taskId ?? '');
      try {
        if (!supabase) throw Error('References are unavailable.');
        const service = new SupabaseReferenceService(supabase);
        if (params.referenceId) {
          const result = await service.get(params.referenceId as Uuid);
          if (!current) return;
          if (!result.ok) throw Error(result.error.message);
          const r = result.data;
          id.current = r.id;
          setOriginal(r);
          setTitle(r.title);
          setUrl(r.url ?? '');
          setNotes(r.notes ?? '');
          setKind(r.kind);
          setVehicleId(r.vehicleId ?? '');
          setTaskId(r.taskId ?? '');
        } else if (params.inboxItemId) {
          const existing = await service.get(params.inboxItemId as Uuid);
          if (!current) return;
          if (existing.ok) {
            router.replace({
              pathname: '/references/[referenceId]',
              params: { referenceId: existing.data.id },
            });
            return;
          }
          if (existing.error.code !== 'NOT_FOUND')
            throw Error(existing.error.message);
          const source = await new SupabaseInboxService(supabase).get(
            params.inboxItemId as Uuid,
          );
          if (!current) return;
          if (!source.ok) throw Error(source.error.message);
          id.current = source.data.id;
          setTitle(
            (
              source.data.rawText?.trim() ||
              source.data.savedUrl ||
              'Research capture'
            ).slice(0, 200),
          );
          setUrl(source.data.savedUrl ?? '');
          setNotes(source.data.rawText ?? '');
          setVehicleId(source.data.vehicleId ?? params.vehicleId ?? '');
        } else if (params.taskId) {
          const task = await new SupabaseTaskService(supabase).getTaskDetail(
            params.taskId as Uuid,
          );
          if (!current) return;
          if (!task.ok) throw Error(task.error.message);
          setVehicleId(task.data.task.vehicleId);
        }
        const result = await new SupabaseVehicleService(
          supabase,
        ).listVehicles();
        if (!current) return;
        if (!result.ok) throw Error(result.error.message);
        setVehicles(result.data);
        setReady(true);
      } catch (e) {
        if (current)
          setError(
            e instanceof Error
              ? e.message
              : 'Reference context could not be loaded.',
          );
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => {
      current = false;
      active.current = false;
      generation.current = effectGeneration + 1;
    };
    // Route identity/retry reloads the form; router is stable in Expo Router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    params.referenceId,
    params.inboxItemId,
    params.vehicleId,
    params.taskId,
    retry,
  ]);
  async function save() {
    if (!supabase || busy || !ready) return;
    setBusy(true);
    setError(null);
    const currentGeneration = generation.current;
    try {
      id.current ??= Crypto.randomUUID() as Uuid;
      const result = await new SupabaseReferenceService(supabase).save({
        id: id.current,
        title,
        url,
        notes,
        kind,
        vehicleId: (vehicleId as Uuid) || null,
        taskId: (taskId as Uuid) || null,
        sourceInboxItemId:
          original?.sourceInboxItemId ??
          (params.inboxItemId as Uuid | undefined),
        revision: original?.revision,
      });
      if (!active.current || currentGeneration !== generation.current) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      router.replace({
        pathname: '/references/[referenceId]',
        params: { referenceId: result.data.id },
      });
    } catch {
      if (active.current && currentGeneration === generation.current)
        setError(
          'Save could not be confirmed. Your entries are retained; reconnect and retry unchanged.',
        );
    } finally {
      if (active.current && currentGeneration === generation.current)
        setBusy(false);
    }
  }
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
    >
      <Text style={{ fontSize: 26, fontWeight: '700' }}>
        {params.referenceId
          ? 'Edit private reference'
          : 'Save private reference'}
      </Text>
      <Text>
        Private · Unverified. Saving does not publish Knowledge or create work.
      </Text>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading reference context" />
      ) : !ready ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry reference context</ButtonText>
          </Button>
        </>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Reference title"
            value={title}
            onChangeText={setTitle}
            editable={!busy}
            maxLength={200}
            placeholder="Title"
            style={{
              borderWidth: 1,
              borderColor: tokens.colors.border,
              padding: 12,
              borderRadius: 8,
            }}
          />
          <TextInput
            accessibilityLabel="Reference URL"
            value={url}
            onChangeText={setUrl}
            editable={!busy}
            maxLength={2048}
            autoCapitalize="none"
            keyboardType="url"
            placeholder="https://… (optional)"
            style={{
              borderWidth: 1,
              borderColor: tokens.colors.border,
              padding: 12,
              borderRadius: 8,
            }}
          />
          {vehicleId ? (
            <Text>
              Vehicle:{' '}
              {vehicles.find((v) => v.id === vehicleId)?.nickname ||
                vehicles.find((v) => v.id === vehicleId)?.model ||
                'Saved Vehicle context'}
              {taskId ? ' · Linked Task' : ''}
            </Text>
          ) : null}
          <Disclosure
            title="Notes and context (optional)"
            expanded={optional}
            onToggle={() => setOptional(!optional)}
          >
            <TextInput
              accessibilityLabel="Reference notes"
              value={notes}
              onChangeText={setNotes}
              editable={!busy}
              multiline
              maxLength={10000}
              placeholder="Research notes"
              style={{
                borderWidth: 1,
                borderColor: tokens.colors.border,
                padding: 12,
                borderRadius: 8,
                minHeight: 90,
              }}
            />
            <View style={{ gap: 8, flexDirection: 'row', flexWrap: 'wrap' }}>
              {(
                [
                  'forum',
                  'product',
                  'video',
                  'technical',
                  'other',
                ] as ReferenceKind[]
              ).map((value) => (
                <Button
                  key={value}
                  tone="selection"
                  disabled={busy}
                  accessibilityState={{ selected: kind === value }}
                  onPress={() => setKind(value)}
                >
                  <ButtonText>{value}</ButtonText>
                </Button>
              ))}
            </View>
            {!params.inboxItemId && !params.taskId && !original ? (
              <>
                <Button
                  tone="selection"
                  disabled={busy}
                  accessibilityState={{ selected: !vehicleId }}
                  onPress={() => setVehicleId('')}
                >
                  <ButtonText>Garage-wide reference</ButtonText>
                </Button>
                {vehicles.map((v) => (
                  <Button
                    key={v.id}
                    tone="selection"
                    disabled={busy}
                    accessibilityState={{ selected: vehicleId === v.id }}
                    onPress={() => setVehicleId(v.id)}
                  >
                    <ButtonText>
                      {v.nickname || `${v.year} ${v.make} ${v.model}`}
                    </ButtonText>
                  </Button>
                ))}
              </>
            ) : null}
          </Disclosure>
          {error ? (
            <Text
              accessibilityRole="alert"
              style={{ color: tokens.colors.danger }}
            >
              {error}
            </Text>
          ) : null}
          <Button tone="primary" disabled={busy} onPress={() => void save()}>
            <ButtonText>{busy ? 'Saving…' : 'Save reference'}</ButtonText>
          </Button>
        </>
      )}
    </FormScrollView>
  );
}
