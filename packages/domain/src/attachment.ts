import type { ServiceResult, UtcTimestamp, Uuid } from './index';

export type AttachmentType = 'photo' | 'audio';

export type Attachment = Readonly<{
  id: Uuid;
  ownerId: Uuid;
  inboxItemId: Uuid;
  issueId: Uuid | null;
  vehicleId: Uuid | null;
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
}
