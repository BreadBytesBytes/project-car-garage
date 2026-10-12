import {
  serviceFailure,
  serviceSuccess,
  type Attachment,
  type AttachmentService,
  type UtcTimestamp,
  type Uuid,
} from '@project-car-garage/domain';
import type { SupabaseClient } from '@supabase/supabase-js';
import { File as ExpoFile } from 'expo-file-system';
import { Platform } from 'react-native';

type AttachmentRow = {
  id: string;
  owner_id: string;
  inbox_item_id: string;
  issue_id?: string | null;
  vehicle_id: string | null;
  attachment_type: Attachment['type'];
  storage_path: string;
  mime_type: string;
  size_bytes: number | null;
  created_at: string;
};

function mapAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id as Uuid,
    ownerId: row.owner_id as Uuid,
    inboxItemId: row.inbox_item_id as Uuid,
    issueId: (row.issue_id ?? null) as Uuid | null,
    vehicleId: row.vehicle_id as Uuid | null,
    type: row.attachment_type,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at as UtcTimestamp,
  };
}

async function readLocalFile(uri: string) {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error('Unable to read local media.');
    return response.arrayBuffer();
  }
  return new ExpoFile(uri).arrayBuffer();
}

function safeFileName(value: string) {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-120);
  return cleaned || 'attachment';
}

export class SupabaseAttachmentService implements AttachmentService {
  constructor(private readonly client: SupabaseClient) {}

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
}
