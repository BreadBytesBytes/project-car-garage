import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as domain from '../../packages/domain/src/index.ts';

const require = createRequire(import.meta.url);
export async function screenHarness(sourceUrl, params, modules, props = {}) {
  const requireSource = createRequire(sourceUrl);
  const source = await readFile(sourceUrl, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  let cursor = 0;
  let uuidCounter = 0;
  let focus;
  let effects = [];
  const state = [];
  const navigation = [];
  const module = { exports: {} };
  runInNewContext(outputText, {
    module,
    exports: module.exports,
    require(name) {
      if (name === 'react')
        return {
          useCallback: (fn) => fn,
          useMemo: (fn) => fn(),
          useRef(initial) {
            const index = cursor++;
            if (!(index in state)) state[index] = { current: initial };
            return state[index];
          },
          useEffect: (fn) => effects.push(fn),
          useState(initial) {
            const index = cursor++;
            if (!(index in state))
              state[index] =
                typeof initial === 'function' ? initial() : initial;
            return [
              state[index],
              (value) => {
                state[index] =
                  typeof value === 'function' ? value(state[index]) : value;
              },
            ];
          },
        };
      if (name === 'react-native')
        return {
          Platform: modules.native?.Platform ?? { OS: 'web' },
          Linking: modules.native?.Linking ?? { openSettings: async () => {} },
          Text: 'Text',
          TextInput: 'TextInput',
          View: 'View',
          ActivityIndicator: 'ActivityIndicator',
          ScrollView: 'ScrollView',
          StyleSheet: { create: (value) => value },
        };
      if (name === 'expo-router')
        return {
          router: {
            push: (value) => navigation.push(value),
            replace: (value) => navigation.push(value),
          },
          useLocalSearchParams: () => params,
          useRouter: () => ({
            push: (value) => navigation.push(value),
            replace: (value) => navigation.push(value),
          }),
          useFocusEffect: (fn) => {
            focus = fn;
          },
        };
      if (name === 'expo-crypto')
        return (
          modules.crypto ?? {
            randomUUID: () =>
              `a3333333-3333-4333-8333-${333333333333 + uuidCounter++}`,
          }
        );
      if (name === 'expo-linking')
        return { openURL: async (value) => navigation.push(value) };
      if (name === '@project-car-garage/domain') return domain;
      if (name.endsWith('/EventPreparationSection'))
        return { default: 'EventPreparationSection' };
      if (name.endsWith('/EventCaptures')) return { default: 'EventCaptures' };
      if (name.endsWith('/CalendarActions'))
        return { default: 'CalendarActions' };
      if (
        [
          'SourceAssistance',
          'RelatedAssistance',
          'VoiceTranscript',
          'AIOperationAvailability',
        ].some((value) => name.endsWith('/' + value))
      )
        return { default: name.split('/').at(-1) };
      if (name.endsWith('/SavedAttachmentPreview'))
        return { SavedAttachmentPreview: 'SavedAttachmentPreview' };
      if (name === '@project-car-garage/ui')
        return {
          Button: 'Button',
          ButtonText: 'ButtonText',
          FormScrollView: 'FormScrollView',
          DateField: 'DateField',
          OverviewSection: 'OverviewSection',
          EvidenceSummary: 'EvidenceSummary',
          EmptyState: 'EmptyState',
          Screen: 'Screen',
          GarageVehicleCard: 'GarageVehicleCard',
          Disclosure: ({ title, expanded, onToggle, children }) => ({
            type: 'View',
            props: {
              children: [
                {
                  type: 'Button',
                  props: {
                    accessibilityLabel: title,
                    accessibilityState: { expanded },
                    onPress: onToggle,
                    children: title,
                  },
                },
                expanded ? children : null,
              ],
            },
          }),
          tokens: { colors: {}, spacing: { md: 16, lg: 24 }, radius: 12 },
        };
      for (const [key, value] of Object.entries(modules))
        if (name.endsWith(`/${key}`)) return value;
      return name.startsWith('.') ? requireSource(`${name}.ts`) : require(name);
    },
  });
  function render() {
    cursor = 0;
    effects = [];
    return resolve(module.exports.default(props));
  }
  function resolve(tree) {
    if (Array.isArray(tree)) return tree.map(resolve);
    if (!tree || typeof tree !== 'object') return tree;
    if (typeof tree.type === 'function') return resolve(tree.type(tree.props));
    return {
      ...tree,
      props: { ...tree.props, children: resolve(tree.props?.children) },
    };
  }
  function nodes(tree) {
    if (Array.isArray(tree)) return tree.flatMap(nodes);
    if (!tree || typeof tree !== 'object') return [];
    return [tree, ...nodes(tree.props?.children)];
  }
  function text(tree) {
    if (Array.isArray(tree)) return tree.map(text).join('');
    return tree && typeof tree === 'object'
      ? text(tree.props?.children)
      : String(tree ?? '');
  }
  async function flush() {
    await new Promise(setImmediate);
  }
  return {
    render,
    nodes,
    text,
    flush,
    navigation,
    async mount() {
      render();
      focus?.();
      effects.forEach((fn) => fn());
      await flush();
    },
    async refresh() {
      render();
      focus?.();
      await flush();
    },
    click(label) {
      const button = nodes(render()).find(
        (node) =>
          node.type === 'Button' &&
          (text(node) === label || node.props.accessibilityLabel === label),
      );
      assert.ok(button, `missing button: ${label}`);
      assert.ok(!button.props.disabled, `${label} is disabled`);
      button.props.onPress();
    },
    enter(label, value) {
      const input = nodes(render()).find(
        (node) =>
          (node.type === 'TextInput' &&
            node.props.accessibilityLabel === label) ||
          (node.type === 'DateField' && node.props.label === label),
      );
      assert.ok(input, `missing field: ${label}`);
      if (input.type === 'DateField') input.props.onChange(value);
      else input.props.onChangeText(value);
    },
  };
}
