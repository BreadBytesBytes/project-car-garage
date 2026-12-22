import { reminderDestination, type Uuid } from '@project-car-garage/domain';
import { usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import {
  notificationDevice,
  listenForReminders,
} from '../services/notificationDevice';
import { SupabaseReminderService } from '../services/reminders';
import {
  onReminderRefresh,
  requestReminderRefresh,
} from '../services/reminderRefresh';

export default function NotificationCoordinator() {
  const { session } = useAuth();
  const ownerId = session?.user.id;
  const navigation = useRootNavigationState();
  const router = useRouter();
  const pathname = usePathname();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!ownerId || !supabase || !navigation?.key) return;
    let active = true,
      queued = false;
    let stopListening: (() => void) | undefined;
    const service = new SupabaseReminderService(supabase, notificationDevice);
    const enqueue = (work: () => Promise<unknown>) => {
      queue.current = queue.current
        .catch(() => undefined)
        .then(work)
        .catch(() => undefined);
    };
    function refresh() {
      if (queued) return;
      queued = true;
      enqueue(async () => {
        queued = false;
        if (active) await service.synchronize(ownerId as Uuid, () => active);
      });
    }
    enqueue(async () => {
      if (!active) return;
      const stop = await listenForReminders(
        (data) => {
          const destination = active
            ? reminderDestination(data, ownerId)
            : null;
          if (destination) router.push(destination);
        },
        (data) => active && reminderDestination(data, ownerId) !== null,
      );
      if (active) stopListening = stop;
      else stop();
      if (active) await service.synchronize(ownerId as Uuid, () => active);
    });
    const stopRefresh = onReminderRefresh(refresh);
    const state = AppState.addEventListener('change', (value) => {
      if (value === 'active') refresh();
    });
    return () => {
      active = false;
      stopListening?.();
      stopRefresh();
      state.remove();
      enqueue(() => service.cancelOwner(ownerId));
    };
  }, [ownerId, navigation?.key, router]);
  useEffect(() => {
    requestReminderRefresh();
  }, [pathname]);
  return null;
}
