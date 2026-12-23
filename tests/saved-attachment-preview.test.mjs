import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);

test('saved voice playback errors expose a retry that reloads the signed source', async () => {
  const source = await readFile(
    new URL(
      '../apps/mobile/src/components/SavedAttachmentPreview.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const module = { exports: {} };
  const updates = [];
  let state = 0;
  const initial = ['https://example.test/expired-source', null, 0];
  const mocks = {
    react: {
      useEffect() {},
      useState() {
        const index = state++;
        return [initial[index], (value) => updates.push([index, value])];
      },
    },
    'react-native': { View: 'View', Text: 'Text', Image: 'Image', Linking: {} },
    'expo-audio': {
      useAudioPlayer() {
        return {};
      },
      useAudioPlayerStatus() {
        return { playing: false, error: 'Expired URL' };
      },
    },
    '@project-car-garage/ui': {
      Button: 'Button',
      ButtonText: 'ButtonText',
      tokens: { radius: 12 },
    },
    '../lib/supabase': { supabase: null },
    '../services/voicePlayback': { async toggleVoicePlayback() {} },
    './VoiceTranscript': { default: 'VoiceTranscript' },
  };
  runInNewContext(outputText, {
    module,
    exports: module.exports,
    require: (name) => mocks[name] ?? require(name),
  });
  const view = module.exports.SavedAttachmentPreview({
    attachment: { type: 'audio', storagePath: 'owner/voice.m4a' },
  });
  const content = view.props.children[0].props.children;
  assert.match(content[0].props.children, /Unable to play/);
  assert.equal(content[1].props.children.props.children, 'Retry attachment');
  content[1].props.onPress();
  assert.deepEqual(updates, [
    [0, null],
    [1, null],
    [2, 1],
  ]);
});
