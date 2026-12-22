import {
  buildReminderPlan,
  serviceFailure,
  serviceSuccess,
  type GarageReminder,
  type NotificationPreferences,
  type ReminderContext,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseMaintenanceService } from './maintenanceRules.ts';
import { requestReminderRefresh } from './reminderRefresh.ts';

export interface ReminderDevice {
  permission(request: boolean): Promise<boolean>;
  enabled(ownerId: string): Promise<boolean>;
  setEnabled(ownerId: string, enabled: boolean): Promise<void>;
  scheduled(): Promise<
    readonly { identifier: string; ownerId: string; fireAt: string }[]
  >;
  schedule(reminder: GarageReminder): Promise<void>;
  cancel(identifier: string): Promise<void>;
}
let deviceQueue: Promise<unknown> = Promise.resolve();
function deviceJob<T>(work: () => Promise<T>) {
  const result = deviceQueue.catch(() => undefined).then(work);
  deviceQueue = result;
  return result;
}
export class SupabaseReminderService {
  private readonly client: SupabaseClient;
  private readonly device: ReminderDevice;
  constructor(client: SupabaseClient, device: ReminderDevice) {
    this.client = client;
    this.device = device;
  }
  async preferences() {
    const { data, error } = await this.client.rpc(
      'get_notification_preferences',
    );
    return error || !data
      ? serviceFailure(
          'UNAVAILABLE',
          'Notification preferences could not be loaded.',
        )
      : serviceSuccess(data as NotificationPreferences);
  }
  async savePreferences(value: NotificationPreferences) {
    if (
      !['minimal', 'normal', 'detailed', 'off'].includes(value.preset) ||
      ['maintenance', 'events', 'blockers', 'work'].some(
        (key) =>
          typeof value[key as keyof NotificationPreferences] !== 'boolean',
      )
    )
      return serviceFailure(
        'VALIDATION',
        'Choose a notification preset and categories.',
      );
    const { data, error } = await this.client.rpc(
      'save_notification_preferences',
      {
        preset: value.preset,
        maintenance_enabled: value.maintenance,
        events_enabled: value.events,
        blockers_enabled: value.blockers,
        work_enabled: value.work,
      },
    );
    if (error || !data)
      return serviceFailure(
        'UNAVAILABLE',
        'Preferences were not confirmed. Your choices are retained; retry when connected.',
      );
    requestReminderRefresh();
    return serviceSuccess(data as NotificationPreferences);
  }
  async enable(ownerId: Uuid) {
    try {
      if (!(await this.device.permission(true)))
        return serviceFailure(
          'FORBIDDEN',
          'Notifications were not enabled. Core garage features remain available. You can change permission in device settings.',
        );
      await this.device.setEnabled(ownerId, true);
      requestReminderRefresh();
      return serviceSuccess(undefined);
    } catch {
      return serviceFailure(
        'UNAVAILABLE',
        'Local notifications are unavailable here. Use a supported iOS/Android app build.',
      );
    }
  }
  cancelOwner(ownerId: string) {
    return deviceJob(() => this.cancelOwnerNow(ownerId));
  }
  private async cancelOwnerNow(ownerId: string) {
    const scheduled = await this.device.scheduled();
    for (const item of scheduled)
      if (item.ownerId === ownerId) await this.device.cancel(item.identifier);
  }
  async disable(ownerId: Uuid) {
    try {
      await this.device.setEnabled(ownerId, false);
      await this.cancelOwner(ownerId);
      return serviceSuccess(undefined);
    } catch {
      return serviceFailure(
        'UNAVAILABLE',
        'Could not clear device reminders. Turn off notification permission in device settings if needed.',
      );
    }
  }
  synchronize(ownerId: Uuid, isCurrent: () => boolean = () => true) {
    return deviceJob(() => this.synchronizeNow(ownerId, isCurrent));
  }
  private async synchronizeNow(ownerId: Uuid, isCurrent: () => boolean) {
    try {
      const enabled = await this.device.enabled(ownerId);
      if (!isCurrent()) return serviceSuccess(0);
      if (!enabled) {
        await this.cancelOwnerNow(ownerId);
        return serviceSuccess(0);
      }
      const preferences = await this.preferences();
      if (!preferences.ok) return preferences;
      if (preferences.data.preset === 'off') {
        await this.cancelOwnerNow(ownerId);
        return serviceSuccess(0);
      }
      if (!(await this.device.permission(false))) {
        await this.cancelOwnerNow(ownerId);
        return serviceFailure(
          'FORBIDDEN',
          'Notifications are disabled in device settings.',
        );
      }
      const { data, error } = await this.client.rpc('get_notification_context');
      if (error || !data)
        return serviceFailure(
          'UNAVAILABLE',
          'Reminder sources could not be loaded. Existing device reminders are retained.',
        );
      const context = data as ReminderContext;
      const maintenance = preferences.data.maintenance
        ? await Promise.all(
            context.vehicleIds.map(async (vehicleId) => ({
              vehicleId,
              result: await new SupabaseMaintenanceService(
                this.client,
              ).getMaintenanceStatus(vehicleId),
            })),
          )
        : [];
      if (maintenance.some((item) => !item.result.ok))
        return serviceFailure(
          'UNAVAILABLE',
          'Maintenance reminders could not be refreshed. Existing reminders are retained.',
        );
      if (!isCurrent()) return serviceSuccess(0);
      const desired = buildReminderPlan(
        ownerId,
        preferences.data,
        context,
        maintenance.flatMap((item) =>
          item.result.ok
            ? [{ vehicleId: item.vehicleId, items: item.result.data }]
            : [],
        ),
      );
      const existing = await this.device.scheduled();
      const desiredIds = new Set(desired.map((item) => item.identifier));
      for (const item of existing)
        if (item.ownerId === ownerId && !desiredIds.has(item.identifier))
          await this.device.cancel(item.identifier);
      for (const item of desired) {
        if (!isCurrent()) {
          await this.cancelOwnerNow(ownerId);
          return serviceSuccess(0);
        }
        const previous = existing.find(
          (old) =>
            old.identifier === item.identifier && old.ownerId === ownerId,
        );
        if (previous?.fireAt === item.fireAt) continue;
        if (previous) await this.device.cancel(previous.identifier);
        await this.device.schedule(item);
      }
      if (!isCurrent()) {
        await this.cancelOwnerNow(ownerId);
        return serviceSuccess(0);
      }
      return serviceSuccess(desired.length);
    } catch {
      return serviceFailure(
        'UNAVAILABLE',
        'Reminders could not be fully refreshed. Core workflows remain available; retry the refresh from Notifications.',
      );
    }
  }
}
