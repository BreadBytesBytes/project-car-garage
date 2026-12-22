export const testApiUrl = 'https://garage-tests.invalid';
export const testPublicKey = 'sb_publishable_acceptance_fixture';
export const ids = {
  owner: 'a1111111-1111-4111-8111-111111111111',
  vehicle: 'a2222222-2222-4222-8222-222222222222',
  stock: 'b2222222-2222-4222-8222-222222222222',
  task: 'd1111111-1111-4111-8111-111111111111',
  capture: 'e1111111-1111-4111-8111-111111111111',
  engine: 'c1111111-1111-4111-8111-111111111111',
  chassis: 'c2222222-2222-4222-8222-222222222222',
  plan: 'f1111111-1111-4111-8111-111111111111',
  plannedTask: 'd2222222-2222-4222-8222-222222222222',
};

// Serialized into an isolated browser profile. It has no real account or backend.
export function installFixture(apiUrl, ids) {
  const user = {
    id: ids.owner,
    aud: 'authenticated',
    email: 'browser-fixture@example.invalid',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
  };
  const token =
    btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) +
    '.' +
    btoa(
      JSON.stringify({
        sub: user.id,
        exp: 4102444800,
        role: 'authenticated',
        aud: 'authenticated',
      }),
    ) +
    '.fixture';
  const storageKey = `sb-${new URL(apiUrl).hostname.split('.')[0]}-auth-token`;
  localStorage.setItem(
    storageKey,
    JSON.stringify({
      access_token: token,
      refresh_token: 'fixture',
      token_type: 'bearer',
      expires_at: 4102444800,
      expires_in: 3600,
      user,
    }),
  );
  const swapped = {
    id: ids.vehicle,
    garage_id: 'a3333333-3333-4333-8333-333333333333',
    year: 1992,
    make: 'Nissan',
    model: '240SX',
    nickname: 'Swapped browser fixture',
    configuration_state: 'swapped',
    current_mileage: 1000,
    mileage_unit: 'mi',
    archived_at: null,
  };
  const stock = {
    ...swapped,
    id: ids.stock,
    year: 2013,
    make: 'Scion',
    model: 'FR-S',
    nickname: 'Stock browser fixture',
    configuration_state: 'stock',
  };
  const task = {
    id: ids.task,
    vehicle_id: ids.vehicle,
    title: 'Research fixture Task',
    status: 'ready',
    priority: 'soon',
    type: 'research',
    description: null,
    component_area: null,
    estimated_duration_bucket: null,
    target_date: null,
    event_id: null,
    event_blocker_confirmed: false,
    tools_supplies: [],
    created_at: '2026-12-22T12:00:00Z',
    updated_at: '2026-12-22T12:00:00Z',
    completed_at: null,
  };
  const capture = {
    id: ids.capture,
    garage_id: swapped.garage_id,
    vehicle_id: ids.vehicle,
    event_id: null,
    work_plan_id: null,
    raw_text: 'Original Inbox research',
    saved_url: 'https://example.invalid/research',
    attachment_ids: [],
    status: 'active',
    processed_destination_type: null,
    suggested_type: 'research',
    classification_method: 'none',
    classification_confidence: null,
    created_at: '2026-12-22T12:00:00Z',
    updated_at: '2026-12-22T12:00:00Z',
    processed_at: null,
  };
  const source = (id, title, stance) => ({
    source: {
      id,
      title,
      url: 'https://example.invalid/' + id,
      source_type: 'community',
      publisher: 'Fictional test publisher',
      source_version: 'test-only',
    },
    stance,
    citation: 'Fictional citation; not automotive advice.',
  });
  const claim = (id, title, dimension, value) => ({
    claim: {
      id,
      series_id: id,
      version: 1,
      title,
      body: 'Fictional browser content only. No technical values.',
      kind: 'known_issue',
      safety_critical: false,
      evidence: 'limited',
      status: 'published',
      review_notes: 'Unresolved test conflict. No real published claim.',
      reviewed_at: '2026-12-22T12:00:00Z',
    },
    sources: [
      source('support', 'Supporting report', 'supports'),
      source('contrary', 'Contrary report', 'contradicts'),
    ],
    applicability: [
      {
        id,
        group_key: 'default',
        dimension,
        value,
        manufacturer: null,
        year_from: null,
        year_to: null,
        match_level: 'exact',
      },
    ],
  });
  const claims = [
    claim(ids.engine, 'M50 fixture', 'engine', 'M50'),
    claim(ids.chassis, 'S13 fixture', 'chassis', 'S13'),
  ];
  const component = (componentType, family) => ({
    id: componentType === 'engine' ? ids.engine : ids.chassis,
    componentType,
    family,
    manufacturer: null,
    model: null,
    variant: null,
    isCurrent: true,
  });
  const references = new Map();
  const plannedTask = {
    ...task,
    id: ids.plannedTask,
    title: 'Planned engine access',
    component_area: 'engine',
  };
  const plan = {
    id: ids.plan,
    vehicle_id: ids.vehicle,
    title: 'Browser Knowledge work plan',
    status: 'draft',
    planned_date: null,
    available_time_bucket: null,
    created_at: '2026-12-22T12:00:00Z',
    updated_at: '2026-12-22T12:00:00Z',
  };
  let accepted = false,
    feedback = null;
  let manualRoutine = null;
  const aiSettings = {
    mode: localStorage.getItem('acceptance-ai-mode') ?? 'on_demand',
    configured: false,
    monthlyBudgetUsd: 5,
    projectRemainingUsd: 5,
    ownReservedOrEstimatedUsd: 0,
    model: null,
  };
  const planDetail = () => ({
    plan,
    tasks: [
      { task: plannedTask, sequence: 1 },
      ...(accepted ? [{ task, sequence: 2 }] : []),
    ],
    checklist: [],
  });
  window.__acceptance = {
    capture,
    failAIModeSave: true,
    calls: [],
    failSave: true,
    opened: [],
    unexpected: [],
    failAcceptance: true,
    failRoutineSave: true,
    routineWrites: 0,
  };
  window.open = (url) => {
    window.__acceptance.opened.push(url);
    return null;
  };
  window.navigation.addEventListener('navigate', (event) => {
    if (new URL(event.destination.url).origin !== window.location.origin) {
      event.preventDefault();
      window.__acceptance.opened.push(event.destination.url);
    }
  });
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const href = typeof input === 'string' ? input : input.url;
    const parsed = new URL(href, window.location.href);
    if (parsed.origin === window.location.origin)
      return nativeFetch(input, init);
    if (parsed.origin !== apiUrl) {
      window.__acceptance.unexpected.push(parsed.origin);
      throw Error(
        'Unexpected external request blocked by acceptance fixtures.',
      );
    }
    const path = parsed.pathname,
      body = init?.body ? JSON.parse(init.body) : {};
    window.__acceptance.calls.push({ path, body });
    let data;
    const response = (value, status = 200) =>
      new Response(JSON.stringify(value), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (path.endsWith('/user')) data = user;
    else if (path.endsWith('/get_ai_settings')) data = aiSettings;
    else if (path.endsWith('/save_ai_mode')) {
      if (window.__acceptance.failAIModeSave)
        return response({ message: 'Synthetic save failure' }, 503);
      aiSettings.mode = body.requested_mode;
      localStorage.setItem('acceptance-ai-mode', aiSettings.mode);
      data = aiSettings;
    } else if (path.endsWith('/functions/v1/ai-gateway'))
      data = { status: aiSettings.mode === 'off' ? 'off' : 'unconfigured' };
    else if (path.endsWith('/vehicles')) {
      const one = parsed.searchParams.get('id');
      data = one
        ? one.includes(stock.id)
          ? stock
          : swapped
        : [swapped, stock];
    } else if (path.endsWith('/get_vehicle_configuration'))
      data = {
        components:
          body.requested_vehicle_id === stock.id
            ? [component('engine', 'FA20')]
            : [component('engine', 'M50'), component('chassis', 'S13')],
        modifications: [],
        usageProfiles: [
          {
            usageMode:
              body.requested_vehicle_id === stock.id ? 'street' : 'track',
          },
        ],
      };
    else if (path.endsWith('/get_knowledge_maintenance_templates'))
      data = [
        {
          template: {
            id: ids.engine,
            title: 'Browser manual source review',
            kind: 'service',
            usage_mode: 'track',
            target_component_type: null,
          },
          claim: claims[0],
        },
      ];
    else if (path.endsWith('/get_vehicle_maintenance_status'))
      data = {
        items: manualRoutine ? [manualRoutine] : [],
        context: {
          vehicleId: ids.vehicle,
          mileage: { amount: 1000, unit: 'mi' },
          now: '2026-12-22T12:00:00Z',
          completedEvents: null,
          currentComponentIds: [ids.engine, ids.chassis],
        },
      };
    else if (path.endsWith('/get_vehicle_maintenance_instances'))
      data = manualRoutine ? [manualRoutine] : [];
    else if (path.endsWith('/create_maintenance_rule_once')) {
      if (!manualRoutine) {
        window.__acceptance.routineWrites++;
        const source = {
          label: body.rule_source_label,
          url: body.rule_source_url,
          version: body.rule_source_version,
        };
        const snapshot = {
          version: 1,
          origin: body.rule_origin,
          source,
          sourceSchedule: body.rule_schedule,
          schedule: body.rule_schedule,
        };
        manualRoutine = {
          rule: {
            id: ids.capture,
            vehicle_id: ids.vehicle,
            baseline_entry_id: null,
            component_id: body.rule_component_id,
            title: body.rule_title,
            kind: body.rule_kind,
            origin: body.rule_origin,
            source_label: source.label,
            source_url: source.url,
            source_version: source.version,
            source_schedule: body.rule_schedule,
            schedule: body.rule_schedule,
            version: 1,
            archived_at: null,
          },
          instance: {
            id: ids.capture,
            rule_id: ids.capture,
            rule_snapshot: snapshot,
            status: 'pending',
            last_service_at: null,
            last_service_mileage: null,
            last_service_mileage_unit: null,
            manual_due: false,
            completed_at: null,
            work_record_id: null,
            inspection_outcome: null,
          },
        };
      }
      if (window.__acceptance.failRoutineSave)
        return response(
          { code: '08006', message: 'Fixture response lost after save' },
          503,
        );
      data = manualRoutine;
    } else if (path.endsWith('/get_tasks')) data = [task, plannedTask];
    else if (path.endsWith('/get_work_plan_detail')) data = planDetail();
    else if (path.endsWith('/get_work_plan_knowledge_candidates'))
      data = {
        vehicle_id: ids.vehicle,
        candidates: accepted
          ? []
          : [
              {
                recommendation_id: ids.task,
                candidate_task: task,
                same_access_area: false,
                maintenance_due: false,
                owned_related_part: false,
                known_task_relation: false,
                high_severity_issue: false,
                upcoming_event: false,
                feedback_action: feedback,
                knowledge: [
                  {
                    claim: claims[0],
                    reason:
                      'Fictional curated relationship with planned engine access.',
                  },
                ],
              },
            ],
      };
    else if (path.endsWith('/record_recommendation_feedback')) {
      feedback = body.feedback_action;
      data = {};
    } else if (path.endsWith('/accept_sourced_work_plan_recommendation')) {
      if (window.__acceptance.failAcceptance)
        return response(
          { code: '08006', message: 'Fixture save failure' },
          503,
        );
      accepted = true;
      feedback = 'accepted';
      data = planDetail();
    } else if (path.endsWith('/get_task_detail'))
      data = {
        task,
        blockers: [],
        relations: [],
        part_requirements: [],
        related_tasks: [],
        blocking_tasks: [],
        knowledge_sources: accepted
          ? [
              {
                claimId: ids.engine,
                title: 'M50 fixture',
                version: 1,
                urls: ['https://example.invalid/support'],
              },
            ]
          : [],
      };
    else if (path.endsWith('/get_inbox_items'))
      data =
        capture.status === 'active' || body.include_completed ? [capture] : [];
    else if (path.endsWith('/get_inbox_item')) data = capture;
    else if (path.endsWith('/get_private_references'))
      data = [...references.values()].filter(
        (r) =>
          (!r.archived_at || body.include_archived) &&
          (!body.requested_vehicle_id ||
            r.vehicle_id === body.requested_vehicle_id) &&
          (!body.requested_task_id || r.task_id === body.requested_task_id) &&
          (!body.search_text ||
            r.title.toLowerCase().includes(body.search_text.toLowerCase())),
      );
    else if (path.endsWith('/get_private_reference')) {
      if (!references.has(body.requested_reference_id))
        return response({ code: 'P0002', message: 'Missing fixture' }, 404);
      data = references.get(body.requested_reference_id);
    } else if (path.endsWith('/save_private_reference')) {
      if (window.__acceptance.failSave)
        return response(
          { code: '08006', message: 'Fixture connection failure' },
          503,
        );
      const previous = references.get(body.requested_reference_id);
      if (previous && body.expected_revision !== previous.revision)
        return response({ code: 'P0001', message: 'Fixture stale edit' }, 409);
      const row = {
        id: body.requested_reference_id,
        title: body.reference_title,
        url: body.reference_url,
        notes: body.reference_notes,
        kind: body.reference_kind,
        vehicle_id: body.context_vehicle_id,
        task_id: body.context_task_id,
        source_inbox_item_id: body.source_inbox_id,
        revision: (previous?.revision ?? 0) + 1,
        archived_at: null,
        created_at: '2026-12-22T12:00:00Z',
      };
      references.set(row.id, row);
      data = row;
      if (body.source_inbox_id === capture.id) {
        capture.status = 'processed';
        capture.processed_destination_type = 'research';
        capture.processed_at = '2026-12-22T12:00:00Z';
      }
    } else if (path.endsWith('/set_private_reference_archived')) {
      data = references.get(body.requested_reference_id);
      data.archived_at = body.archive_reference ? '2026-12-22T12:00:00Z' : null;
    } else if (path.endsWith('/get_knowledge_claims'))
      data = claims.filter(
        (value) =>
          !body.search_text ||
          value.claim.title
            .toLowerCase()
            .includes(body.search_text.toLowerCase()),
      );
    else if (path.endsWith('/get_knowledge_claim'))
      data = claims.find((value) => value.claim.id === body.requested_claim_id);
    else {
      window.__acceptance.unexpected.push(path);
      return response(
        { code: 'UNEXPECTED_FIXTURE_REQUEST', message: path },
        500,
      );
    }
    return response(data);
  };
}
