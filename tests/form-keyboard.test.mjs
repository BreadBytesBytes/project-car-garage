import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);

test('form scrolling enables native keyboard adjustment and preserves form content and callbacks', async () => {
  const source = await readFile(
    new URL('packages/ui/src/FormScrollView.tsx', root),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const module = { exports: {} };
  runInNewContext(outputText, {
    module,
    exports: module.exports,
    require: (name) =>
      name === 'react-native'
        ? { ScrollView: 'NativeScrollView' }
        : require(name),
  });
  const onScroll = () => {};
  const style = { flexGrow: 1, paddingBottom: 48 };
  const children = 'Existing form fields';
  const ref = { current: null };
  const view = module.exports.FormScrollView({
    ref,
    contentContainerStyle: style,
    onScroll,
    children,
  });
  assert.equal(view.type, 'NativeScrollView');
  assert.equal(view.props.automaticallyAdjustKeyboardInsets, true);
  assert.equal(view.props.keyboardShouldPersistTaps, 'handled');
  assert.equal(view.props.keyboardDismissMode, 'on-drag');
  assert.equal(view.props.contentContainerStyle, style);
  assert.equal(view.props.onScroll, onScroll);
  assert.equal(view.props.ref, ref);
  assert.equal(view.props.children, children);
});

test('every text-entry screen uses form scrolling without overlapping keyboard padding', async () => {
  const directory = fileURLToPath(new URL('apps/mobile/src/app/', root));
  const paths = await readdir(directory, { recursive: true });
  let forms = 0;
  for (const path of paths.filter((path) => path.endsWith('.tsx'))) {
    const source = await readFile(join(directory, path), 'utf8');
    if (
      !source.includes('TextInput') &&
      !source.includes('RetailerOffersSection')
    )
      continue;
    forms++;
    assert.match(
      source,
      /<FormScrollView\b/,
      `${path}: fields must remain reachable above the keyboard`,
    );
    assert.doesNotMatch(
      source,
      /KeyboardAvoidingView/,
      `${path}: do not apply keyboard padding twice`,
    );
    assert.doesNotMatch(
      source,
      /automaticallyAdjustKeyboardInsets=\{false\}/,
      `${path}: keep keyboard adjustment enabled`,
    );
  }
  assert.ok(
    forms >= 20,
    'Include authentication, capture, retailer offers, and domain forms.',
  );
});
