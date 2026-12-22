import type { ServiceResult, UtcTimestamp, Uuid } from './index';

export type InboxItemStatus = 'active' | 'processed' | 'dismissed';
export type InboxDestinationType =
  'issue' | 'task' | 'part' | 'research' | 'note';
export type InboxClassificationMethod = 'none' | 'rules' | 'ai';

export type InboxItem = Readonly<{
  id: Uuid;
  garageId: Uuid;
  vehicleId: Uuid | null;
  eventId: Uuid | null;
  workPlanId: Uuid | null;
  rawText: string | null;
  attachmentIds: readonly Uuid[];
  savedUrl: string | null;
  suggestedType: InboxDestinationType | null;
  suggestedComponentArea: string | null;
  classificationConfidence: number | null;
  classificationMethod: InboxClassificationMethod;
  status: InboxItemStatus;
  processedDestinationType: InboxDestinationType | null;
  createdAt: UtcTimestamp;
  updatedAt: UtcTimestamp;
  processedAt: UtcTimestamp | null;
}>;

export type CaptureInboxItemInput = Readonly<{
  vehicleId?: Uuid;
  eventId?: Uuid;
  workPlanId?: Uuid;
  rawText?: string;
  attachmentIds?: readonly Uuid[];
  savedUrl?: string;
}>;

export interface InboxService {
  get(inboxItemId: Uuid): Promise<ServiceResult<InboxItem>>;
  capture(input: CaptureInboxItemInput): Promise<ServiceResult<InboxItem>>;
  list(
    includeCompleted?: boolean,
  ): Promise<ServiceResult<readonly InboxItem[]>>;
  process(
    inboxItemId: Uuid,
    destinationType: InboxDestinationType,
  ): Promise<ServiceResult<InboxItem>>;
  dismiss(inboxItemId: Uuid): Promise<ServiceResult<InboxItem>>;
}
