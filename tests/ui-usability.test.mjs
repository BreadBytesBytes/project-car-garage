import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { screenHarness } from './helpers/screen-harness.mjs';

const require = createRequire(import.meta.url);
const source = await readFile(
  new URL('../packages/ui/src/index.tsx', import.meta.url),
  'utf8',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});
const module = { exports: {} };
let keyboardDismissals = 0;
let dateCursor = 0;
let dateState = [];
runInNewContext(outputText, {
  module,
  exports: module.exports,
  require(name) {
    if (name === 'react')
      return {
        forwardRef: (fn) => (props) => fn(props, null),
        createContext(initial) {
          const context = { current: initial };
          context.Provider = { context };
          return context;
        },
        useContext: (context) => context.current,
        useState(initial) {
          const index = dateCursor++;
          if (!(index in dateState)) dateState[index] = initial;
          return [
            dateState[index],
            (value) => {
              dateState[index] = value;
            },
          ];
        },
      };
    if (name === 'react-native')
      return {
        ActivityIndicator: 'ActivityIndicator',
        Keyboard: {
          dismiss() {
            keyboardDismissals++;
          },
        },
        Pressable: 'Pressable',
        ScrollView: 'ScrollView',
        Modal: 'Modal',
        Text: 'Text',
        View: 'View',
        StyleSheet: { create: (styles) => styles },
      };
    if (name === '@gluestack-ui/button')
      return {
        createButton: ({ Root, Text }) => Object.assign(Root, { Text }),
      };
    if (name === './FormScrollView') return { FormScrollView: 'ScrollView' };
    return require(name);
  },
});
const ui = module.exports;
const element = (type, props) => ({ type, props });
function render(tree) {
  if (Array.isArray(tree)) return tree.map(render);
  if (!tree || typeof tree !== 'object') return tree;
  if (tree.type?.context) {
    const context = tree.type.context;
    const previous = context.current;
    context.current = tree.props.value;
    const children = render(tree.props.children);
    context.current = previous;
    return children;
  }
  if (typeof tree.type === 'function') return render(tree.type(tree.props));
  return {
    ...tree,
    props: { ...tree.props, children: render(tree.props.children) },
  };
}
function nodes(tree) {
  return Array.isArray(tree)
    ? tree.flatMap(nodes)
    : tree && typeof tree === 'object'
      ? [tree, ...nodes(tree.props?.children)]
      : [];
}
function text(tree) {
  return Array.isArray(tree)
    ? tree.map(text).join('')
    : tree && typeof tree === 'object'
      ? text(tree.props?.children)
      : String(tree ?? '');
}

test('Knowledge evidence labels are readable and separate from applicability', () => {
  const tree = render(
    element(ui.EvidenceSummary, {
      evidence: 'limited',
      applicability: 'exact',
    }),
  );
  assert.match(text(tree), /Evidence: Limited/);
  assert.match(text(tree), /Applicability: Exact/);
  assert.ok(!text(tree).includes('%'));
});
const flatten = (styles) =>
  Object.assign({}, ...styles.flat(Infinity).filter(Boolean));

test('calendar date field supports month navigation, leap years, cancel and date-only selection', () => {
  dateState = [];
  let value = '2028-02-29';
  const changes = [];
  function field(disabled = false) {
    dateCursor = 0;
    return render(
      element(ui.DateField, {
        label: 'Event date',
        value,
        disabled,
        onChange(next) {
          value = next;
          changes.push(next);
        },
      }),
    );
  }
  function press(label) {
    const button = nodes(field()).find(
      (node) =>
        node.type === 'Pressable' &&
        (node.props.accessibilityLabel === label || text(node) === label),
    );
    assert.ok(button, `missing calendar button: ${label}`);
    assert.ok(!button.props.disabled);
    button.props.onPress();
  }
  const visible = () =>
    nodes(field()).find((node) => node.type === 'Modal').props.visible;
  const day = (date) =>
    nodes(field()).find((node) => node.props?.accessibilityLabel === date);
  assert.equal(visible(), false);
  press('Event date');
  assert.equal(visible(), true);
  assert.equal(day('2028-02-29').props.accessibilityState.selected, true);
  assert.equal(day('2028-02-30'), undefined);
  const cellStyle = flatten(day('2028-02-29').props.style({ pressed: false }));
  assert.ok(cellStyle.minHeight >= 44);
  assert.equal(cellStyle.borderWidth, 2, 'selected date has a non-color cue');
  press('Next month');
  assert.ok(day('2028-03-31'));
  assert.equal(changes.length, 0, 'browsing months does not change the field');
  press('Cancel date selection');
  assert.equal(visible(), false);
  assert.equal(changes.length, 0, 'cancel leaves the original date');
  press('Event date');
  press('2028-02-28');
  assert.equal(visible(), false);
  assert.deepEqual(
    changes,
    ['2028-02-28'],
    'selection preserves the civil date without timezone conversion',
  );
  value = '2027-02-01';
  press('Event date');
  assert.equal(day('2027-02-29'), undefined);
  nodes(field())
    .find((node) => node.type === 'Modal')
    .props.onRequestClose();
  assert.equal(visible(), false, 'native Back/Escape cancels selection');
  value = '0099-01-01';
  press('Event date');
  assert.ok(day('0099-01-31'), 'early years are not coerced into the 1900s');
  press('Previous month');
  assert.ok(day('0098-12-31'));
  value = '0001-01-01';
  press('Cancel date selection');
  press('Event date');
  assert.equal(
    nodes(field()).find(
      (node) => node.props?.accessibilityLabel === 'Previous month',
    ).props.disabled,
    true,
  );
  assert.equal(
    nodes(field(true)).find(
      (node) => node.props?.accessibilityLabel === 'Event date',
    ).props.disabled,
    true,
  );
});

test('shared button tones distinguish save, navigation, selection and destructive actions with accessible touch targets', () => {
  const onPress = () => {};
  const buttons = Object.fromEntries(
    ['primary', 'secondary', 'selection', 'danger'].map((tone) => {
      const tree = render(
        element(ui.Button, {
          tone,
          onPress,
          accessibilityState: { selected: tone === 'selection' },
          children: element(ui.ButtonText, { children: 'Action' }),
        }),
      );
      const native = nodes(tree).find((node) => node.type === 'Pressable');
      const label = nodes(tree).find((node) => node.type === 'Text');
      const style = flatten(native.props.style({ pressed: false }));
      assert.equal(native.props.onPress, onPress);
      assert.equal(native.props.accessibilityRole, 'button');
      assert.ok(style.minHeight >= 44);
      return [
        tone,
        { style, labelStyle: flatten(label.props.style), label: text(label) },
      ];
    }),
  );
  assert.notEqual(
    buttons.primary.style.backgroundColor,
    buttons.secondary.style.backgroundColor,
  );
  assert.notEqual(
    buttons.primary.style.backgroundColor,
    buttons.selection.style.backgroundColor,
  );
  assert.notEqual(
    buttons.primary.style.backgroundColor,
    buttons.danger.style.backgroundColor,
  );
  assert.match(buttons.selection.label, /^✓ /);
  assert.equal(buttons.selection.style.borderWidth, 2);
  function luminance(hex) {
    return hex
      .slice(1)
      .match(/../g)
      .map((part) => parseInt(part, 16) / 255)
      .map((value) =>
        value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
      )
      .reduce(
        (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
        0,
      );
  }
  for (const { style, labelStyle } of Object.values(buttons)) {
    const levels = [
      luminance(style.backgroundColor),
      luminance(labelStyle.color),
    ].sort((a, b) => b - a);
    assert.ok(
      (levels[0] + 0.05) / (levels[1] + 0.05) >= 4.5,
      'normal button labels have at least 4.5:1 contrast',
    );
  }
  const disabled = render(
    element(ui.Button, { tone: 'primary', disabled: true }),
  );
  assert.equal(nodes(disabled)[0].props.disabled, true);
  assert.equal(
    flatten(nodes(disabled)[0].props.style({ pressed: false })).opacity,
    0.5,
  );
  const legacyStyle = { margin: 5, backgroundColor: 'navy' };
  assert.equal(
    nodes(render(element(ui.Button, { style: legacyStyle })))[0].props.style,
    legacyStyle,
  );
});

test('disclosures retain mounted content and hide collapsed controls from accessibility', () => {
  const children = element('TextInput', { value: 'Retained draft' });
  let toggled = false;
  const closed = render(
    element(ui.Disclosure, {
      title: 'More details',
      expanded: false,
      onToggle: () => {
        toggled = true;
      },
      children,
    }),
  );
  const hidden = nodes(closed).find(
    (node) => node.props?.accessibilityElementsHidden,
  );
  assert.equal(flatten(hidden.props.style).display, 'none');
  assert.equal(hidden.props.importantForAccessibility, 'no-hide-descendants');
  assert.equal(
    nodes(hidden).find((node) => node.type === 'TextInput').props.value,
    'Retained draft',
  );
  const toggle = nodes(closed).find((node) => node.type === 'Pressable');
  assert.equal(toggle.props.accessibilityState.expanded, false);
  toggle.props.onPress();
  assert.equal(toggled, true);
  const opened = render(
    element(ui.Disclosure, {
      title: 'More details',
      expanded: true,
      onToggle() {},
      children,
    }),
  );
  assert.equal(
    nodes(opened).find((node) => node.type === 'TextInput').props.value,
    'Retained draft',
  );
  assert.equal(
    nodes(opened).find((node) => node.type === 'Pressable').props
      .accessibilityState.expanded,
    true,
  );
  const beforeCollapse = keyboardDismissals;
  nodes(opened)
    .find((node) => node.type === 'Pressable')
    .props.onPress();
  assert.equal(
    keyboardDismissals,
    beforeCollapse + 1,
    'collapsing dismisses the keyboard before hiding a focused field',
  );
});

test('sparse Garage cards omit placeholder/zero counters and populated cards keep confirmed counts', () => {
  const props = {
    title: 'Test car',
    mileage: '1100 mi',
    configuration: 'stock',
    readyPartCount: 0,
    upcomingEventCount: 0,
    onPress() {},
  };
  const sparse = render(element(ui.GarageVehicleCard, props));
  assert.doesNotMatch(text(sparse), /pending|Parts ready|Upcoming events/);
  const populated = render(
    element(ui.GarageVehicleCard, {
      ...props,
      readyPartCount: 2,
      upcomingEventCount: 1,
    }),
  );
  assert.match(text(populated), /Parts ready: 2/);
  assert.match(text(populated), /Upcoming events: 1/);
});

const vehicleId = 'a1111111-1111-4111-8111-111111111111';
const vehicle = {
  id: vehicleId,
  year: 1992,
  make: 'Nissan',
  model: '240SX',
  configurationState: 'stock',
  currentMileage: 1100,
  mileageUnit: 'mi',
};
const vehicles = {
  SupabaseVehicleService: class {
    async listVehicles() {
      return { ok: true, data: [vehicle] };
    }
    async getVehicle() {
      return { ok: true, data: vehicle };
    }
    async getVehicleConfiguration() {
      return {
        ok: true,
        data: { components: [], modifications: [], usageProfiles: [] },
      };
    }
  },
};

test('Task details can collapse without losing values and failed saves reveal the fields for correction', async () => {
  const writes = [];
  let fail = true;
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/tasks/new.tsx', import.meta.url),
    { vehicleId },
    {
      supabase: { supabase: {} },
      vehicles,
      tasks: {
        SupabaseTaskService: class {
          async createTask(input) {
            writes.push(input);
            return fail
              ? { ok: false, error: { message: 'Check the entered details.' } }
              : { ok: true, data: { id: 'task' } };
          }
        },
      },
    },
  );
  await screen.mount();
  assert.ok(!screen.text(screen.render()).includes('Component/access area'));
  screen.enter('Task title', 'Test task');
  screen.click('Task details and timing (optional)');
  screen.enter('Component/access area (optional)', 'Recorded area');
  screen.click('Task details and timing (optional)');
  const save = screen
    .nodes(screen.render())
    .find(
      (node) => screen.text(node) === 'Create Task' && node.type === 'Button',
    );
  assert.equal(save.props.tone, 'primary');
  screen.click('Create Task');
  await screen.flush();
  assert.equal(
    screen
      .nodes(screen.render())
      .find(
        (node) =>
          node.props?.accessibilityLabel === 'Component/access area (optional)',
      ).props.value,
    'Recorded area',
  );
  fail = false;
  screen.click('Create Task');
  await screen.flush();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].componentArea, 'Recorded area');
  assert.equal(writes[1].vehicleId, vehicleId);
  assert.equal(screen.navigation[0].pathname, '/tasks/[taskId]');
});

test('Vehicle Overview keeps required summaries and preserves explicit delete confirmation inside settings', async () => {
  let deletes = 0;
  const screen = await screenHarness(
    new URL(
      '../apps/mobile/src/app/vehicles/[vehicleId]/index.tsx',
      import.meta.url,
    ),
    { vehicleId },
    {
      supabase: { supabase: {} },
      vehicles: {
        SupabaseVehicleService: class extends vehicles.SupabaseVehicleService {
          async deleteVehicle() {
            deletes++;
            return { ok: true };
          }
        },
      },
      history: {
        SupabaseHistoryService: class {
          async listTimeline() {
            return { ok: true, data: [] };
          }
        },
      },
      events: {
        SupabaseEventService: class {
          async listEvents() {
            return { ok: true, data: [] };
          }
        },
      },
      parts: {
        SupabasePartService: class {
          async listVehicleParts() {
            return { ok: true, data: [] };
          }
        },
      },
    },
  );
  await screen.mount();
  const sections = screen
    .nodes(screen.render())
    .filter((node) => node.type === 'OverviewSection');
  for (const title of [
    'Needs Attention',
    'Current Work',
    'Parts Ready',
    'Upcoming Event',
    'Maintenance',
    'Recent History',
  ])
    assert.ok(sections.some((section) => section.props.title === title));
  assert.equal(
    sections.find((section) => section.props.title === 'Parts Ready').props
      .compact,
    true,
  );
  screen.click('View Parts for this vehicle');
  assert.equal(screen.navigation[0].pathname, '/parts');
  assert.ok(
    !screen.text(screen.render()).includes('Permanently delete vehicle'),
  );
  screen.click('Vehicle settings');
  screen.click('Permanently delete vehicle');
  assert.equal(deletes, 0);
  screen.click('Cancel');
  assert.equal(deletes, 0);
  screen.click('Permanently delete vehicle');
  screen.click('Confirm permanent vehicle deletion');
  await screen.flush();
  assert.equal(deletes, 1);
});

test('Part form preserves optional identity and fitment edits across collapse and save', async () => {
  let saved;
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/parts/new.tsx', import.meta.url),
    { vehicleId },
    {
      supabase: { supabase: {} },
      vehicles,
      parts: {
        SupabasePartService: class {
          async createPart(input) {
            saved = input;
            return { ok: true, data: { vehiclePart: { id: 'part' } } };
          }
        },
      },
    },
  );
  await screen.mount();
  assert.ok(
    !screen
      .nodes(screen.render())
      .some((node) => node.props?.accessibilityLabel === 'Part manufacturer'),
  );
  screen.enter('Part name', 'Test part');
  screen.click('Part details (optional)');
  screen.enter('Part manufacturer', 'Recorded maker');
  screen.click('Part details (optional)');
  screen.click('Fitment (optional)');
  screen.click('Claimed');
  screen.click('Fitment (optional)');
  screen.click('Save Part');
  await screen.flush();
  assert.equal(saved.manufacturer, 'Recorded maker');
  assert.equal(saved.fitmentStatus, 'claimed');
  assert.equal(saved.vehicleId, vehicleId);
  assert.equal(screen.navigation[0].pathname, '/parts/[vehiclePartId]');
});

test('Work Plan keeps inherited Task/Vehicle context and optional timing after collapsing', async () => {
  let saved;
  const screen = await screenHarness(
    new URL('../apps/mobile/src/app/work-plans/new.tsx', import.meta.url),
    { vehicleId, taskId: 'task' },
    {
      supabase: { supabase: {} },
      vehicles,
      tasks: {
        SupabaseTaskService: class {
          async listTasks() {
            return {
              ok: true,
              data: [
                { id: 'task', vehicleId, title: 'Test task', status: 'ready' },
              ],
            };
          }
        },
      },
      workPlans: {
        SupabaseWorkPlanService: class {
          async createPlan(input) {
            saved = input;
            return { ok: true, data: { id: 'plan' } };
          }
        },
      },
    },
  );
  await screen.mount();
  assert.ok(
    !screen
      .nodes(screen.render())
      .some((node) => node.props?.accessibilityLabel === 'Work Plan date'),
  );
  screen.click('Session timing (optional)');
  screen.enter('Work Plan date', '2026-10-20');
  screen.click('Session timing (optional)');
  screen.click('Create Work Plan');
  await screen.flush();
  assert.equal(saved.plannedDate, '2026-10-20');
  assert.equal(saved.vehicleId, vehicleId);
  assert.deepEqual([...saved.taskIds], ['task']);
  assert.equal(screen.navigation[0].pathname, '/work-plans/[workPlanId]');
});

test('Quick Add places its primary save before optional links and media', async () => {
  const code = await readFile(
    new URL('../apps/mobile/src/app/quick-add.tsx', import.meta.url),
    'utf8',
  );
  const save = code.indexOf('accessibilityLabel="Save Quick Add"');
  assert.ok(code.indexOf('accessibilityLabel="Quick Add text"') < save);
  assert.ok(
    save < code.indexOf('accessibilityLabel="Quick Add reference URL"'),
  );
  assert.ok(save < code.indexOf('<QuickAddMedia'));
});
