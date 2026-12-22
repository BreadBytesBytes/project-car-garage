alter table public.maintenance_rules
  add column baseline_entry_id uuid unique references public.maintenance_baseline_entries (id);
alter table public.maintenance_instances
  add column last_service_on date,
  add column last_service_notes text check (length(last_service_notes) <= 10000);

create function private.replace_pending_maintenance_instance(previous_instance public.maintenance_instances)
returns uuid language plpgsql set search_path = '' as $$
declare replacement_id uuid;
begin
  update public.maintenance_instances set status = 'canceled' where id = previous_instance.id;
  insert into public.maintenance_instances (
    rule_id, last_service_at, last_service_on, last_service_mileage,
    last_service_mileage_unit, last_service_notes, manual_due
  ) values (
    previous_instance.rule_id, previous_instance.last_service_at, previous_instance.last_service_on,
    previous_instance.last_service_mileage, previous_instance.last_service_mileage_unit,
    previous_instance.last_service_notes, previous_instance.manual_due
  ) returning id into replacement_id;
  return replacement_id;
end;
$$;

create function private.sync_maintenance_baseline(entry public.maintenance_baseline_entries)
returns void language plpgsql set search_path = '' as $$
declare
  linked_rule public.maintenance_rules;
  pending_instance public.maintenance_instances;
  previous_instance public.maintenance_instances;
begin
  select * into linked_rule from public.maintenance_rules where baseline_entry_id = entry.id for update;
  if not found then
    insert into public.maintenance_rules (
      vehicle_id, baseline_entry_id, title, kind, origin, source_label, source_version,
      source_schedule, schedule, archived_at
    ) values (
      entry.vehicle_id, entry.id, entry.label, 'service', 'user_custom', 'Owner baseline', '1',
      '{"mode":"manual"}', '{"mode":"manual"}',
      case when entry.status = 'not_applicable' then now() end
    ) returning * into linked_rule;
  else
    update public.maintenance_rules set title = entry.label,
      archived_at = case when entry.status = 'not_applicable' then coalesce(archived_at, now()) else null end
    where id = linked_rule.id;
  end if;
  select * into pending_instance from public.maintenance_instances where rule_id = linked_rule.id and status = 'pending' for update;
  if not found then
    insert into public.maintenance_instances (rule_id, manual_due)
    values (linked_rule.id, entry.status = 'needs_attention');
    return;
  end if;
  previous_instance := pending_instance;
  if entry.status = 'unknown' then
    pending_instance.last_service_at := null;
    pending_instance.last_service_on := null;
    pending_instance.last_service_mileage := null;
    pending_instance.last_service_mileage_unit := null;
    pending_instance.last_service_notes := null;
  end if;
  pending_instance.manual_due := entry.status = 'needs_attention';
  if pending_instance is distinct from previous_instance then
    perform private.replace_pending_maintenance_instance(pending_instance);
  end if;
end;
$$;

create function private.maintenance_baseline_changed()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform private.sync_maintenance_baseline(new);
  return null;
end;
$$;
create trigger maintenance_baseline_sync after insert or update on public.maintenance_baseline_entries
for each row execute function private.maintenance_baseline_changed();

-- Existing user classifications become manual routines; no service dates or intervals are inferred.
do $$
declare entry public.maintenance_baseline_entries;
begin
  for entry in select * from public.maintenance_baseline_entries loop
    perform private.sync_maintenance_baseline(entry);
  end loop;
end;
$$;

create or replace function public.save_vehicle_maintenance_baseline(
  requested_vehicle_id uuid, baseline_item_key text, baseline_label text,
  baseline_status text, baseline_notes text default null
)
returns public.maintenance_baseline_entries language plpgsql security definer set search_path = '' as $$
declare saved_entry public.maintenance_baseline_entries;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  perform pg_advisory_xact_lock(hashtextextended(requested_vehicle_id::text, 0));
  if trim(coalesce(baseline_item_key, '')) = '' or trim(coalesce(baseline_label, '')) = '' then
    raise check_violation using message = 'Baseline key and label are required.';
  end if;
  if baseline_status is null or baseline_status not in ('known', 'unknown', 'needs_attention', 'not_applicable')
    or length(baseline_notes) > 10000 then
    raise check_violation using message = 'Check the baseline status and notes.';
  end if;
  insert into public.maintenance_baseline_entries (vehicle_id, item_key, label, status, notes)
  values (requested_vehicle_id, trim(baseline_item_key), trim(baseline_label), baseline_status, nullif(trim(baseline_notes), ''))
  on conflict (vehicle_id, item_key) do update set label = excluded.label, status = excluded.status, notes = excluded.notes
  returning * into saved_entry;
  return saved_entry;
end;
$$;

create function private.assert_pending_maintenance_instance(requested_instance_id uuid)
returns public.maintenance_instances language plpgsql security definer set search_path = '' as $$
declare
  pending_instance public.maintenance_instances;
  linked_rule public.maintenance_rules;
begin
  select r.* into linked_rule from public.maintenance_rules r
  join public.maintenance_instances i on i.rule_id = r.id
  join public.vehicles v on v.id = r.vehicle_id join public.garages g on g.id = v.garage_id
  where i.id = requested_instance_id and g.owner_id = (select auth.uid());
  if not found then raise no_data_found using message = 'Maintenance instance not found.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(linked_rule.vehicle_id::text, 0));
  select * into linked_rule from public.maintenance_rules where id = linked_rule.id for update;
  select * into pending_instance from public.maintenance_instances where id = requested_instance_id for update;
  if not found then raise no_data_found using message = 'Maintenance instance not found.'; end if;
  if pending_instance.status <> 'pending' or linked_rule.archived_at is not null then
    raise exception using errcode = 'P0001', message = 'Maintenance changed. Reload before saving.';
  end if;
  if linked_rule.component_id is not null then
    perform 1 from public.vehicle_components where id = linked_rule.component_id and is_current for share;
    if not found then raise exception using errcode = 'P0001', message = 'The component is no longer current.'; end if;
  end if;
  return pending_instance;
end;
$$;

create function public.record_previous_maintenance_service(
  requested_instance_id uuid, service_on date, service_mileage integer,
  service_mileage_unit text, service_notes text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pending_instance public.maintenance_instances;
  baseline_id uuid;
  owner_time_zone text;
  replacement_id uuid;
begin
  pending_instance := private.assert_pending_maintenance_instance(requested_instance_id);
  select time_zone into owner_time_zone from public.profiles where id = (select auth.uid());
  if not exists (select 1 from pg_timezone_names where name = owner_time_zone) then
    raise check_violation using message = 'Check your account timezone.';
  end if;
  if service_on > (now() at time zone owner_time_zone)::date
    or service_on < date '0001-01-01'
    or service_mileage < 0
    or (service_mileage is null) <> (service_mileage_unit is null)
    or (service_mileage_unit is not null and service_mileage_unit not in ('mi', 'km'))
    or (service_on is null and service_mileage is null)
    or length(service_notes) > 10000 then
    raise check_violation using message = 'Enter a past service date and/or nonnegative mileage with units.';
  end if;
  pending_instance.last_service_at := service_on::timestamp at time zone owner_time_zone;
  pending_instance.last_service_on := service_on;
  pending_instance.last_service_mileage := service_mileage;
  pending_instance.last_service_mileage_unit := service_mileage_unit;
  pending_instance.last_service_notes := nullif(trim(service_notes), '');
  replacement_id := private.replace_pending_maintenance_instance(pending_instance);
  select baseline_entry_id into baseline_id from public.maintenance_rules where id = pending_instance.rule_id;
  update public.maintenance_baseline_entries set status = 'known'
  where id = baseline_id and status <> 'needs_attention';
  return private.maintenance_item(replacement_id);
end;
$$;

create function public.override_maintenance_schedule(requested_instance_id uuid, new_schedule jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pending_instance public.maintenance_instances;
  replacement_id uuid;
begin
  pending_instance := private.assert_pending_maintenance_instance(requested_instance_id);
  if not private.valid_maintenance_schedule(new_schedule) then
    raise check_violation using message = 'Invalid maintenance schedule.';
  end if;
  if (select schedule from public.maintenance_rules where id = pending_instance.rule_id) = new_schedule then
    return private.maintenance_item(requested_instance_id);
  end if;
  update public.maintenance_rules set schedule = new_schedule, version = version + 1 where id = pending_instance.rule_id;
  replacement_id := private.replace_pending_maintenance_instance(pending_instance);
  return private.maintenance_item(replacement_id);
end;
$$;

create function public.get_vehicle_maintenance_status(requested_vehicle_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.maintenance_item(i.id) order by r.created_at, r.id)
      from public.maintenance_instances i join public.maintenance_rules r on r.id = i.rule_id
      where r.vehicle_id = requested_vehicle_id and i.status = 'pending'), '[]'::jsonb),
    'context', jsonb_build_object('vehicleId', requested_vehicle_id, 'now', now(),
      'mileage', (select jsonb_build_object('amount', current_mileage, 'unit', mileage_unit)
        from public.vehicles where id = requested_vehicle_id),
      'currentComponentIds', coalesce((select jsonb_agg(id) from public.vehicle_components
        where vehicle_id = requested_vehicle_id and is_current), '[]'::jsonb),
      'completedEvents', null)
  );
end;
$$;

revoke all on function private.replace_pending_maintenance_instance(public.maintenance_instances) from public, anon, authenticated;
revoke all on function private.sync_maintenance_baseline(public.maintenance_baseline_entries) from public, anon, authenticated;
revoke all on function private.maintenance_baseline_changed() from public, anon, authenticated;
revoke all on function private.assert_pending_maintenance_instance(uuid) from public, anon, authenticated;
revoke all on function public.save_vehicle_maintenance_baseline(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_vehicle_maintenance_baseline(uuid) from public, anon, authenticated;
revoke all on function public.record_previous_maintenance_service(uuid, date, integer, text, text) from public, anon, authenticated;
revoke all on function public.override_maintenance_schedule(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.get_vehicle_maintenance_status(uuid) from public, anon, authenticated;
grant execute on function public.save_vehicle_maintenance_baseline(uuid, text, text, text, text) to authenticated;
grant execute on function public.get_vehicle_maintenance_baseline(uuid) to authenticated;
grant execute on function public.record_previous_maintenance_service(uuid, date, integer, text, text) to authenticated;
grant execute on function public.override_maintenance_schedule(uuid, jsonb) to authenticated;
grant execute on function public.get_vehicle_maintenance_status(uuid) to authenticated;
