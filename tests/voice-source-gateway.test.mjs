import assert from 'node:assert/strict';
import test from 'node:test';
import {
  transcribeWithGateway,
  OpenAITranscriptionProvider,
} from '../packages/ai/src/transcription.ts';
import {
  assistWithGateway,
  validateAssistance,
} from '../packages/ai/src/assistance.ts';
import { gatewayHandler } from '../packages/ai/src/handler.ts';

const ownerId = 'c7111111-1111-4111-8111-111111111111',
  requestId = 'c7444444-4444-4444-8444-444444444444',
  targetId = 'c7333333-3333-4333-8333-333333333333';
function pcm() {
  const b = new Uint8Array(16044),
    v = new DataView(b.buffer);
  b.set(new TextEncoder().encode('RIFF'), 0);
  v.setUint32(4, b.length - 8, true);
  b.set(new TextEncoder().encode('WAVEfmt '), 8);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  b.set(new TextEncoder().encode('data'), 36);
  v.setUint32(40, 16000, true);
  return b;
}
function voice() {
  const calls = [];
  return {
    calls,
    provider: {
      async transcribe(input) {
        calls.push(['provider', input.model]);
        return {
          text: 'Original spoken note',
          inputTokens: 9,
          outputTokens: 4,
        };
      },
    },
    store: {
      async context() {
        calls.push('context');
        return {
          attachment: { storage_path: ownerId + '/voice.m4a' },
          transcript: null,
          revision: 0,
        };
      },
      async policy() {
        return { mode: 'on_demand', enabled: true, model: 'chosen-audio' };
      },
      async download() {
        calls.push('download');
        return pcm();
      },
      async reserve(input) {
        calls.push(['reserve', input]);
        return { status: 'reserved', model: 'chosen-audio' };
      },
      async begin() {
        calls.push('begin');
        return { status: 'ready' };
      },
      async finish(id, result) {
        calls.push(['finish', id, result]);
        return { status: result ? 'completed' : 'unavailable' };
      },
    },
  };
}
test('existing transcript is the canonical cache, with no download/provider calls even when disabled', async () => {
  const env = voice();
  env.store.context = async () => ({
    attachment: { storage_path: 'unused' },
    transcript: 'Owner edited text',
    revision: 2,
  });
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        env.store,
        null,
      )
    ).status,
    'existing',
  );
  assert.deepEqual(env.calls, []);
});
test('transcription Off and missing provider never download audio or spend', async () => {
  for (const mode of ['off', 'on_demand']) {
    const env = voice();
    env.store.policy = async () => ({
      mode,
      enabled: true,
      model: 'chosen-audio',
    });
    assert.equal(
      (
        await transcribeWithGateway(
          { ownerId, requestId, attachmentId: targetId },
          env.store,
          null,
        )
      ).status,
      mode === 'off' ? 'off' : 'unconfigured',
    );
    assert.deepEqual(env.calls, ['context']);
  }
});
test('explicit voice request inspects actual bytes and reserves before one pinned model call', async () => {
  const env = voice();
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        env.store,
        env.provider,
      )
    ).status,
    'completed',
  );
  const reserve = env.calls.find((v) => v[0] === 'reserve')[1];
  assert.equal(reserve.seconds, 1);
  assert.equal(reserve.bytes, 16044);
  assert.match(reserve.cacheKey, /^[0-9a-f]{64}$/);
  assert.deepEqual(env.calls.slice(-3), [
    'begin',
    ['provider', 'chosen-audio'],
    [
      'finish',
      requestId,
      { text: 'Original spoken note', inputTokens: 9, outputTokens: 4 },
    ],
  ]);
});
test('invalid media, exhausted budget, racing edits and provider failure never remove or replace audio', async () => {
  const invalid = voice();
  invalid.store.download = async () => new Uint8Array([1, 2]);
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        invalid.store,
        invalid.provider,
      )
    ).status,
    'unsupported_audio',
  );
  assert.equal(
    invalid.calls.some((v) => v[0] === 'reserve'),
    false,
  );
  const budget = voice();
  budget.store.reserve = async () => ({ status: 'budget' });
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        budget.store,
        budget.provider,
      )
    ).status,
    'budget',
  );
  assert.equal(
    budget.calls.some((v) => v[0] === 'provider'),
    false,
  );
  const race = voice();
  race.store.begin = async () => ({ status: 'existing' });
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        race.store,
        race.provider,
      )
    ).status,
    'existing',
  );
  assert.equal(
    race.calls.some((v) => v[0] === 'provider'),
    false,
  );
  const failure = voice();
  failure.provider.transcribe = async () => {
    throw Error('Private provider detail');
  };
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        failure.store,
        failure.provider,
      )
    ).status,
    'unavailable',
  );
  assert.deepEqual(failure.calls.at(-1), ['finish', requestId, null]);
});
test('audio adapter sends one file to the configured transcription endpoint and validates usage', async () => {
  const calls = [];
  const provider = new OpenAITranscriptionProvider(
    'synthetic-key',
    async (url, options) => {
      calls.push([url, options]);
      return Response.json({
        text: 'Spoken note',
        usage: { type: 'duration', seconds: 1 },
      });
    },
  );
  assert.equal(
    (
      await provider.transcribe({
        bytes: pcm(),
        mime: 'audio/wav',
        extension: 'wav',
        model: 'configured-audio',
      })
    ).text,
    'Spoken note',
  );
  assert.equal(calls[0][0], 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(calls[0][1].body.get('model'), 'configured-audio');
  assert.equal(calls[0][1].body.get('file').type, 'audio/wav');
  await assert.rejects(
    new OpenAITranscriptionProvider('synthetic-key', async () =>
      Response.json({ text: 'invented', usage: null }),
    ).transcribe({
      bytes: pcm(),
      mime: 'audio/wav',
      extension: 'wav',
      model: 'configured-audio',
    }),
  );
});
test('provider duration beyond the inspected bound keeps an uncertain charge reserved', async () => {
  const env = voice();
  env.provider.transcribe = async () => ({
    text: 'Spoken note',
    reportedSeconds: 601,
  });
  assert.equal(
    (
      await transcribeWithGateway(
        { ownerId, requestId, attachmentId: targetId },
        env.store,
        env.provider,
      )
    ).status,
    'unavailable',
  );
  assert.deepEqual(env.calls.at(-1), ['finish', requestId, null]);
});
const context = {
  kind: 'reference',
  evidence: 'unverified',
  sources: [
    {
      id: targetId,
      title: 'Saved source',
      url: 'https://example.invalid/source',
      text: 'Stored source text with a necessary qualification.',
    },
  ],
};
const output = {
  excerpts: [
    {
      sourceId: targetId,
      quote: 'Stored source text with a necessary qualification.',
    },
  ],
};
function source() {
  const calls = [];
  return {
    calls,
    store: {
      async context() {
        return context;
      },
      async policy() {
        return {
          mode: 'on_demand',
          enabled: true,
          model: 'chosen-text',
          maxOutputTokens: 800,
        };
      },
      async cached() {
        return null;
      },
      async reserve(input) {
        calls.push(['reserve', input]);
        return {
          status: 'reserved',
          model: 'chosen-text',
          maxInputTokens: 8000,
          maxOutputTokens: 800,
        };
      },
      async finish(input) {
        calls.push(['finish', input]);
        return {
          status: input.output ? 'completed' : 'unavailable',
          output: input.output ?? undefined,
        };
      },
    },
    provider: {
      async generate(input) {
        calls.push(['provider', input]);
        return { output, inputTokens: 100, outputTokens: 50 };
      },
    },
  };
}
const sourceInput = {
  ownerId,
  requestId,
  operation: 'source_summary',
  kind: 'reference',
  targetId,
};
test('source assistance uses retrieved text, preserves links/evidence and makes no garage mutation', async () => {
  const env = source();
  const result = await assistWithGateway(sourceInput, env.store, env.provider);
  assert.equal(result.status, 'completed');
  assert.equal(result.context.evidence, 'unverified');
  assert.equal(result.context.sources[0].url, context.sources[0].url);
  const sent = JSON.parse(env.calls.find((v) => v[0] === 'provider')[1].text);
  assert.equal(sent.sources[0].text, context.sources[0].text);
  assert.equal(
    'url' in sent.sources[0],
    false,
    'URLs are retained separately, not unnecessarily sent to the model',
  );
  assert.equal(result.output.excerpts[0].quote, output.excerpts[0].quote);
});
test('no sources, safety-critical context and no candidates return without policy/provider access', async () => {
  for (const status of [
    'sources_missing',
    'safety_source_only',
    'deterministic_first',
  ]) {
    const env = source();
    env.store.context = async () => ({ status });
    assert.equal(
      (await assistWithGateway(sourceInput, env.store, env.provider)).status,
      status,
    );
    assert.deepEqual(env.calls, []);
  }
});
test('exact quotes and IDs are mandatory; invented technical wording and extra fields are rejected', () => {
  assert.equal(
    validateAssistance('source_summary', output, context).excerpts.length,
    1,
  );
  for (const bad of [
    { excerpts: [{ sourceId: targetId, quote: 'Use 100 Nm for this repair' }] },
    { excerpts: [{ sourceId: 'foreign', quote: context.sources[0].text }] },
    { ...output, evidence: 'high' },
    { excerpts: [...output.excerpts, ...output.excerpts] },
  ])
    assert.throws(() => validateAssistance('source_summary', bad, context));
});
test('valid stable cache works without a provider, while already reviewed candidates are not silently recreated', async () => {
  const env = source();
  env.store.cached = async () => output;
  assert.equal(
    (await assistWithGateway(sourceInput, env.store, null)).status,
    'cached',
  );
  assert.deepEqual(env.calls, []);
  env.store.cached = async () => ({
    ...output,
    claimId: requestId,
    status: 'published',
    evidence: 'high',
  });
  assert.equal(
    (
      await assistWithGateway(
        { ...sourceInput, operation: 'knowledge_draft', kind: 'source' },
        env.store,
        env.provider,
      )
    ).status,
    'previously_reviewed',
  );
  assert.deepEqual(env.calls, []);
});
test('context changes, invalid model output and provider errors retain reservations without fallback', async () => {
  for (const kind of ['changed', 'invented', 'error']) {
    const env = source();
    let reads = 0;
    if (kind === 'changed')
      env.store.context = async () =>
        ++reads === 1 ? context : { ...context, evidence: 'limited' };
    if (kind === 'invented')
      env.provider.generate = async () => ({
        output: {
          excerpts: [
            { sourceId: targetId, quote: 'Unsupported technical statement' },
          ],
        },
        inputTokens: 100,
        outputTokens: 50,
      });
    if (kind === 'error')
      env.provider.generate = async () => {
        throw Error('Private failure');
      };
    assert.equal(
      (await assistWithGateway(sourceInput, env.store, env.provider)).status,
      'unavailable',
    );
    assert.equal(env.calls.at(-1)[1].output, null);
  }
});
test('related reasoning accepts only existing candidates and quotes, bounded to three suggestions', () => {
  const ctx = {
    kind: 'work_plan',
    planned: [
      {
        id: requestId,
        title: 'Inspect rear wheel',
        description: 'Saved owner note',
      },
    ],
    candidates: [
      {
        id: targetId,
        task_id: ownerId,
        title: 'Check saved spare',
        description: 'Spare wheel observation',
      },
    ],
  };
  const valid = {
    connections: [
      {
        recommendationId: targetId,
        plannedTaskId: requestId,
        plannedQuote: 'Inspect rear wheel',
        candidateQuote: 'Spare wheel observation',
      },
    ],
  };
  assert.equal(
    validateAssistance('related_reasoning', valid, ctx).connections.length,
    1,
  );
  assert.throws(() =>
    validateAssistance(
      'related_reasoning',
      {
        connections: [{ ...valid.connections[0], recommendationId: 'foreign' }],
      },
      ctx,
    ),
  );
  assert.throws(() =>
    validateAssistance(
      'related_reasoning',
      { connections: Array(4).fill(valid.connections[0]) },
      ctx,
    ),
  );
});
test('HTTP operation registry rejects arbitrary content and derives the actor from authentication', async () => {
  const calls = [];
  const handler = gatewayHandler({
    authenticate: async () => ownerId,
    store: {},
    provider: null,
    assist: async (input) => {
      calls.push(input);
      return { status: 'unconfigured' };
    },
  });
  const send = (body) =>
    handler(
      new Request('https://example.invalid', {
        method: 'POST',
        headers: { Authorization: 'Bearer synthetic' },
        body: JSON.stringify(body),
      }),
    );
  assert.equal(
    (
      await send({
        operation: 'transcription',
        requestId,
        targetId,
        sourceKind: 'attachment',
      })
    ).status,
    200,
  );
  assert.equal(calls[0].ownerId, ownerId);
  for (const body of [
    {
      operation: 'transcription',
      requestId,
      targetId,
      sourceKind: 'attachment',
      duration: 1,
    },
    {
      operation: 'source_summary',
      requestId,
      targetId,
      sourceKind: 'reference',
      text: 'invented',
    },
    { operation: '__proto__', requestId, targetId, sourceKind: 'attachment' },
  ])
    assert.equal((await send(body)).status, 400);
  assert.equal(calls.length, 1);
});
