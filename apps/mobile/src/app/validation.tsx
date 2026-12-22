import {
  Button,
  ButtonText,
  Disclosure,
  FormScrollView,
} from '@project-car-garage/ui';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import {
  ownerChecks,
  ownerValidation,
  type OwnerCheckId,
  type OwnerCheckStatus,
  type OwnerValidation,
} from '../services/ownerValidation';

const statusLabel = {
  pending: 'Pending',
  passed: 'Passed',
  needs_work: 'Needs work',
};
export default function ValidationScreen() {
  const { session } = useAuth();
  const owner = session?.user.id;
  const router = useRouter();
  const [value, setValue] = useState<OwnerValidation | null>(null),
    [retry, setRetry] = useState(0);
  const [open, setOpen] = useState<string | null>('Knowledge and AI');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const generation = useRef(0),
    pending = useRef(false);
  useEffect(() => {
    const current = ++generation.current;
    pending.current = false;
    void (async () => {
      setValue(null);
      setError(null);
      setNotice(null);
      setBusy(false);
      try {
        if (!owner) throw Error('Sign in to load validation.');
        const result = await ownerValidation.load(owner);
        if (generation.current === current) setValue(result);
      } catch {
        if (generation.current === current)
          setError('Validation could not be loaded. Reload before saving.');
      }
    })();
    return () => {
      generation.current = current + 1;
    };
  }, [owner, retry]);
  async function mark(id: OwnerCheckId, status: OwnerCheckStatus) {
    if (!owner || !value || pending.current) return;
    const current = generation.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    const next = {
      ...value,
      [id]: { status, updatedAt: new Date().toISOString() },
    };
    try {
      await ownerValidation.save(owner, next);
      if (generation.current === current) {
        setValue(next);
        setNotice('Result saved on this device.');
      }
    } catch {
      if (generation.current === current)
        setError(
          'Result was not saved. Your previous results are unchanged; retry.',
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
      <Text style={{ fontSize: 26, fontWeight: '700' }}>Test the app</Text>
      <Text>
        One consolidated owner checklist. Test whenever you are ready; no
        acknowledgement is needed between development tasks. Results stay on
        this device for your account.
      </Text>
      <Text>
        Mark a result only after doing its steps. iPhone checks require the
        physical device; browser automation does not pass them. Completing work
        or Events records real history, so use test records where appropriate.
      </Text>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {!value && !error ? (
        <ActivityIndicator accessibilityLabel="Loading validation" />
      ) : null}
      {!value && error ? (
        <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
          <ButtonText>Reload validation</ButtonText>
        </Button>
      ) : null}
      {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}
      {value ? (
        <>
          <Text>
            {ownerChecks.filter((c) => value[c.id]?.status === 'passed').length}{' '}
            of {ownerChecks.length} owner checks passed
          </Text>
          {[...new Set(ownerChecks.map((c) => c.group))].map((group) => (
            <Disclosure
              key={group}
              title={group}
              expanded={open === group}
              onToggle={() => setOpen(open === group ? null : group)}
            >
              {ownerChecks
                .filter((c) => c.group === group)
                .map((check) => (
                  <View key={check.id} style={{ gap: 10, marginBottom: 24 }}>
                    <Text style={{ fontWeight: '700' }}>
                      {check.title}
                      {check.deviceOnly ? ' (iPhone)' : ''}
                    </Text>
                    <Text>{check.steps}</Text>
                    <Text>
                      Owner result:{' '}
                      {statusLabel[value[check.id]?.status ?? 'pending']}
                    </Text>
                    <Button
                      tone="secondary"
                      onPress={() => router.push(check.route)}
                    >
                      <ButtonText>Open {check.title}</ButtonText>
                    </Button>
                    <View
                      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
                    >
                      {(['passed', 'needs_work', 'pending'] as const).map(
                        (status) => (
                          <Button
                            key={status}
                            tone="secondary"
                            disabled={
                              busy ||
                              (value[check.id]?.status ?? 'pending') === status
                            }
                            accessibilityLabel={`${check.title}: mark ${statusLabel[status]}`}
                            onPress={() => void mark(check.id, status)}
                          >
                            <ButtonText>{statusLabel[status]}</ButtonText>
                          </Button>
                        ),
                      )}
                    </View>
                  </View>
                ))}
            </Disclosure>
          ))}
        </>
      ) : null}
    </FormScrollView>
  );
}
