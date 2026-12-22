import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  renderKnowledgeSeed,
  catalogPath,
  migrationPath,
} from '../scripts/build-knowledge-seed.mjs';
import { SupabaseRecommendationService } from '../apps/mobile/src/services/recommendations.ts';
import {
  rankRelatedWork,
  defaultRecommendationWeights,
} from '../packages/recommendation-engine/src/index.ts';
import { resolveKnowledgeApplicability } from '../packages/domain/src/index.ts';
import {
  mapKnowledge,
  SupabaseKnowledgeService,
} from '../apps/mobile/src/services/knowledge.ts';

const id = 'c1000000-0000-4000-8000-000000000001',
  other = 'c1000000-0000-4000-8000-000000000002';
const task = {
  id,
  vehicle_id: other,
  title: 'Review engine documents',
  type: 'research',
  priority: 'whenever',
  status: 'backlog',
  component_area: 'engine',
  tools_supplies: [],
};
const claim = {
  claim: {
    id,
    series_id: id,
    version: 1,
    title: 'Fictional engine reference',
    body: 'Fictional test content, not automotive advice.',
    kind: 'reference',
    safety_critical: false,
    evidence: 'limited',
    status: 'published',
    review_notes: 'Fictional review',
    reviewed_at: '2026-12-22T12:00:00Z',
  },
  sources: [
    {
      source: {
        id,
        title: 'Fictional source',
        url: 'https://example.invalid/engine',
        source_type: 'community',
        publisher: 'Test fixture',
        source_version: '1',
      },
      stance: 'supports',
      citation: 'Fictional citation',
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
const row = {
  recommendation_id: id,
  candidate_task: task,
  same_access_area: false,
  maintenance_due: false,
  owned_related_part: false,
  known_task_relation: false,
  high_severity_issue: false,
  upcoming_event: false,
  feedback_action: null,
  knowledge: [
    {
      claim,
      reason: 'A curated relationship links these recorded work areas.',
    },
  ],
};
function client({
  engine = 'M50',
  contextError = false,
  rows = [row],
  currentClaims = [claim],
  usage = 'street',
} = {}) {
  const calls = [];
  return {
    calls,
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          return {
            data: { id: other, year: 1992, make: 'Nissan', model: '240SX' },
            error: null,
          };
        },
      };
    },
    async rpc(name, input) {
      calls.push({ name, input });
      if (name === 'get_work_plan_knowledge_candidates')
        return { data: { vehicle_id: other, candidates: rows }, error: null };
      if (name === 'get_vehicle_configuration')
        return contextError
          ? { data: null, error: { code: '503' } }
          : {
              data: {
                components: [
                  {
                    componentType: 'engine',
                    id,
                    family: engine,
                    manufacturer: engine === 'M50' ? 'BMW' : 'Subaru',
                    model: null,
                    variant: null,
                    isCurrent: true,
                  },
                ],
                modifications: [],
                usageProfiles: usage ? [{ usageMode: usage }] : [],
              },
              error: null,
            };
      if (name === 'get_knowledge_claims')
        return { data: currentClaims, error: null };
      if (name === 'accept_sourced_work_plan_recommendation')
        return {
          data: {
            plan: {
              id: other,
              vehicle_id: other,
              title: 'Fixture plan',
              status: 'draft',
            },
            tasks: [],
            checklist: [],
          },
          error: null,
        };
      throw Error('Unexpected RPC ' + name);
    },
  };
}

test('seed migration is deterministic, draft-only, traceable and rejects unsafe or missing support', async () => {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
  const sql = renderKnowledgeSeed(catalog);
  assert.equal(sql, await readFile(migrationPath, 'utf8'));
  assert.equal(catalog.claims.length, 7);
  assert.doesNotMatch(
    sql,
    /select public\.(review_knowledge_claim|publish_reviewed_claim)|insert into public\.(tasks|maintenance_rules|event_checklist_items)/i,
  );
  const missing = structuredClone(catalog);
  missing.claims[0].citations = [];
  assert.throws(() => renderKnowledgeSeed(missing));
  const unsafe = structuredClone(catalog);
  unsafe.claims[1].proposedEvidence = 'moderate';
  assert.throws(() => renderKnowledgeSeed(unsafe));
  const current = {
    vehicle: { year: 1992, make: 'Nissan', model: '240SX' },
    configuration: {
      components: [
        {
          componentType: 'chassis',
          family: 'S13',
          manufacturer: 'Nissan',
          isCurrent: true,
        },
        {
          componentType: 'engine',
          family: 'M50',
          manufacturer: 'BMW',
          isCurrent: true,
        },
      ],
      modifications: [],
      usageProfiles: [],
    },
  };
  const rules = (c) =>
    c.applicability.map((a) => ({ ...a, id, group: a.group }));
  current.configuration.components = current.configuration.components.map(
    (component) => ({ model: null, variant: null, ...component }),
  );
  assert.ok(resolveKnowledgeApplicability(rules(catalog.claims[2]), current));
  assert.ok(resolveKnowledgeApplicability(rules(catalog.claims[3]), current));
  const stock = {
    ...current,
    vehicle: { year: 2013, make: 'Scion', model: 'FR-S' },
    configuration: {
      ...current.configuration,
      components: [
        {
          componentType: 'engine',
          family: 'FA20',
          model: null,
          variant: null,
          manufacturer: 'Subaru',
          isCurrent: true,
        },
      ],
    },
  };
  assert.equal(
    resolveKnowledgeApplicability(rules(catalog.claims[3]), stock),
    null,
  );
  assert.ok(resolveKnowledgeApplicability(rules(catalog.claims[0]), stock));
});

test('reviewed templates require matching current components and recorded usage; draft/retired content is not offered', async () => {
  const rawTemplate = {
    template: {
      id,
      title: 'Fictional street review',
      kind: 'service',
      usage_mode: 'street',
      target_component_type: 'engine',
    },
    claim,
  };
  for (const [options, offered] of [
    [{}, true],
    [{ engine: 'FA20' }, false],
    [{ usage: null }, false],
    [{ usage: 'track' }, false],
    [{ contextError: true }, false],
  ]) {
    const backend = client(options);
    const original = backend.rpc.bind(backend);
    backend.rpc = (name, input) =>
      name === 'get_knowledge_maintenance_templates'
        ? Promise.resolve({ data: [rawTemplate], error: null })
        : original(name, input);
    const result = await new SupabaseKnowledgeService(
      backend,
    ).getMaintenanceTemplates(other);
    assert.equal(result.ok && result.data.length > 0, offered);
    if (offered) assert.equal(result.data[0].componentId, id);
  }
  for (const status of ['draft', 'retired']) {
    const backend = client();
    const original = backend.rpc.bind(backend);
    backend.rpc = (name, input) =>
      name === 'get_knowledge_maintenance_templates'
        ? Promise.resolve({
            data: [
              {
                ...rawTemplate,
                claim: { ...claim, claim: { ...claim.claim, status } },
              },
            ],
            error: null,
          })
        : original(name, input);
    assert.equal(
      (
        await new SupabaseKnowledgeService(backend).getMaintenanceTemplates(
          other,
        )
      ).data.length,
      0,
    );
  }
});

test('applicable Knowledge can suggest an existing Task with retained provenance and no write', async () => {
  const backend = client({
    rows: [{ ...row, knowledge: [...row.knowledge, ...row.knowledge] }],
  });
  const result = await new SupabaseRecommendationService(
    backend,
  ).suggestRelatedWork(id);
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].knowledge.length, 1);
  assert.equal(
    result.data[0].knowledge[0].claim.sources[0].url,
    'https://example.invalid/engine',
  );
  assert.equal(result.data[0].knowledge[0].match.level, 'exact');
  assert.equal(result.data[0].knowledge[0].claim.evidence, 'limited');
  assert.ok(result.data[0].reasons[0].includes('curated relationship'));
  assert.equal(
    backend.calls.some((c) => /accept|create|feedback/.test(c.name)),
    false,
  );
});

test('mismatches, unknown context, unverified/retired claims and rejected feedback do not create Knowledge suggestions', async () => {
  for (const options of [
    { engine: 'FA20' },
    { contextError: true },
    { rows: [{ ...row, feedback_action: 'rejected' }] },
    ...['retired', 'unverified'].map((value) => ({
      rows: [
        {
          ...row,
          knowledge: [
            {
              ...row.knowledge[0],
              claim: {
                ...claim,
                claim: {
                  ...claim.claim,
                  ...(value === 'retired'
                    ? { status: value }
                    : { evidence: value }),
                },
              },
            },
          ],
        },
      ],
    })),
  ]) {
    const result = await new SupabaseRecommendationService(
      client(options),
    ).suggestRelatedWork(id);
    assert.equal(result.ok, true);
    assert.equal(result.data.length, 0);
  }
  const confirmed = await new SupabaseRecommendationService(
    client({ contextError: true, rows: [{ ...row, same_access_area: true }] }),
  ).suggestRelatedWork(id);
  assert.equal(confirmed.data.length, 1);
  assert.equal(confirmed.data[0].knowledge.length, 0);
});

test('confirmed work ranks above Knowledge-only suggestions even with a large configurable Knowledge weight', async () => {
  const mapped = (
    await new SupabaseRecommendationService(client()).suggestRelatedWork(id)
  ).data[0];
  const result = rankRelatedWork(
    [mapped, { ...mapped, id: other, knowledge: [], upcomingEvent: true }],
    { ...defaultRecommendationWeights, knowledge: 10000 },
  );
  assert.equal(result[0].id, other);
  assert.equal(result[1].score, 10000);
});

test('explicit acceptance rechecks configuration and sends exact cited versions transactionally', async () => {
  const source = {
    claim: mapKnowledge(claim),
    match: { level: 'exact', reasons: [] },
    reason: 'Fictional relation',
  };
  const backend = client();
  const result = await new SupabaseRecommendationService(
    backend,
  ).acceptRecommendation(id, [source], other);
  assert.equal(result.ok, true);
  assert.deepEqual(backend.calls.at(-1), {
    name: 'accept_sourced_work_plan_recommendation',
    input: { requested_recommendation_id: id, requested_claim_ids: [id] },
  });
  for (const options of [
    { engine: 'FA20' },
    { contextError: true },
    { currentClaims: [] },
  ]) {
    const stale = client(options);
    assert.equal(
      (
        await new SupabaseRecommendationService(stale).acceptRecommendation(
          id,
          [source],
          other,
        )
      ).ok,
      false,
    );
    assert.equal(
      stale.calls.some((c) => c.name.startsWith('accept_')),
      false,
    );
  }
});
