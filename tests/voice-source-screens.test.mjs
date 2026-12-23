import assert from 'node:assert/strict';
import test from 'node:test';
import { screenHarness } from './helpers/screen-harness.mjs';
const id = 'c7333333-3333-4333-8333-333333333333',
  other = 'd7333333-3333-4333-8333-333333333333';
const empty = {
  transcript: null,
  status: 'not_requested',
  revision: 0,
  editedAt: null,
  model: null,
};
test('voice transcription is explicit, failed calls retain recording access, and failed edits retain input for retry', async () => {
  let value = empty,
    failRequest = true,
    failSave = true;
  const calls = [];
  const app = await screenHarness(
    new URL(
      '../apps/mobile/src/components/VoiceTranscript.tsx',
      import.meta.url,
    ),
    {},
    {
      supabase: { supabase: {} },
      assistance: {
        assistanceMessage: (status) => 'Fallback: ' + status,
        SupabaseAssistanceService: class {
          async getTranscript() {
            return value;
          }
          async request(...args) {
            calls.push(['request', ...args]);
            if (failRequest) return { status: 'unavailable' };
            value = {
              ...empty,
              transcript: 'Machine heard part 123',
              status: 'completed',
              revision: 1,
            };
            return { status: 'completed' };
          }
          async saveTranscript(...args) {
            calls.push(['save', ...args]);
            if (failSave) throw Error('Network unavailable; text retained.');
            value = {
              ...value,
              transcript: args[2],
              revision: 2,
              editedAt: '2026-12-23T00:00:00Z',
            };
            return value;
          }
        },
      },
    },
    { attachmentId: id },
  );
  await app.mount();
  assert.equal(calls.length, 0);
  app.click('Transcribe voice note');
  await app.flush();
  assert.match(app.text(app.render()), /Fallback: unavailable/);
  failRequest = false;
  app.click('Transcribe voice note');
  await app.flush();
  assert.match(app.text(app.render()), /Machine heard part 123/);
  assert.match(app.text(app.render()), /Original audio retained/);
  app.click('Edit transcript');
  app.enter('Voice transcript', 'Owner corrected part 321');
  app.click('Save transcript');
  await app.flush();
  assert.equal(
    app.nodes(app.render()).find((n) => n.type === 'TextInput').props.value,
    'Owner corrected part 321',
  );
  assert.match(app.text(app.render()), /could not be saved/);
  failSave = false;
  app.click('Save transcript');
  await app.flush();
  assert.match(app.text(app.render()), /Owner corrected part 321/);
  assert.match(app.text(app.render()), /Edited transcript/);
  assert.equal(calls.filter((c) => c[0] === 'request').length, 2);
  assert.deepEqual(
    calls.filter((c) => c[0] === 'save').map((c) => c.slice(1)),
    [
      [id, 1, 'Owner corrected part 321'],
      [id, 1, 'Owner corrected part 321'],
    ],
  );
});
test('a conflicting transcript edit survives reload and only saves again after an explicit action', async () => {
  let value = {
      ...empty,
      transcript: 'Original transcript',
      status: 'completed',
      revision: 1,
    },
    conflict = true;
  const saves = [];
  const app = await screenHarness(
    new URL(
      '../apps/mobile/src/components/VoiceTranscript.tsx',
      import.meta.url,
    ),
    {},
    {
      supabase: { supabase: {} },
      assistance: {
        SupabaseAssistanceService: class {
          async getTranscript() {
            return value;
          }
          async saveTranscript(...args) {
            saves.push(args);
            if (conflict) throw Error('Transcript changed elsewhere.');
            return { ...value, transcript: args[2], revision: 3 };
          }
        },
      },
    },
    { attachmentId: id },
  );
  await app.mount();
  app.click('Transcript');
  app.click('Edit transcript');
  app.enter('Voice transcript', 'My retained edit');
  app.click('Save transcript');
  await app.flush();
  value = { ...value, transcript: 'Other saved version', revision: 2 };
  app.click('Refresh transcript');
  await app.refresh();
  assert.equal(
    app.nodes(app.render()).find((n) => n.type === 'TextInput').props.value,
    'My retained edit',
  );
  assert.match(app.text(app.render()), /Other saved version/);
  assert.equal(saves.length, 1);
  conflict = false;
  app.click('Save transcript');
  await app.flush();
  assert.deepEqual(saves.at(-1), [id, 2, 'My retained edit']);
});
test('failed transcript load disables mutations rather than replacing unknown saved data', async () => {
  const app = await screenHarness(
    new URL(
      '../apps/mobile/src/components/VoiceTranscript.tsx',
      import.meta.url,
    ),
    {},
    {
      supabase: { supabase: {} },
      assistance: {
        SupabaseAssistanceService: class {
          async getTranscript() {
            throw Error('offline');
          }
          async request() {
            assert.fail('no request after failed load');
          }
        },
      },
    },
    { attachmentId: id },
  );
  await app.mount();
  assert.match(app.text(app.render()), /Reload before changing/);
  assert.ok(
    !app
      .nodes(app.render())
      .some(
        (n) => n.type === 'Button' && app.text(n) === 'Transcribe voice note',
      ),
  );
});
test('voice library paginates, keeps rows on failure and opens only one recording at a time', async () => {
  const calls = [];
  let fail = false;
  const item = (id, date) => ({
    id,
    type: 'audio',
    createdAt: date,
    entityType: 'inbox_item',
    storagePath: 'owner/voice.m4a',
  });
  const app = await screenHarness(
    new URL('../apps/mobile/src/app/voice-notes.tsx', import.meta.url),
    {},
    {
      supabase: { supabase: {} },
      assistance: {
        SupabaseAssistanceService: class {
          async voices(cursor) {
            calls.push(cursor);
            if (fail) throw Error('offline');
            return {
              items: cursor
                ? [item(other, '2026-12-22T12:00:00Z')]
                : [item(id, '2026-12-23T12:00:00Z')],
              hasMore: !cursor,
            };
          }
        },
      },
    },
  );
  await app.mount();
  assert.equal(calls.length, 1);
  fail = true;
  app.click('Load older voice notes');
  await app.flush();
  assert.match(app.text(app.render()), /could not be loaded/);
  assert.equal(
    app
      .nodes(app.render())
      .filter(
        (n) => n.type === 'Button' && app.text(n).startsWith('Voice note:'),
      ).length,
    1,
  );
  fail = false;
  app.click('Load older voice notes');
  await app.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), {
    createdAt: '2026-12-23T12:00:00Z',
    id,
  });
  const rows = app
    .nodes(app.render())
    .filter(
      (n) => n.type === 'Button' && app.text(n).startsWith('Voice note:'),
    );
  app.click(app.text(rows[0]));
  assert.equal(
    app.nodes(app.render()).filter((n) => n.type === 'SavedAttachmentPreview')
      .length,
    1,
  );
  app.click(app.text(rows[1]));
  assert.equal(
    app.nodes(app.render()).find((n) => n.type === 'SavedAttachmentPreview')
      .props.attachment.id,
    other,
  );
});
test('source assistance stays collapsed and idle until requested, and retains original source links and evidence cues', async () => {
  const calls = [],
    opened = [];
  let result = { status: 'sources_missing' };
  const app = await screenHarness(
    new URL(
      '../apps/mobile/src/components/SourceAssistance.tsx',
      import.meta.url,
    ),
    {},
    {
      native: {
        Linking: {
          async openURL(url) {
            opened.push(url);
          },
        },
      },
      supabase: { supabase: {} },
      assistance: {
        assistanceMessage: (s) => 'Fallback: ' + s,
        SupabaseAssistanceService: class {
          async request(...args) {
            calls.push(args);
            return result;
          }
        },
      },
    },
    { targetId: id, kind: 'reference' },
  );
  await app.mount();
  assert.equal(calls.length, 0);
  app.click('Optional source assistance');
  app.click('Summarize saved source text');
  await app.flush();
  assert.match(app.text(app.render()), /sources_missing/);
  result = {
    status: 'completed',
    output: {
      excerpts: [{ sourceId: id, quote: 'Exact saved source excerpt' }],
    },
    context: {
      evidence: 'unverified',
      sources: [
        { id, title: 'Original source', url: 'https://example.invalid/source' },
      ],
    },
  };
  app.click('Summarize saved source text');
  await app.flush();
  assert.match(
    app.text(app.render()),
    /evidence and applicability are unchanged/,
  );
  app.click('Original source');
  await app.flush();
  assert.deepEqual(opened, ['https://example.invalid/source']);
  assert.deepEqual(calls[0].slice(0, 3), ['source_summary', id, 'reference']);
  assert.equal(result.context.evidence, 'unverified');
});
test('AI connections require a separate explicit Task action and save ordinary feedback', async () => {
  const mutations = [];
  let changed = 0;
  const result = {
    status: 'completed',
    output: {
      connections: [
        {
          recommendationId: id,
          plannedTaskId: other,
          plannedQuote: 'Planned saved note',
          candidateQuote: 'Candidate saved note',
        },
      ],
    },
    context: {
      planned: [{ id: other, title: 'Planned task' }],
      candidates: [{ id, title: 'Existing task' }],
    },
  };
  const app = await screenHarness(
    new URL(
      '../apps/mobile/src/components/RelatedAssistance.tsx',
      import.meta.url,
    ),
    {},
    {
      supabase: { supabase: {} },
      assistance: {
        assistanceMessage: (s) => s,
        SupabaseAssistanceService: class {
          async request() {
            return result;
          }
        },
      },
      recommendations: {
        SupabaseRecommendationService: class {
          async acceptRecommendation(id) {
            mutations.push(['add', id]);
            return { ok: true };
          }
          async recordFeedback(id, action) {
            mutations.push([action, id]);
            return { ok: true };
          }
        },
      },
    },
    {
      workPlanId: other,
      onChanged: () => {
        changed++;
      },
    },
  );
  await app.mount();
  app.click('Explore other connections (optional AI)');
  app.click('Request other connections');
  await app.flush();
  assert.deepEqual(mutations, []);
  assert.match(app.text(app.render()), /AI-assisted connection/);
  app.click('Later');
  await app.flush();
  assert.deepEqual(mutations, [['deferred', id]]);
  assert.equal(changed, 1);
  assert.ok(!app.text(app.render()).includes('Add existing Task'));
});
