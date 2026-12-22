import type { Uuid } from './index';
export type NotificationPreset = 'minimal' | 'normal' | 'detailed' | 'off';
export type ReminderCategory = 'maintenance' | 'events' | 'blockers' | 'work';
export type NotificationPreferences = Readonly<{
  preset: NotificationPreset;
  maintenance: boolean;
  events: boolean;
  blockers: boolean;
  work: boolean;
}>;
export type ReminderContext = Readonly<{
  now: string;
  nextMorningAt: string;
  vehicleIds: readonly Uuid[];
  events: readonly Readonly<{
    id: Uuid;
    weekAt: string;
    beforeAt: string;
    dayAt: string;
    blockerCount: number;
  }>[];
  workPlans: readonly Readonly<{ id: Uuid; dayAt: string }>[];
}>;
export type GarageReminder = Readonly<{
  identifier: string;
  fireAt: string;
  category: ReminderCategory;
  entityId: Uuid;
  body: string;
  ownerId: Uuid;
}>;
export type ReminderDestination =
  | Readonly<{ pathname: '/events/[eventId]'; params: { eventId: Uuid } }>
  | Readonly<{
      pathname: '/work-plans/[workPlanId]';
      params: { workPlanId: Uuid };
    }>
  | Readonly<{
      pathname: '/vehicles/[vehicleId]/maintenance';
      params: { vehicleId: Uuid };
    }>;
