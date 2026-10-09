import type { Uuid } from '@project-car-garage/domain';
import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';

import {
  localAttachmentStore,
  type LocalAttachment,
} from '../services/attachmentQueue';
import { preserveLocalMedia } from '../services/mediaFiles';

type Props = {
  attachments: readonly LocalAttachment[];
  vehicleId?: Uuid;
  onAdded(attachment: LocalAttachment): void;
  onRemoved(id: Uuid): void;
  onError(message: string): void;
};

const recordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  directory: 'document' as const,
};

export function QuickAddMedia({
  attachments,
  vehicleId,
  onAdded,
  onRemoved,
  onError,
}: Props) {
  const recorder = useAudioRecorder(recordingOptions);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [working, setWorking] = useState(false);

  async function savePhoto(asset: ImagePicker.ImagePickerAsset) {
    const id = randomUUID() as Uuid;
    const fileName = asset.fileName ?? `${id}.jpg`;
    const mimeType = asset.mimeType ?? 'image/jpeg';
    if (!mimeType.startsWith('image/')) {
      onError('Choose an image file.');
      return;
    }
    const localUri = await preserveLocalMedia(asset.uri, id, fileName);
    const attachment = await localAttachmentStore.add({
      id,
      type: 'photo',
      localUri,
      fileName,
      mimeType,
      sizeBytes: asset.fileSize ?? null,
      vehicleId: vehicleId ?? null,
    });
    onAdded(attachment);
  }

  async function choosePhoto(source: 'camera' | 'library') {
    onError('');
    setWorking(true);
    try {
      const permission =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        onError(
          source === 'camera'
            ? 'Camera permission is needed to take a photo.'
            : 'Photo permission is needed to choose a photo.',
        );
        return;
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: 'images',
              quality: 0.8,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: 'images',
              quality: 0.8,
            });
      if (!result.canceled) await savePhoto(result.assets[0]);
    } catch {
      onError('Unable to save that photo locally.');
    } finally {
      setWorking(false);
    }
  }

  async function startRecording() {
    onError('');
    setWorking(true);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        onError('Microphone permission is needed to record a voice note.');
        return;
      }
      await setAudioModeAsync({
        allowsBackgroundRecording: false,
        allowsRecording: true,
        interruptionMode: 'doNotMix',
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        shouldRouteThroughEarpiece: false,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      onError('Unable to start voice recording.');
    } finally {
      setWorking(false);
    }
  }

  async function stopRecording() {
    setWorking(true);
    try {
      await recorder.stop();
      const sourceUri = recorder.uri;
      if (!sourceUri) throw new Error('Recording is unavailable.');
      const id = randomUUID() as Uuid;
      const isWeb = Platform.OS === 'web';
      const fileName = `${id}.${isWeb ? 'webm' : 'm4a'}`;
      const localUri = await preserveLocalMedia(sourceUri, id, fileName);
      const attachment = await localAttachmentStore.add({
        id,
        type: 'audio',
        localUri,
        fileName,
        mimeType: isWeb ? 'audio/webm' : 'audio/mp4',
        sizeBytes: null,
        vehicleId: vehicleId ?? null,
      });
      onAdded(attachment);
      await setAudioModeAsync({
        allowsRecording: false,
        interruptionMode: 'mixWithOthers',
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        shouldRouteThroughEarpiece: false,
      });
    } catch {
      onError('Unable to save this voice note locally.');
    } finally {
      setWorking(false);
    }
  }

  async function remove(id: Uuid) {
    try {
      await localAttachmentStore.remove(id);
      onRemoved(id);
    } catch {
      onError('Unable to remove this attachment.');
    }
  }

  return (
    <View style={styles.section}>
      <Text style={styles.label}>Photos and voice notes (optional)</Text>
      <View style={styles.actions}>
        <MediaButton
          disabled={working || recorderState.isRecording}
          label="Choose photo"
          onPress={() => void choosePhoto('library')}
        />
        <MediaButton
          disabled={working || recorderState.isRecording}
          label="Take photo"
          onPress={() => void choosePhoto('camera')}
        />
        <MediaButton
          disabled={working}
          label={
            recorderState.isRecording
              ? `Stop recording (${Math.max(1, Math.round(recorderState.durationMillis / 1000))}s)`
              : 'Record voice note'
          }
          onPress={() =>
            void (recorderState.isRecording
              ? stopRecording()
              : startRecording())
          }
        />
      </View>
      {attachments.map((attachment) => (
        <LocalAttachmentPreview
          attachment={attachment}
          key={attachment.id}
          onRemove={() => void remove(attachment.id)}
          statusLabel="Saved locally · Pending Inbox save"
        />
      ))}
      <Text style={styles.helper}>
        Media is saved on this device first. It uploads privately after the
        Inbox item is saved.
      </Text>
    </View>
  );
}

function MediaButton({
  disabled,
  label,
  onPress,
}: {
  disabled: boolean;
  label: string;
  onPress(): void;
}) {
  return (
    <Button
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.mediaButton, disabled && styles.disabled]}
    >
      <ButtonText style={styles.mediaButtonText}>{label}</ButtonText>
    </Button>
  );
}

export function LocalAttachmentPreview({
  attachment,
  onRemove,
  statusLabel,
}: {
  attachment: LocalAttachment;
  onRemove?: () => void;
  statusLabel: string;
}) {
  const player = useAudioPlayer(
    attachment.type === 'audio' ? attachment.localUri : null,
  );
  const playerState = useAudioPlayerStatus(player);

  return (
    <View style={styles.preview}>
      {attachment.type === 'photo' ? (
        <Image
          accessibilityLabel="Attached photo preview"
          source={{ uri: attachment.localUri }}
          style={styles.photo}
        />
      ) : (
        <Button
          accessibilityLabel={
            playerState.playing ? 'Pause voice note' : 'Play voice note'
          }
          onPress={() => (playerState.playing ? player.pause() : player.play())}
          style={styles.playButton}
        >
          <ButtonText style={styles.mediaButtonText}>
            {playerState.playing ? 'Pause voice note' : 'Play voice note'}
          </ButtonText>
        </Button>
      )}
      <View style={styles.previewText}>
        <Text numberOfLines={1} style={styles.fileName}>
          {attachment.fileName}
        </Text>
        <Text style={styles.status}>{statusLabel}</Text>
      </View>
      {onRemove ? (
        <Button
          accessibilityLabel={`Remove ${attachment.type}`}
          onPress={onRemove}
          style={styles.removeButton}
        >
          <ButtonText style={styles.removeText}>Remove</ButtonText>
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  disabled: { opacity: 0.55 },
  fileName: { color: tokens.colors.text, fontSize: 14, fontWeight: '600' },
  helper: { color: tokens.colors.muted, fontSize: 13, lineHeight: 19 },
  label: { color: tokens.colors.text, fontSize: 15, fontWeight: '600' },
  mediaButton: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  mediaButtonText: {
    color: tokens.colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  photo: { borderRadius: 8, height: 64, width: 64 },
  playButton: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 10,
  },
  preview: {
    alignItems: 'center',
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    padding: 10,
  },
  previewText: { flex: 1, gap: 3 },
  removeButton: {
    backgroundColor: 'transparent',
    minHeight: 44,
    paddingHorizontal: 8,
  },
  removeText: { color: '#b91c1c', fontSize: 13, fontWeight: '700' },
  section: { gap: 10 },
  status: { color: tokens.colors.muted, fontSize: 12 },
});
