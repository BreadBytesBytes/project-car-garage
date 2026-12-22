create function public.get_vehicle_configuration(requested_vehicle_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);

  return jsonb_build_object(
    'components', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', component.id,
        'vehicleId', component.vehicle_id,
        'componentType', component.component_type,
        'manufacturer', component.manufacturer,
        'family', component.family,
        'model', component.model,
        'variant', component.variant,
        'origin', component.origin,
        'isCurrent', component.is_current,
        'installedOn', component.installed_on,
        'installedMileage', component.installed_mileage,
        'removedOn', component.removed_on,
        'notes', component.notes,
        'createdAt', component.created_at,
        'updatedAt', component.updated_at
      ) order by component.component_type)
      from public.vehicle_components as component
      where component.vehicle_id = requested_vehicle_id
        and component.is_current
    ), '[]'::jsonb),
    'modifications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', modification.id,
        'vehicleId', modification.vehicle_id,
        'category', modification.category,
        'name', modification.name,
        'manufacturer', modification.manufacturer,
        'partNumber', modification.part_number,
        'status', modification.status,
        'installedOn', modification.installed_on,
        'installedMileage', modification.installed_mileage,
        'removedOn', modification.removed_on,
        'notes', modification.notes,
        'createdAt', modification.created_at,
        'updatedAt', modification.updated_at
      ) order by modification.created_at)
      from public.modifications as modification
      where modification.vehicle_id = requested_vehicle_id
    ), '[]'::jsonb),
    'usageProfiles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'vehicleId', usage.vehicle_id,
        'usageMode', usage.usage_mode,
        'isPrimary', usage.is_primary,
        'intensity', usage.intensity,
        'createdAt', usage.created_at,
        'updatedAt', usage.updated_at
      ) order by usage.is_primary desc, usage.usage_mode)
      from public.vehicle_usage_profiles as usage
      where usage.vehicle_id = requested_vehicle_id
    ), '[]'::jsonb)
  );
end;
$$;

create function public.save_vehicle_configuration(
  requested_vehicle_id uuid,
  new_configuration_state text,
  current_components jsonb,
  saved_modifications jsonb,
  selected_usage_modes text[],
  selected_primary_usage_mode text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  component jsonb;
  modification jsonb;
  requested_component_type text;
  component_origin text;
  requested_modification_id uuid;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);

  if new_configuration_state not in ('stock', 'modified', 'swapped') then
    raise check_violation using message = 'Invalid configuration state.';
  end if;
  if current_components is null
    or saved_modifications is null
    or jsonb_typeof(current_components) <> 'array'
    or jsonb_typeof(saved_modifications) <> 'array' then
    raise check_violation using message = 'Configuration inputs must be arrays.';
  end if;
  if coalesce(cardinality(selected_usage_modes), 0) = 0 then
    raise check_violation using message = 'Choose at least one usage mode.';
  end if;
  if exists (
    select 1 from unnest(selected_usage_modes) as usage_mode
    where usage_mode not in ('street', 'track', 'autocross', 'drag', 'rally', 'off_road', 'show', 'storage', 'other')
  ) then
    raise check_violation using message = 'Invalid usage mode.';
  end if;
  if selected_primary_usage_mode is not null
    and not (selected_primary_usage_mode = any(selected_usage_modes)) then
    raise check_violation using message = 'Primary usage must be selected.';
  end if;

  update public.vehicles
  set configuration_state = new_configuration_state
  where id = requested_vehicle_id;

  for component in select value from jsonb_array_elements(current_components)
  loop
    requested_component_type := component ->> 'componentType';
    component_origin := component ->> 'origin';

    if requested_component_type not in ('chassis', 'engine', 'transmission', 'differential', 'other')
      or component_origin not in ('original', 'swapped', 'unknown_history', 'user_entered') then
      raise check_violation using message = 'Invalid component type or origin.';
    end if;

    if exists (
      select 1
      from public.vehicle_components as existing
      where existing.vehicle_id = requested_vehicle_id
        and existing.component_type = requested_component_type
        and existing.is_current
        and existing.origin = component_origin
        and existing.manufacturer is not distinct from nullif(trim(component ->> 'manufacturer'), '')
        and existing.family is not distinct from nullif(trim(component ->> 'family'), '')
        and existing.model is not distinct from nullif(trim(component ->> 'model'), '')
        and existing.variant is not distinct from nullif(trim(component ->> 'variant'), '')
        and existing.installed_on is not distinct from nullif(component ->> 'installedOn', '')::date
        and existing.installed_mileage is not distinct from nullif(component ->> 'installedMileage', '')::integer
        and existing.notes is not distinct from nullif(trim(component ->> 'notes'), '')
    ) then
      continue;
    end if;

    update public.vehicle_components
    set
      is_current = false,
      removed_on = coalesce(nullif(component ->> 'installedOn', '')::date, removed_on)
    where vehicle_id = requested_vehicle_id
      and vehicle_components.component_type = requested_component_type
      and is_current;

    insert into public.vehicle_components (
      vehicle_id,
      component_type,
      manufacturer,
      family,
      model,
      variant,
      origin,
      installed_on,
      installed_mileage,
      notes
    ) values (
      requested_vehicle_id,
      requested_component_type,
      nullif(trim(component ->> 'manufacturer'), ''),
      nullif(trim(component ->> 'family'), ''),
      nullif(trim(component ->> 'model'), ''),
      nullif(trim(component ->> 'variant'), ''),
      component_origin,
      nullif(component ->> 'installedOn', '')::date,
      nullif(component ->> 'installedMileage', '')::integer,
      nullif(trim(component ->> 'notes'), '')
    );
  end loop;

  for modification in select value from jsonb_array_elements(saved_modifications)
  loop
    if trim(coalesce(modification ->> 'category', '')) = ''
      or trim(coalesce(modification ->> 'name', '')) = '' then
      raise check_violation using message = 'Modification category and name are required.';
    end if;

    requested_modification_id := nullif(modification ->> 'id', '')::uuid;
    if requested_modification_id is null then
      insert into public.modifications (
        vehicle_id, category, name, manufacturer, part_number, status,
        installed_on, installed_mileage, removed_on, notes
      ) values (
        requested_vehicle_id,
        trim(modification ->> 'category'),
        trim(modification ->> 'name'),
        nullif(trim(modification ->> 'manufacturer'), ''),
        nullif(trim(modification ->> 'partNumber'), ''),
        coalesce(nullif(modification ->> 'status', ''), 'installed'),
        nullif(modification ->> 'installedOn', '')::date,
        nullif(modification ->> 'installedMileage', '')::integer,
        nullif(modification ->> 'removedOn', '')::date,
        nullif(trim(modification ->> 'notes'), '')
      );
    else
      update public.modifications
      set
        category = trim(modification ->> 'category'),
        name = trim(modification ->> 'name'),
        manufacturer = nullif(trim(modification ->> 'manufacturer'), ''),
        part_number = nullif(trim(modification ->> 'partNumber'), ''),
        status = coalesce(nullif(modification ->> 'status', ''), 'installed'),
        installed_on = nullif(modification ->> 'installedOn', '')::date,
        installed_mileage = nullif(modification ->> 'installedMileage', '')::integer,
        removed_on = nullif(modification ->> 'removedOn', '')::date,
        notes = nullif(trim(modification ->> 'notes'), '')
      where id = requested_modification_id
        and vehicle_id = requested_vehicle_id;

      if not found then
        raise no_data_found using message = 'Modification not found.';
      end if;
    end if;
  end loop;

  delete from public.vehicle_usage_profiles
  where vehicle_id = requested_vehicle_id;

  insert into public.vehicle_usage_profiles (vehicle_id, usage_mode, is_primary)
  select
    requested_vehicle_id,
    usage_mode,
    usage_mode = selected_primary_usage_mode
  from (select distinct unnest(selected_usage_modes) as usage_mode) as selected;
end;
$$;

revoke all on function public.get_vehicle_configuration(uuid) from public;
revoke all on function public.save_vehicle_configuration(uuid, text, jsonb, jsonb, text[], text) from public;

grant execute on function public.get_vehicle_configuration(uuid) to authenticated;
grant execute on function public.save_vehicle_configuration(uuid, text, jsonb, jsonb, text[], text) to authenticated;
