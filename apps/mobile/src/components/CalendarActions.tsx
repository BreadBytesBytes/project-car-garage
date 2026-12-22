import type { CalendarSource } from '@project-car-garage/domain';
import { Button, ButtonText } from '@project-car-garage/ui';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { DeviceCalendarService } from '../services/calendar';
import { calendarDevice } from '../services/calendarDevice';
import { devicePreferences } from '../services/devicePreferences';

export default function CalendarActions({
  source,
  disabled = false,
}: {
  source: CalendarSource;
  disabled?: boolean;
}) {
  const { session } = useAuth();
  const owner = session?.user.id;
  const [linked, setLinked] = useState(false),
    [missing, setMissing] = useState(false),
    [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (owner && Platform.OS !== 'web')
      void new DeviceCalendarService(calendarDevice, devicePreferences)
        .link(owner, source)
        .then((id) => {
          if (active) setLinked(!!id);
        })
        .catch(() => {
          if (active) setMessage('Calendar link could not be loaded.');
        });
    return () => {
      active = false;
    };
    // Calendar identity is stable while metadata is edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, source.id, source.kind]);
  async function save() {
    if (!owner || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await new DeviceCalendarService(
        calendarDevice,
        devicePreferences,
      ).save(owner, source);
      if (!result.ok) {
        setMessage(result.error.message);
        setMissing(result.error.code === 'NOT_FOUND');
        return;
      }
      if (result.data.id) setLinked(true);
      setMessage(
        result.data.status === 'canceled'
          ? 'Calendar action canceled.'
          : result.data.status === 'opened'
            ? Platform.OS === 'web'
              ? 'Calendar file downloaded. Import it into your calendar.'
              : 'Calendar opened. Save or cancel there; check existing entries before adding again.'
            : result.data.status === 'updated'
              ? 'Calendar entry updated.'
              : 'Calendar entry saved.',
      );
    } catch {
      setMessage(
        'Calendar action could not be confirmed. Check your calendar before retrying.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function forget() {
    if (!owner) return;
    try {
      await new DeviceCalendarService(calendarDevice, devicePreferences).forget(
        owner,
        source,
      );
      setLinked(false);
      setMissing(false);
      setMessage(null);
    } catch {
      setMessage('Unable to forget the calendar link.');
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Button
        tone="secondary"
        disabled={disabled || busy || !owner}
        onPress={() => void save()}
      >
        <ButtonText>
          {Platform.OS === 'web'
            ? 'Add to Calendar (.ics)'
            : linked
              ? 'Update calendar entry'
              : 'Add to Calendar'}
        </ButtonText>
      </Button>
      {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
      {missing ? (
        <Button tone="secondary" disabled={busy} onPress={() => void forget()}>
          <ButtonText>Forget missing calendar link</ButtonText>
        </Button>
      ) : null}
    </View>
  );
}
