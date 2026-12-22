-- Invoker rights keep every source query behind its existing owner RLS policy.
create function public.search_garage(search_text text, requested_vehicle_id uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare term text := trim(search_text);
declare query tsquery;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  if term is null or term = '' then return '[]'::jsonb; end if;
  if length(term) > 200 then
    raise check_violation using message = 'Search text is too long.';
  end if;
  if requested_vehicle_id is not null and not exists (
    select 1 from public.vehicles where id = requested_vehicle_id
  ) then
    raise no_data_found using message = 'Vehicle not found.';
  end if;
  query := websearch_to_tsquery('pg_catalog.english', term);
  -- shortcut: compute search vectors for the private V1 garage; add GIN indexes when measured search latency warrants them.
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', m.id, 'type', m.kind, 'entityType', m.entity_type, 'entityId', m.entity_id,
    'vehicleId', m.vehicle_id, 'title', m.title, 'excerpt', m.excerpt,
    'savedUrl', m.saved_url, 'occurredAt', m.occurred_at
  ) order by m.exact_title desc, m.rank desc, m.occurred_at desc, m.kind, m.id)
  from (
    select d.*,
      lower(d.title) = lower(term) as exact_title,
      ts_rank_cd(to_tsvector('pg_catalog.english', d.body), query) as rank,
      case when to_tsvector('pg_catalog.english', d.body) @@ query then
        ts_headline('pg_catalog.english', d.body, query,
          'StartSel="", StopSel="", MaxFragments=2, MaxWords=30, MinWords=10')
      else substring(d.body from greatest(1, strpos(lower(d.body), lower(term)) - 80) for 240) end as excerpt
    from (
      select v.id, 'vehicle'::text as kind, 'vehicle'::text as entity_type,
        v.id as entity_id, v.id as vehicle_id,
        coalesce(v.nickname, v.year::text || ' ' || v.make || ' ' || v.model) as title,
        concat_ws(' ', v.nickname, v.year, v.make, v.model, v.configuration_state) as body,
        null::text as saved_url, v.created_at as occurred_at
      from public.vehicles v
      union all
      select i.id, 'issue', 'issue', i.id, i.vehicle_id, i.title,
        concat_ws(' ', i.title, i.description, i.component_area), null, i.created_at
      from public.issues i
      union all
      select t.id, 'task', 'task', t.id, t.vehicle_id, t.title,
        concat_ws(' ', t.title, t.description, t.component_area), null, t.created_at
      from public.tasks t
      union all
      select p.id, 'work_plan', 'work_plan', p.id, p.vehicle_id, p.title,
        concat_ws(' ', p.title, (select string_agg(c.body, ' ') from public.work_plan_checklist_items c where c.work_plan_id = p.id)),
        null, p.created_at
      from public.work_plans p
      union all
      select vp.id, 'part', 'vehicle_part', vp.id, vp.vehicle_id, p.name,
        concat_ws(' ', p.name, p.manufacturer, p.part_number, p.category, p.notes,
          vp.fitment_context, vp.purchase_url,
          (select string_agg(concat_ws(' ', o.retailer, o.seller, o.product_url), ' ')
            from public.retailer_offers o where o.vehicle_part_id = vp.id)),
        vp.purchase_url, vp.created_at
      from public.vehicle_parts vp join public.parts p on p.id = vp.part_id
      union all
      select r.id, 'work_record', 'work_record', r.id, r.vehicle_id, r.title,
        concat_ws(' ', r.title, r.notes,
          (select string_agg(t.task_title, ' ') from public.work_record_tasks t where t.work_record_id = r.id),
          (select string_agg(p.part_name, ' ') from public.work_record_parts p where p.work_record_id = r.id)),
        null, r.completed_at
      from public.work_records r
      union all
      select n.id, 'note', n.entity_type, n.entity_id, n.vehicle_id, 'Saved note',
        concat_ws(' ', n.body, n.transcript), null, n.created_at
      from public.notes n
      union all
      select n.id, 'note', 'issue', i.id, i.vehicle_id, 'Issue note: ' || i.title,
        n.body, null, n.created_at
      from public.issue_notes n join public.issues i on i.id = n.issue_id
      union all
      select i.id, 'inbox_item', 'inbox_item', i.id, i.vehicle_id,
        coalesce(initcap(i.processed_destination_type), 'Inbox capture'),
        concat_ws(' ', i.raw_text, i.saved_url), i.saved_url, i.created_at
      from public.inbox_items i where i.status <> 'dismissed'
      union all
      select e.id, 'configuration', 'vehicle', e.vehicle_id, e.vehicle_id, e.title,
        concat_ws(' ', e.title,
          e.previous_value ->> 'manufacturer', e.previous_value ->> 'family', e.previous_value ->> 'model', e.previous_value ->> 'variant', e.previous_value ->> 'notes', e.previous_value ->> 'configuration_state',
          e.recorded_value ->> 'manufacturer', e.recorded_value ->> 'family', e.recorded_value ->> 'model', e.recorded_value ->> 'variant', e.recorded_value ->> 'notes', e.recorded_value ->> 'configuration_state'),
        null, e.occurred_at
      from public.vehicle_configuration_events e
      union all
      select h.id, 'issue', 'issue', i.id, i.vehicle_id,
        i.title || ': ' || replace(h.event_type, '_', ' '),
        concat_ws(' ', i.title, h.details), null, h.occurred_at
      from public.issue_history h join public.issues i on i.id = h.issue_id
      where h.details is not null
    ) d
    where (requested_vehicle_id is null or d.vehicle_id = requested_vehicle_id)
      and (to_tsvector('pg_catalog.english', d.body) @@ query
        or strpos(lower(d.body), lower(term)) > 0)
    order by exact_title desc, rank desc, d.occurred_at desc, d.kind, d.id
    limit 50
  ) m), '[]'::jsonb);
end;
$$;
revoke all on function public.search_garage(text, uuid) from public;
grant execute on function public.search_garage(text, uuid) to authenticated;

-- Fetch a search-selected capture directly, including processed notes/references.
create function public.get_inbox_item(requested_inbox_item_id uuid)
returns public.inbox_items language sql stable security invoker set search_path = '' as $$
  select * from public.inbox_items where id = requested_inbox_item_id;
$$;
revoke all on function public.get_inbox_item(uuid) from public;
grant execute on function public.get_inbox_item(uuid) to authenticated;
