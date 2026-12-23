import type { Attachment } from '@project-car-garage/domain';
import { Button, ButtonText, tokens } from '@project-car-garage/ui';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';

import { supabase } from '../lib/supabase';
import { toggleVoicePlayback } from '../services/voicePlayback';
import VoiceTranscript from './VoiceTranscript';

export function SavedAttachmentPreview({
  attachment,
}: {
  attachment: Attachment;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const player = useAudioPlayer(attachment.type === 'audio' ? url : null);
  const status = useAudioPlayerStatus(player);
  const displayError =
    error ||
    (url && attachment.type === 'audio' && status.error
      ? 'Unable to play this voice note. Retry loading the attachment.'
      : null);
  useEffect(() => {
    let active = true;
    void supabase?.storage
      .from('garage-media')
      .createSignedUrl(attachment.storagePath, 3600)
      .then((result) => {
        if (!active) return;
        if (result.error) setError('Unable to load attachment.');
        else setUrl(result.data.signedUrl);
      })
      .catch(() => {
        if (active) setError('Unable to load attachment.');
      });
    return () => {
      active = false;
    };
  }, [attachment.storagePath, retry]);
  return (
    <View>
      {displayError ? (
        <>
          <Text accessibilityRole="alert">{displayError}</Text>
          <Button
            onPress={() => {
              setUrl(null);
              setError(null);
              setRetry(retry + 1);
            }}
            style={{ minHeight: 48 }}
          >
            <ButtonText>Retry attachment</ButtonText>
          </Button>
        </>
      ) : !url ? (
        <Text>Loading attachment…</Text>
      ) : attachment.type === 'photo' ? (
        <Image
          accessibilityLabel="Work Record photo"
          onError={() => setError('Unable to load attachment.')}
          source={{ uri: url }}
          style={{ height: 220, width: '100%', borderRadius: tokens.radius }}
        />
      ) : (
        <Button
          accessibilityLabel={
            attachment.type === 'audio'
              ? status.playing
                ? 'Pause voice note'
                : 'Play voice note'
              : 'Open attachment'
          }
          onPress={() => {
            if (attachment.type === 'audio') {
              void toggleVoicePlayback(player, status).catch(() =>
                setError('Unable to play this voice note.'),
              );
            } else
              void Linking.openURL(url).catch(() =>
                setError('Unable to open attachment.'),
              );
          }}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <ButtonText>
            {attachment.type === 'audio'
              ? status.playing
                ? 'Pause voice note'
                : 'Play voice note'
              : 'Open attachment'}
          </ButtonText>
        </Button>
      )}
      {attachment.type === 'audio' ? (
        <VoiceTranscript key={attachment.id} attachmentId={attachment.id} />
      ) : null}
    </View>
  );
}
