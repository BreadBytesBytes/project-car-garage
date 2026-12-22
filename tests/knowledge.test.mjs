import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveKnowledgeApplicability } from '../packages/domain/src/index.ts';
import { SupabaseReferenceService } from '../apps/mobile/src/services/references.ts';
import {
  SupabaseKnowledgeService,
  mapKnowledge,
} from '../apps/mobile/src/services/knowledge.ts';
const id = 'a1111111-1111-4111-8111-111111111111';
const rule = (dimension, value, rest = {}) => ({
  id,
  group: 'default',
  dimension,
  value,
  manufacturer: null,
  yearFrom: null,
  yearTo: null,
  level: 'exact',
  ...rest,
});
const component = (componentType, family, manufacturer) => ({
  componentType,
  family,
  manufacturer,
  model: null,
  variant: null,
  isCurrent: true,
});
const swapped = {
  vehicle: {
    id,
    year: 1992,
    make: 'Nissan',
    model: '240SX',
    configurationState: 'swapped',
  },
  configuration: {
    components: [
      component('chassis', 'S13', 'Nissan'),
      component('engine', 'M50', 'BMW'),
    ],
    modifications: [],
    usageProfiles: [{ usageMode: 'track' }],
  },
};
test('AC-008 chassis and current swapped engine apply independently; a stock FR-S receives no M50 claim', () => {
  assert.equal(
    resolveKnowledgeApplicability(
      [rule('engine', 'm50', { manufacturer: 'BMW' })],
      swapped,
    ).level,
    'exact',
  );
  assert.equal(
    resolveKnowledgeApplicability([rule('chassis', 'S13')], swapped).level,
    'exact',
  );
  const stock = {
    vehicle: { year: 2013, make: 'Scion', model: 'FR-S' },
    configuration: {
      ...swapped.configuration,
      components: [component('engine', 'FA20', 'Subaru')],
    },
  };
  assert.equal(
    resolveKnowledgeApplicability([rule('engine', 'M50')], stock),
    null,
  );
  assert.equal(
    resolveKnowledgeApplicability(
      [
        rule('platform', 'FR-S', {
          manufacturer: 'Scion',
          yearFrom: 2013,
          yearTo: 2016,
        }),
      ],
      stock,
    ).level,
    'exact',
  );
  const replaced = structuredClone(swapped);
  replaced.configuration.components[1].isCurrent = false;
  assert.equal(
    resolveKnowledgeApplicability([rule('engine', 'M50')], replaced),
    null,
  );
  assert.equal(resolveKnowledgeApplicability([], swapped), null);
});
test('applicability AND groups, alternatives, declared match levels and missing facts stay separate from evidence', () => {
  const rules = [
    rule('engine', 'M50', { group: 'engine-track' }),
    rule('usage', 'track', { group: 'engine-track', level: 'likely' }),
    rule('platform', 'FR-S', { group: 'alternative' }),
  ];
  assert.equal(resolveKnowledgeApplicability(rules, swapped).level, 'likely');
  const missing = structuredClone(swapped);
  missing.configuration.usageProfiles = [];
  assert.equal(resolveKnowledgeApplicability(rules, missing), null);
  assert.equal(
    resolveKnowledgeApplicability([rule('engine', 'M50B25')], swapped),
    null,
    'family is not inferred from a substring',
  );
  assert.equal(
    resolveKnowledgeApplicability(
      [rule('chassis', 'S13', { yearFrom: 1993 })],
      swapped,
    ),
    null,
  );
  const unknown = structuredClone(swapped);
  unknown.configuration.components[1].manufacturer = null;
  assert.equal(
    resolveKnowledgeApplicability(
      [rule('engine', 'M50', { manufacturer: 'BMW' })],
      unknown,
    ),
    null,
  );
  const mod = rule('modification', 'Coilovers', { level: 'related' });
  swapped.configuration.modifications = [
    {
      name: 'Coilovers',
      category: 'suspension',
      status: 'planned',
      manufacturer: null,
    },
  ];
  assert.equal(resolveKnowledgeApplicability([mod], swapped), null);
  swapped.configuration.modifications[0].status = 'installed';
  assert.equal(resolveKnowledgeApplicability([mod], swapped).level, 'related');
});
export const knowledgeRow = {
  claim: {
    id,
    series_id: id,
    version: 1,
    title: 'Fictional fixture',
    body: 'Not technical advice.',
    kind: 'known_issue',
    safety_critical: false,
    evidence: 'limited',
    status: 'published',
    review_notes: 'Conflict unresolved',
    reviewed_at: '2026-12-22T12:00:00Z',
  },
  sources: [
    {
      source: {
        id,
        title: 'Original',
        url: 'https://example.test/source',
        source_type: 'community',
        publisher: 'Fixture',
        source_version: '1',
      },
      stance: 'contradicts',
      citation: 'Fictional contradiction',
    },
  ],
  applicability: [
    {
      id,
      group_key: 'default',
      dimension: 'engine',
      value: 'M50',
      manufacturer: 'BMW',
      year_from: null,
      year_to: null,
      match_level: 'exact',
    },
  ],
};
test('Knowledge mapping preserves evidence, contradictory citations and applicability independently', async () => {
  const claim = mapKnowledge(knowledgeRow);
  assert.equal(claim.evidence, 'limited');
  assert.equal(claim.sources[0].stance, 'contradicts');
  assert.equal(claim.applicability[0].level, 'exact');
  const calls = [];
  const service = new SupabaseKnowledgeService({
    rpc: async (name, args) => {
      calls.push({ name, args });
      return {
        data: name === 'get_knowledge_claim' ? knowledgeRow : [knowledgeRow],
        error: null,
      };
    },
  });
  assert.equal(
    (await service.getClaim(id)).data.sources[0].url,
    'https://example.test/source',
  );
  await service.searchKnowledge(' fixture ');
  assert.equal(calls[1].args.search_text, 'fixture');
  assert.equal(
    (await service.searchKnowledge('x'.repeat(201))).error.code,
    'VALIDATION',
  );
});
test('private saves validate before RPC, retain identity/context and never invoke publication', async () => {
  const calls = [];
  const row = {
    id,
    title: 'Private',
    url: 'https://example.test',
    notes: null,
    kind: 'forum',
    vehicle_id: null,
    task_id: null,
    source_inbox_item_id: null,
    revision: 1,
    archived_at: null,
    created_at: '2026-12-22T12:00:00Z',
  };
  const service = new SupabaseReferenceService({
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: row, error: null };
    },
  });
  const input = {
    id,
    title: ' Private ',
    url: 'https://example.test',
    kind: 'forum',
    sourceInboxItemId: id,
  };
  for (const bad of [
    { title: ' ' },
    { url: 'javascript:alert(1)' },
    { kind: 'ai' },
    { notes: 'x'.repeat(10001) },
  ])
    assert.equal(
      (await service.save({ ...input, ...bad })).error.code,
      'VALIDATION',
    );
  assert.equal(calls.length, 0);
  await service.save(input);
  await service.save(input);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0].args.source_inbox_id, id);
  assert.equal(calls[0].name, 'save_private_reference');
  await service.archive(id, true);
  assert.equal(calls[2].name, 'set_private_reference_archived');
});
