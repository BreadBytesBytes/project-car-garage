import {
  eventPhaseLabels,
  eventTypeLabels,
  parseUtcTimestamp,
  serviceFailure,
  serviceSuccess,
  type CreateEventInput,
  type CompleteEventInput,
  type EventChecklistItem,
  type EventDetail,
  type EventFields,
  type EventService,
  type EventTemplate,
  type GarageEvent,
  type SaveEventChecklistInput,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requestReminderRefresh } from './reminderRefresh.ts';

function validateFields(input: EventFields) {
  if (!input.name.trim() || input.name.trim().length > 200)
    return serviceFailure(
      'VALIDATION',
      'Enter an Event name (up to 200 characters).',
      'name',
    );
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.eventOn) ||
    input.eventOn > '9999-12-30' ||
    !parseUtcTimestamp(`${input.eventOn}T00:00:00Z`).ok
  )
    return serviceFailure(
      'VALIDATION',
      'Choose a valid Event date from the calendar.',
      'eventOn',
    );
  if (!Object.hasOwn(eventTypeLabels, input.type))
    return serviceFailure('VALIDATION', 'Choose an Event type.', 'type');
  if ((input.venue?.trim().length ?? 0) > 200)
    return serviceFailure(
      'VALIDATION',
      'Keep the venue under 201 characters.',
      'venue',
    );
  if ((input.notes?.length ?? 0) > 10000)
    return serviceFailure(
      'VALIDATION',
      'Keep Event notes under 10,001 characters.',
      'notes',
    );
  if (
    input.url?.trim() &&
    (input.url.trim().length > 2048 ||
      !/^https?:\/\/[^\s]+$/.test(input.url.trim()))
  )
    return serviceFailure(
      'VALIDATION',
      'Enter a valid HTTP(S) Event URL (up to 2,048 characters).',
      'url',
    );
  return null;
}
function fields(input: EventFields) {
  return {
    event_name: input.name.trim(),
    event_type: input.type,
    event_on: input.eventOn,
    event_venue: input.venue?.trim() || null,
    event_url: input.url?.trim() || null,
    event_notes: input.notes?.trim() || null,
  };
}
function failure(error: { code?: string } | null) {
  if (error?.code === 'P0001' || error?.code === '23505')
    return serviceFailure(
      'CONFLICT',
      'Event changed. Cancel this edit and reload; check whether an earlier save succeeded.',
    );
  if (error?.code === 'P0002')
    return serviceFailure('NOT_FOUND', 'Event, Vehicle or Task not found.');
  if (error?.code === '42501')
    return serviceFailure('FORBIDDEN', 'You cannot access this Event.');
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23'))
    return serviceFailure(
      'VALIDATION',
      'Check the Event, date, checklist and Vehicle context.',
    );
  return serviceFailure(
    'UNAVAILABLE',
    'Events are unavailable. Check your connection and retry.',
  );
}
export class SupabaseEventService implements EventService {
  private readonly client: SupabaseClient;
  constructor(client: SupabaseClient) {
    this.client = client;
  }
  private async detail(name: string, args: Record<string, unknown>) {
    const { data, error } = await this.client.rpc(name, args);
    if (!error && data && name !== 'get_event_detail') requestReminderRefresh();
    return error || !data
      ? failure(error)
      : serviceSuccess(data as EventDetail);
  }
  completeEvent(eventId: Uuid, input: CompleteEventInput) {
    if (
      !input.completionId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn) ||
      !parseUtcTimestamp(`${input.occurredOn}T00:00:00Z`).ok ||
      typeof input.motorsport !== 'boolean' ||
      (input.notes?.length ?? 0) > 10000
    )
      return Promise.resolve(
        serviceFailure(
          'VALIDATION',
          'Choose the actual Event date and review the activity and notes.',
        ),
      );
    return this.detail('complete_event', {
      requested_event_id: eventId,
      requested_completion_id: input.completionId,
      expected_revision: input.revision,
      actual_event_on: input.occurredOn,
      motorsport_usage: input.motorsport,
      completion_notes: input.notes?.trim() || null,
    });
  }
  setChecklistStatus(
    eventId: Uuid,
    itemId: Uuid,
    revision: number,
    status: EventChecklistItem['status'],
  ) {
    if (!['pending', 'completed', 'skipped'].includes(status))
      return Promise.resolve(
        serviceFailure('VALIDATION', 'Choose a checklist status.'),
      );
    return this.detail('set_event_checklist_status', {
      requested_event_id: eventId,
      requested_item_id: itemId,
      expected_revision: revision,
      item_status: status,
    });
  }
  async listTemplates() {
    const { data, error } = await this.client.rpc('get_event_templates');
    return error || !data
      ? failure(error)
      : serviceSuccess(data as EventTemplate[]);
  }
  async listEvents(vehicleId?: Uuid) {
    const { data, error } = await this.client.rpc('get_events', {
      requested_vehicle_id: vehicleId ?? null,
    });
    return error || !data
      ? failure(error)
      : serviceSuccess(data as GarageEvent[]);
  }
  getEvent(eventId: Uuid) {
    return this.detail('get_event_detail', { requested_event_id: eventId });
  }
  createEvent(input: CreateEventInput) {
    const validation = validateFields(input);
    if (validation) return Promise.resolve(validation);
    return this.detail('create_event', {
      requested_event_id: input.id,
      requested_vehicle_id: input.vehicleId,
      requested_template_id: input.templateId,
      ...fields(input),
    });
  }
  updateEvent(eventId: Uuid, revision: number, input: EventFields) {
    const validation = validateFields(input);
    if (validation) return Promise.resolve(validation);
    return this.detail('update_event', {
      requested_event_id: eventId,
      expected_revision: revision,
      ...fields(input),
    });
  }
  saveChecklistItem(
    eventId: Uuid,
    revision: number,
    input: SaveEventChecklistInput,
  ) {
    if (
      !input.title.trim() ||
      input.title.trim().length > 200 ||
      !Object.hasOwn(eventPhaseLabels, input.phase) ||
      !['pending', 'completed', 'skipped'].includes(input.status)
    )
      return Promise.resolve(
        serviceFailure(
          'VALIDATION',
          'Enter a checklist title, phase and status.',
        ),
      );
    return this.detail('save_event_checklist_item', {
      requested_event_id: eventId,
      expected_revision: revision,
      requested_item_id: input.id,
      item_title: input.title.trim(),
      item_phase: input.phase,
      item_status: input.status,
    });
  }
  setBlocker(eventId: Uuid, taskId: Uuid, confirmed: boolean) {
    return this.detail('set_event_task_blocker', {
      requested_event_id: eventId,
      requested_task_id: taskId,
      confirmed,
    });
  }
  setCanceled(eventId: Uuid, canceled: boolean) {
    return this.detail('set_event_canceled', {
      requested_event_id: eventId,
      canceled,
    });
  }
}
