import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyInbox,
  validateClassification,
} from '../packages/ai/src/index.ts';
import { classifyWithGateway } from '../packages/ai/src/gateway.ts';
import { gatewayHandler } from '../packages/ai/src/handler.ts';
import { OpenAIProvider } from '../packages/ai/src/provider.ts';

const ownerId = 'a1111111-1111-4111-8111-111111111111',
  requestId = 'a2222222-2222-4222-8222-222222222222';
const input = { ownerId, requestId, text: 'Rear corner after the weekend' };
const output = { destination: 'note', reason: 'general_note', confidence: 0.6 };
function setup(status = 'reserved') {
  const calls = [];
  return {
    calls,
    store: {
      async cached(value) {
        calls.push(['cached', value]);
        return status === 'cached' ? output : null;
      },
      async policy() {
        calls.push('policy');
        return {
          enabled: true,
          model: 'configured-test-model',
          mode: 'on_demand',
        };
      },
      async reserve(value) {
        calls.push(['reserve', value]);
        return {
          status,
          model: 'configured-test-model',
          maxOutputTokens: 400,
          maxInputTokens: 8000,
          ...(status === 'cached' ? { output } : {}),
        };
      },
      async finish(value) {
        calls.push(['finish', value]);
      },
    },
    provider: {
      async classify(value) {
        calls.push(['provider', value]);
        return { output, inputTokens: 100, outputTokens: 40 };
      },
    },
  };
}
test('rule classifier recognizes intent without converting observations to diagnoses', () => {
  for (const [text, destination] of [
    ['Inspect front brakes', 'task'],
    ['Bought a spare part', 'part'],
    ['Rattle at idle', 'issue'],
    ['Note: bring gloves', 'note'],
    ['https://example.test/manual', 'research'],
  ]) {
    assert.equal(classifyInbox(text)?.destination, destination);
    assert.equal(classifyInbox(text)?.method, 'rules');
  }
  assert.equal(classifyInbox('Inspect oil leak'), null);
  assert.equal(classifyInbox('Something after the weekend'), null);
  assert.equal(
    classifyInbox('', 'https://example.test/manual')?.destination,
    'research',
  );
});
test('obvious captures use zero gateway/storage/provider calls, even without provider configuration', async () => {
  const env = setup();
  const result = await classifyWithGateway(
    { ...input, text: 'Install front studs' },
    env.store,
    null,
  );
  assert.equal(result.status, 'rules');
  assert.equal(result.classification.destination, 'task');
  assert.deepEqual(env.calls, []);
});
test('unconfigured, off, exhausted and busy paths never call a provider', async () => {
  const unconfigured = setup();
  assert.equal(
    (await classifyWithGateway(input, unconfigured.store, null)).status,
    'unconfigured',
  );
  assert.equal(
    unconfigured.calls.some((c) => c[0] === 'provider' || c[0] === 'reserve'),
    false,
  );
  unconfigured.store.policy = async () => ({
    enabled: false,
    model: null,
    mode: 'off',
  });
  assert.equal(
    (await classifyWithGateway(input, unconfigured.store, null)).status,
    'off',
    'Off is reported even without a provider key',
  );
  for (const status of [
    'off',
    'unconfigured',
    'budget',
    'busy',
    'retry_required',
    'input_limit',
  ]) {
    const env = setup(status);
    assert.equal(
      (await classifyWithGateway(input, env.store, env.provider)).status,
      status,
    );
    assert.equal(
      env.calls.some((c) => c[0] === 'provider'),
      false,
    );
  }
});
test('validated cached suggestions do not spend again and keys include model and exact input', async () => {
  const env = setup('cached');
  assert.equal(
    (await classifyWithGateway(input, env.store, env.provider)).status,
    'cached',
  );
  assert.equal(
    env.calls.some((c) => c[0] === 'provider'),
    false,
  );
  const key = env.calls[1][1].cacheKey;
  assert.match(key, /^[0-9a-f]{64}$/);
  await classifyWithGateway(
    { ...input, text: input.text + ' changed' },
    env.store,
    env.provider,
  );
  assert.notEqual(env.calls[3][1].cacheKey, key);
  assert.equal(
    (await classifyWithGateway(input, env.store, null)).status,
    'cached',
    'cached results survive provider removal',
  );
});
test('a single pinned provider call settles validated output and measured usage', async () => {
  const env = setup();
  const result = await classifyWithGateway(input, env.store, env.provider);
  assert.equal(result.status, 'completed');
  assert.equal(result.classification.method, 'ai');
  assert.deepEqual(
    env.calls.filter((c) => c[0] === 'provider'),
    [
      [
        'provider',
        {
          text: input.text,
          model: 'configured-test-model',
          maxOutputTokens: 400,
        },
      ],
    ],
  );
  assert.deepEqual(env.calls.at(-1), [
    'finish',
    { requestId, inputTokens: 100, outputTokens: 40, output },
  ]);
});
test('provider errors, invalid output, unbounded usage and a changed model retain conservative reservations without fallback', async () => {
  for (const failure of ['throw', 'diagnosis', 'usage', 'model']) {
    const env = setup();
    env.provider.classify = async () => {
      env.calls.push(['provider']);
      if (failure === 'throw') throw Error('Sensitive provider detail');
      return {
        output:
          failure === 'diagnosis'
            ? { ...output, diagnosis: 'failed bearing' }
            : output,
        inputTokens: failure === 'usage' ? 99999 : 100,
        outputTokens: 40,
      };
    };
    if (failure === 'model')
      env.store.policy = async () => ({ enabled: true, model: 'other-model' });
    const result = await classifyWithGateway(input, env.store, env.provider);
    assert.equal(result.status, 'unavailable');
    assert.ok(env.calls.filter((c) => c[0] === 'provider').length <= 1);
    assert.deepEqual(env.calls.at(-1), [
      'finish',
      { requestId, inputTokens: null, outputTokens: null, output: null },
    ]);
  }
});
test('classification schema rejects extra fields, mismatched reasons and invalid numeric confidence', () => {
  assert.equal(validateClassification(output).destination, 'note');
  for (const value of [
    null,
    [],
    { ...output, confidence: NaN },
    { ...output, confidence: 1.1 },
    { ...output, reason: '__proto__' },
    { ...output, destination: 'issue' },
    { ...output, taskId: 'create-this' },
  ])
    assert.throws(() => validateClassification(value));
});
test('UTF-8 bounds reject oversized input before policy/provider access', async () => {
  const env = setup();
  assert.equal(
    (
      await classifyWithGateway(
        { ...input, text: '\u{1f697}'.repeat(2100) },
        env.store,
        env.provider,
      )
    ).status,
    'input_limit',
  );
  assert.deepEqual(env.calls, []);
});
test('HTTP gateway authenticates before parsing and rejects caller identity, other operations and oversized bodies', async () => {
  const env = setup();
  const owners = [];
  const handler = gatewayHandler({
    authenticate: async (token) => (token === 'Bearer test' ? ownerId : null),
    store: {
      ...env.store,
      async reserve(value) {
        owners.push(value.ownerId);
        return { status: 'budget' };
      },
    },
    provider: env.provider,
  });
  const request = (body, token = 'Bearer test') =>
    new Request('https://example.test', {
      method: 'POST',
      headers: { Authorization: token },
      body: JSON.stringify(body),
    });
  assert.equal((await handler(request({}, 'Bearer bad'))).status, 401);
  for (const body of [
    { operation: 'transcribe', requestId, text: input.text },
    {
      operation: 'inbox_classification',
      requestId,
      text: input.text,
      ownerId: 'other',
    },
    null,
  ])
    assert.equal((await handler(request(body))).status, 400);
  assert.equal(
    (
      await handler(
        request({
          operation: 'inbox_classification',
          requestId,
          text: 'x'.repeat(66000),
        }),
      )
    ).status,
    413,
  );
  assert.equal(
    (
      await (
        await handler(
          request({
            operation: 'inbox_classification',
            requestId,
            text: input.text,
          }),
        )
      ).json()
    ).status,
    'budget',
  );
  assert.deepEqual(owners, [ownerId]);
});
test('provider uses one fixed endpoint with retention off, schema and token limit; refusal/incomplete/error never fabricate results', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([url, JSON.parse(options.body)]);
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: JSON.stringify(output) }],
        },
      ],
      usage: { input_tokens: 120, output_tokens: 30 },
    });
  };
  const provider = new OpenAIProvider('synthetic-key', fetcher);
  assert.deepEqual(
    (
      await provider.classify({
        text: input.text,
        model: 'chosen-model',
        maxOutputTokens: 200,
      })
    ).output,
    output,
  );
  assert.equal(calls[0][0], 'https://api.openai.com/v1/responses');
  assert.equal(calls[0][1].model, 'chosen-model');
  assert.equal(calls[0][1].store, false);
  assert.equal(calls[0][1].max_output_tokens, 200);
  assert.equal(calls[0][1].text.format.strict, true);
  for (const payload of [
    { status: 'incomplete' },
    {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'refusal' }] }],
    },
    { status: 'completed', output: [], usage: {} },
  ])
    await assert.rejects(
      new OpenAIProvider('synthetic-key', async () =>
        Response.json(payload),
      ).classify({ text: 'x', model: 'chosen-model', maxOutputTokens: 200 }),
    );
  await assert.rejects(
    new OpenAIProvider(
      'synthetic-key',
      async () => new Response(null, { status: 429 }),
    ).classify({ text: 'x', model: 'chosen-model', maxOutputTokens: 200 }),
  );
});
