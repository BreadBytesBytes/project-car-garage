import {
  serviceFailure,
  serviceSuccess,
  type CaptureInboxItemInput,
  type InboxDestinationType,
  type InboxItem,
  type InboxService,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

type InboxRow = {
  id: string;
  garage_id: string;
  vehicle_id: string | null;
  event_id: string | null;
  work_plan_id: string | null;
  raw_text: string | null;
  attachment_ids: string[];
  saved_url: string | null;
  suggested_type: InboxItem['suggestedType'];
  suggested_component_area: string | null;
  classification_confidence: number | null;
  classification_method: InboxItem['classificationMethod'];
  status: InboxItem['status'];
  processed_destination_type: InboxItem['processedDestinationType'];
  created_at: string;
  updated_at: string;
  processed_at: string | null;
};

const destinationTypes: readonly InboxDestinationType[] = [
  'issue',
  'task',
  'part',
  'research',
  'note',
];

export function mapInboxItem(row: InboxRow): InboxItem {
  return {
    id: row.id as Uuid,
    garageId: row.garage_id as Uuid,
    vehicleId: row.vehicle_id as Uuid | null,
    eventId: row.event_id as Uuid | null,
    workPlanId: row.work_plan_id as Uuid | null,
    rawText: row.raw_text,
    attachmentIds: row.attachment_ids as Uuid[],
    savedUrl: row.saved_url,
    suggestedType: row.suggested_type,
    suggestedComponentArea: row.suggested_component_area,
    classificationConfidence: row.classification_confidence,
    classificationMethod: row.classification_method,
    status: row.status,
    processedDestinationType: row.processed_destination_type,
    createdAt: row.created_at as UtcTimestamp,
    updatedAt: row.updated_at as UtcTimestamp,
    processedAt: row.processed_at as UtcTimestamp | null,
  };
}

export function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function operationFailure(error: { code?: string } | null) {
  if (error?.code === '42501') {
    return serviceFailure('FORBIDDEN', 'You cannot access this inbox item.');
  }
  if (error?.code === 'P0002') {
    return serviceFailure('NOT_FOUND', 'Inbox item or context not found.');
  }
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) {
    return serviceFailure('VALIDATION', 'Check the captured item details.');
  }
  return serviceFailure('UNEXPECTED', 'The inbox operation failed.');
}

export class SupabaseInboxService implements InboxService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async capture(input: CaptureInboxItemInput) {
    const rawText = input.rawText?.trim();
    const savedUrl = input.savedUrl?.trim();
    if (!rawText && !savedUrl && !input.attachmentIds?.length) {
      return serviceFailure('VALIDATION', 'Add text, a URL, or an attachment.');
    }
    if (savedUrl && !isHttpUrl(savedUrl)) {
      return serviceFailure('VALIDATION', 'Enter a valid HTTP or HTTPS URL.');
    }

    const { data, error } = await this.client.rpc('capture_inbox_item', {
      capture_raw_text: rawText ?? null,
      context_vehicle_id: input.vehicleId ?? null,
      context_event_id: input.eventId ?? null,
      context_work_plan_id: input.workPlanId ?? null,
      capture_saved_url: savedUrl ?? null,
      capture_attachment_ids: [...(input.attachmentIds ?? [])],
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapInboxItem(data as InboxRow));
  }

  async list(includeCompleted = false) {
    const { data, error } = await this.client.rpc('get_inbox_items', {
      include_completed: includeCompleted,
    });
    return error
      ? operationFailure(error)
      : serviceSuccess((data as InboxRow[]).map(mapInboxItem));
  }

  async get(inboxItemId: Uuid) {
    const { data, error } = await this.client.rpc('get_inbox_item', {
      requested_inbox_item_id: inboxItemId,
    });
    if (error) return operationFailure(error);
    return data
      ? serviceSuccess(mapInboxItem(data as InboxRow))
      : serviceFailure('NOT_FOUND', 'Saved capture not found.');
  }

  async process(inboxItemId: Uuid, destinationType: InboxDestinationType) {
    if (!destinationTypes.includes(destinationType)) {
      return serviceFailure('VALIDATION', 'Choose a valid destination.');
    }
    const { data, error } = await this.client.rpc('process_inbox_item', {
      requested_inbox_item_id: inboxItemId,
      destination_type: destinationType,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapInboxItem(data as InboxRow));
  }

  async dismiss(inboxItemId: Uuid) {
    const { data, error } = await this.client.rpc('dismiss_inbox_item', {
      requested_inbox_item_id: inboxItemId,
    });
    return error || !data
      ? operationFailure(error)
      : serviceSuccess(mapInboxItem(data as InboxRow));
  }
}
