import type { SupabaseClient } from '@supabase/supabase-js';

import {
  localAttachmentStore,
  uploadPendingAttachments,
} from './attachmentQueue';
import { SupabaseAttachmentService } from './attachments';
import { SupabaseInboxService } from './inbox';
import {
  pendingInboxCaptureStore,
  retryPendingInboxCaptures,
} from './inboxQueue';

export async function syncPendingInbox(client: SupabaseClient) {
  const captures = await retryPendingInboxCaptures(
    new SupabaseInboxService(client),
    pendingInboxCaptureStore,
    async (item, input) => {
      await localAttachmentStore.attachToInbox(
        input.attachmentIds ?? [],
        item.id,
      );
    },
  );
  const attachments = await uploadPendingAttachments(
    new SupabaseAttachmentService(client),
    localAttachmentStore,
  );
  return { attachments, captures };
}
