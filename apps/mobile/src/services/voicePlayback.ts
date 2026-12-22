import type { AudioPlayer, AudioStatus } from 'expo-audio';

export async function toggleVoicePlayback(
  player: Pick<AudioPlayer, 'pause' | 'play' | 'seekTo'>,
  status: Pick<
    AudioStatus,
    'playing' | 'didJustFinish' | 'currentTime' | 'duration'
  >,
) {
  if (status.playing) {
    player.pause();
    return;
  }
  if (
    status.didJustFinish ||
    (status.duration > 0 && status.currentTime >= status.duration)
  ) {
    await player.seekTo(0);
  }
  player.play();
}
