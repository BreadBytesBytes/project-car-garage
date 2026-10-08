import type { Uuid } from '@project-car-garage/domain';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export async function preserveLocalMedia(
  sourceUri: string,
  attachmentId: Uuid,
  fileName: string,
) {
  if (Platform.OS === 'web') {
    const response = await fetch(sourceUri);
    const blob = await response.blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () =>
        reject(new Error('Unable to preserve local media.'));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  }

  const directory = new Directory(Paths.document, 'garage-media');
  directory.create({ idempotent: true, intermediates: true });
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-100);
  const destination = new File(
    directory,
    `${attachmentId}-${safeName || 'attachment'}`,
  );
  await new File(sourceUri).copy(destination, { overwrite: true });
  return destination.uri;
}
