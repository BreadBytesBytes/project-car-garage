import assert from 'node:assert/strict';
import test from 'node:test';
import { toggleVoicePlayback } from '../apps/mobile/src/services/voicePlayback.ts';

const paused = {
  playing: false,
  didJustFinish: false,
  currentTime: 2,
  duration: 10,
};

test('voice playback pauses and resumes without losing position', async () => {
  const calls = [];
  const player = {
    pause() {
      calls.push('pause');
    },
    play() {
      calls.push('play');
    },
    async seekTo() {
      assert.fail('resume must not reset position');
    },
  };
  await toggleVoicePlayback(player, { ...paused, playing: true });
  await toggleVoicePlayback(player, paused);
  assert.deepEqual(calls, ['pause', 'play']);
});

test('completed voice notes seek to the beginning before replay', async () => {
  for (const status of [
    { ...paused, didJustFinish: true },
    { ...paused, currentTime: 10 },
  ]) {
    const calls = [];
    await toggleVoicePlayback(
      {
        pause() {
          assert.fail('not playing');
        },
        play() {
          calls.push('play');
        },
        async seekTo(time) {
          calls.push(['seek', time]);
        },
      },
      status,
    );
    assert.deepEqual(calls, [['seek', 0], 'play']);
  }
});

test('failed voice replay propagates the error rather than pretending playback started', async () => {
  await assert.rejects(
    () =>
      toggleVoicePlayback(
        {
          pause() {},
          play() {
            assert.fail('do not play after seek failure');
          },
          async seekTo() {
            throw new Error('Source unavailable');
          },
        },
        { ...paused, didJustFinish: true },
      ),
    /Source unavailable/,
  );
});
