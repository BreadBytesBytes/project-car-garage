import type { ServiceResult, UtcTimestamp, Uuid } from './index';
import type { HistoryEntityType } from './history';

export type AttachmentType =
  'photo' | 'audio' | 'document' | 'receipt' | 'other';

export type Attachment = Readonly<{
  id: Uuid;
  ownerId: Uuid;
  inboxItemId: Uuid | null;
  issueId: Uuid | null;
  vehicleId: Uuid | null;
  entityType: HistoryEntityType;
  entityId: Uuid;
  type: AttachmentType;
  storagePath: string;
  mimeType: string;
  sizeBytes: number | null;
  createdAt: UtcTimestamp;
}>;

export type UploadAttachmentInput = Readonly<{
  id: Uuid;
  inboxItemId: Uuid;
  type: AttachmentType;
  localUri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
}>;

export interface AttachmentService {
  upload(input: UploadAttachmentInput): Promise<ServiceResult<Attachment>>;
  linkToEntity(
    attachmentId: Uuid,
    entityType: HistoryEntityType,
    entityId: Uuid,
  ): Promise<ServiceResult<Attachment>>;
}
