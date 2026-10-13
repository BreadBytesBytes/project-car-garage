import {
  serviceFailure,
  serviceSuccess,
  type Attachment,
  type AttachmentService,
  type HistoryEntityType,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';

export type AttachmentRow = {
  id: string;
  owner_id: string;
  inbox_item_id: string | null;
  issue_id?: string | null;
  vehicle_id: string | null;
  entity_type: HistoryEntityType;
  entity_id: string;
  attachment_type: Attachment['type'];
  storage_path: string;
  mime_type: string;
  size_bytes: number | null;
  created_at: string;
};

export function mapAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id as Uuid,
    ownerId: row.owner_id as Uuid,
    inboxItemId: row.inbox_item_id as Uuid | null,
    issueId: (row.issue_id ?? null) as Uuid | null,
    vehicleId: row.vehicle_id as Uuid | null,
    entityType: row.entity_type,
    entityId: row.entity_id as Uuid,
    type: row.attachment_type,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at as UtcTimestamp,
  };
}

async function readLocalFile(uri: string) {
  const { Platform } = await import('react-native');
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error('Unable to read local media.');
    return response.arrayBuffer();
  }
  const { File: ExpoFile } = await import('expo-file-system');
  return new ExpoFile(uri).arrayBuffer();
}

function safeFileName(value: string) {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-120);
  return cleaned || 'attachment';
}

export class SupabaseAttachmentService implements AttachmentService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async upload(input: Parameters<AttachmentService['upload']>[0]) {
    const { data: authData, error: authError } =
      await this.client.auth.getUser();
    if (authError || !authData.user) {
      return serviceFailure(
        'UNAUTHENTICATED',
        'Sign in to upload attachments.',
      );
    }

    const storagePath = `${authData.user.id}/${input.id}/${safeFileName(input.fileName)}`;
    let bytes: ArrayBuffer;
    try {
      bytes = await readLocalFile(input.localUri);
    } catch {
      return serviceFailure(
        'UNAVAILABLE',
        'The local attachment could not be read.',
      );
    }

    const { error: uploadError } = await this.client.storage
      .from('garage-media')
      .upload(storagePath, bytes, {
        contentType: input.mimeType,
        upsert: true,
      });
    if (uploadError) {
      return serviceFailure('UNAVAILABLE', 'Upload will retry when online.');
    }

    const { data, error } = await this.client.rpc('register_inbox_attachment', {
      requested_attachment_id: input.id,
      requested_inbox_item_id: input.inboxItemId,
      requested_attachment_type: input.type,
      requested_storage_path: storagePath,
      requested_mime_type: input.mimeType,
      requested_size_bytes: input.sizeBytes,
    });
    if (error || !data) {
      return serviceFailure(
        'UNEXPECTED',
        'Attachment upload could not be saved.',
      );
    }
    return serviceSuccess(mapAttachment(data as AttachmentRow));
  }

  async linkToEntity(
    attachmentId: Uuid,
    entityType: HistoryEntityType,
    entityId: Uuid,
  ) {
    const { data, error } = await this.client.rpc('link_attachment_to_entity', {
      requested_attachment_id: attachmentId,
      requested_entity_type: entityType,
      requested_entity_id: entityId,
    });
    if (error || !data) {
      return serviceFailure(
        error?.code === 'P0002' ? 'NOT_FOUND' : 'UNEXPECTED',
        'Attachment link could not be saved.',
      );
    }
    return serviceSuccess(mapAttachment(data as AttachmentRow));
  }
}
