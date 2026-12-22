import {
  notificationPreset,
  type NotificationPreferences,
  type NotificationPreset,
  type ReminderCategory,
  type Uuid,
} from '@project-car-garage/domain';
import {
  Button,
  ButtonText,
  Disclosure,
  FormScrollView,
  tokens,
} from '@project-car-garage/ui';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { notificationDevice } from '../services/notificationDevice';
import { SupabaseReminderService } from '../services/reminders';

export default function NotificationsScreen() {
  const { session } = useAuth();
  const [preferences, setPreferences] = useState<NotificationPreferences>(
    notificationPreset('normal'),
  );
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [enabled, setEnabled] = useState(false),
    [advanced, setAdvanced] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [retry, setRetry] = useState(0);
  const ownerId = session?.user.id as Uuid | undefined;
  const actor = useRef(ownerId);
  useEffect(() => {
    actor.current = ownerId;
    return () => {
      actor.current = undefined;
    };
  }, [ownerId]);
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase || !ownerId) {
        setLoading(false);
        setError('Sign in to manage notification preferences.');
        return;
      }
      setLoading(true);
      setBusy(false);
      setNotice(null);
      setError(null);
      setLoaded(false);
      try {
        const [result, on] = await Promise.all([
          new SupabaseReminderService(
            supabase,
            notificationDevice,
          ).preferences(),
          notificationDevice.enabled(ownerId),
        ]);
        if (!active) return;
        if (result.ok) {
          setPreferences(result.data);
          setLoaded(true);
        } else setError(result.error.message);
        setEnabled(on);
      } catch {
        if (active) setError('Unable to load notification preferences.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [ownerId, retry]);
  async function perform(action: 'save' | 'enable' | 'disable' | 'refresh') {
    if (!supabase || !ownerId || busy || !loaded) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const isCurrent = () => actor.current === ownerId;
    try {
      const service = new SupabaseReminderService(supabase, notificationDevice);
      if (action === 'enable') {
        const saved = await service.savePreferences(preferences);
        if (!isCurrent()) return;
        if (!saved.ok) {
          setError(saved.error.message);
          return;
        }
      }
      const result =
        action === 'save'
          ? await service.savePreferences(preferences)
          : action === 'enable'
            ? await service.enable(ownerId)
            : action === 'disable'
              ? await service.disable(ownerId)
              : await service.synchronize(ownerId, isCurrent);
      if (!isCurrent()) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (action === 'enable') setEnabled(true);
      if (action === 'disable') setEnabled(false);
      if ((action === 'save' && enabled) || action === 'enable') {
        const synced = await service.synchronize(ownerId, isCurrent);
        if (!isCurrent()) return;
        if (!synced.ok) {
          setNotice('Preferences saved.');
          setError(synced.error.message);
          return;
        }
      }
      setNotice(
        action === 'save'
          ? 'Preferences saved.'
          : action === 'enable'
            ? 'Device reminders enabled.'
            : action === 'disable'
              ? 'Device reminders disabled.'
              : `${result.data} reminders scheduled.`,
      );
    } catch {
      if (!isCurrent()) return;
      setError(
        'The change could not be confirmed. Your selections are retained; retry when connected.',
      );
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }
  return (
    <FormScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
    >
      <Text
        style={{ fontSize: 26, fontWeight: '700', color: tokens.colors.text }}
      >
        Notifications
      </Text>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading notification preferences" />
      ) : !loaded ? (
        <>
          <Text accessibilityRole="alert">{error}</Text>
          <Button tone="secondary" onPress={() => setRetry(retry + 1)}>
            <ButtonText>Retry preferences</ButtonText>
          </Button>
        </>
      ) : (
        <>
          <Text>
            Choose reminders for your garage. Permission is requested only when
            you enable this device.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(
              ['minimal', 'normal', 'detailed', 'off'] as NotificationPreset[]
            ).map((preset) => (
              <Button
                key={preset}
                tone="selection"
                disabled={busy}
                accessibilityState={{ selected: preferences.preset === preset }}
                onPress={() => setPreferences(notificationPreset(preset))}
              >
                <ButtonText>
                  {preset[0].toUpperCase() + preset.slice(1)}
                </ButtonText>
              </Button>
            ))}
          </View>
          <Text>
            {preferences.preset === 'minimal'
              ? 'Event day-before and dated work reminders.'
              : preferences.preset === 'normal'
                ? 'Event, dated work, confirmed blocker and maintenance reminders.'
                : preferences.preset === 'detailed'
                  ? 'Normal reminders plus week-before Event preparation.'
                  : 'All garage reminders are off.'}
          </Text>
          <Disclosure
            title="Reminder categories"
            expanded={advanced}
            onToggle={() => setAdvanced(!advanced)}
          >
            {(
              [
                'maintenance',
                'events',
                'blockers',
                'work',
              ] as ReminderCategory[]
            ).map((category) => (
              <Button
                key={category}
                tone="selection"
                disabled={busy || preferences.preset === 'off'}
                accessibilityState={{ selected: preferences[category] }}
                onPress={() =>
                  setPreferences({
                    ...preferences,
                    [category]: !preferences[category],
                  })
                }
              >
                <ButtonText>{category}</ButtonText>
              </Button>
            ))}
          </Disclosure>
          {error ? (
            <Text
              accessibilityRole="alert"
              style={{ color: tokens.colors.danger }}
            >
              {error}
            </Text>
          ) : null}
          {notice ? (
            <Text accessibilityLiveRegion="polite">{notice}</Text>
          ) : null}
          <Button
            tone="primary"
            disabled={busy}
            onPress={() => void perform('save')}
          >
            <ButtonText>Save notification preferences</ButtonText>
          </Button>
          {Platform.OS === 'web' ? (
            <Text>
              Device reminders are available in the iPhone/Android app. You can
              save preferences here.
            </Text>
          ) : (
            <>
              <Button
                tone="secondary"
                disabled={busy || (!enabled && preferences.preset === 'off')}
                onPress={() => void perform(enabled ? 'disable' : 'enable')}
              >
                <ButtonText>
                  {enabled
                    ? 'Disable reminders on this device'
                    : 'Enable reminders on this device'}
                </ButtonText>
              </Button>
              {enabled ? (
                <Button
                  tone="secondary"
                  disabled={busy}
                  onPress={() => void perform('refresh')}
                >
                  <ButtonText>Refresh device reminders</ButtonText>
                </Button>
              ) : null}
              <Button
                tone="secondary"
                onPress={() =>
                  void Linking.openSettings().catch(() =>
                    setError('Unable to open device settings.'),
                  )
                }
              >
                <ButtonText>Open device notification settings</ButtonText>
              </Button>
              <Text>
                Reminders refresh when this app is opened or garage records
                change here. Maintenance uses recorded facts. Missed reminder
                times are not replayed.
              </Text>
            </>
          )}
          <Button
            tone="secondary"
            disabled={busy}
            onPress={() => setRetry(retry + 1)}
          >
            <ButtonText>Reload preferences</ButtonText>
          </Button>
        </>
      )}
    </FormScrollView>
  );
}
