import { Platform } from 'react-native';
import type { GarageReminder } from '@project-car-garage/domain';
import { devicePreferences } from './devicePreferences';
import type { ReminderDevice } from './reminders';

async function notifications() {
  if (Platform.OS === 'web')
    throw Error('Local notifications require a native device.');
  return import('expo-notifications');
}
export const notificationDevice: ReminderDevice = {
  async permission(request) {
    const api = await notifications();
    if (Platform.OS === 'android')
      await api.setNotificationChannelAsync('garage-reminders', {
        name: 'Garage reminders',
        importance: api.AndroidImportance.DEFAULT,
      });
    const current = await api.getPermissionsAsync();
    const permission =
      request && !current.granted && current.canAskAgain
        ? await api.requestPermissionsAsync({
            ios: { allowAlert: true, allowBadge: false, allowSound: false },
          })
        : current;
    return permission.granted;
  },
  async enabled(ownerId) {
    if (Platform.OS === 'web') return false;
    return (
      (await devicePreferences.get(ownerId, 'reminders-enabled')) === 'true'
    );
  },
  async setEnabled(ownerId, enabled) {
    await devicePreferences.set(ownerId, 'reminders-enabled', String(enabled));
  },
  async scheduled() {
    if (Platform.OS === 'web') return [];
    const api = await notifications();
    return (await api.getAllScheduledNotificationsAsync()).flatMap((item) => {
      const data = item.content.data;
      return data?.app === 'project-car-garage' &&
        typeof data.ownerId === 'string' &&
        typeof data.fireAt === 'string'
        ? [
            {
              identifier: item.identifier,
              ownerId: data.ownerId,
              fireAt: data.fireAt,
            },
          ]
        : [];
    });
  },
  async schedule(reminder: GarageReminder) {
    const api = await notifications();
    await api.scheduleNotificationAsync({
      identifier: reminder.identifier,
      content: {
        title: 'Garage reminder',
        body: reminder.body,
        sound: false,
        data: {
          app: 'project-car-garage',
          ownerId: reminder.ownerId,
          entityId: reminder.entityId,
          category: reminder.category,
          fireAt: reminder.fireAt,
        },
      },
      trigger: {
        type: api.SchedulableTriggerInputTypes.DATE,
        date: new Date(reminder.fireAt),
        channelId: 'garage-reminders',
      },
    });
  },
  async cancel(identifier) {
    const api = await notifications();
    await api.cancelScheduledNotificationAsync(identifier);
  },
};
export async function listenForReminders(
  receive: (data: unknown) => void,
  allow: (data: unknown) => boolean,
) {
  if (Platform.OS === 'web') return () => {};
  const api = await notifications();
  api.setNotificationHandler({
    handleNotification: async (notification) => ({
      shouldShowBanner: allow(notification.request.content.data),
      shouldShowList: allow(notification.request.content.data),
      shouldSetBadge: false,
      shouldPlaySound: false,
    }),
  });
  const subscription = api.addNotificationResponseReceivedListener((response) =>
    receive(response.notification.request.content.data),
  );
  const previous = await api.getLastNotificationResponseAsync();
  if (previous) {
    receive(previous.notification.request.content.data);
    await api.clearLastNotificationResponseAsync();
  }
  return () => subscription.remove();
}
