create table public.parts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  manufacturer text check (
    manufacturer is null or length(trim(manufacturer)) between 1 and 100
  ),
  name text not null check (length(trim(name)) between 1 and 200),
  part_number text check (
    part_number is null or length(trim(part_number)) between 1 and 100
  ),
  category text check (
    category is null or length(trim(category)) between 1 and 100
  ),
  notes text check (notes is null or length(trim(notes)) between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.vehicle_parts (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  part_id uuid not null references public.parts (id) on delete cascade,
  status text not null default 'wanted' check (
    status in (
      'wanted', 'researching', 'ordered', 'owned', 'installed',
      'removed', 'sold', 'returned', 'canceled'
    )
  ),
  quantity integer not null default 1 check (quantity between 1 and 9999),
  fitment_scope text not null default 'vehicle' check (
    fitment_scope in (
      'vehicle', 'chassis', 'engine', 'transmission', 'modification', 'custom'
    )
  ),
  fitment_entity_id uuid,
  fitment_status text not null default 'unknown' check (
    fitment_status in ('unknown', 'claimed', 'verified', 'incompatible')
  ),
  fitment_context text check (
    fitment_context is null
    or length(trim(fitment_context)) between 1 and 500
  ),
  order_date date,
  received_date date,
  installed_date date,
  installed_mileage integer check (
    installed_mileage is null or installed_mileage >= 0
  ),
  removed_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (fitment_scope = 'vehicle' and fitment_entity_id is null)
    or (
      fitment_scope in ('chassis', 'engine', 'transmission', 'modification')
      and fitment_entity_id is not null
    )
    or (
      fitment_scope = 'custom'
      and fitment_entity_id is null
      and fitment_context is not null
    )
  ),
  check (
    received_date is null or order_date is null or received_date >= order_date
  ),
  check (
    installed_date is null
    or received_date is null
    or installed_date >= received_date
  ),
  check (
    removed_date is null
    or installed_date is null
    or removed_date >= installed_date
  )
);

create index parts_owner_name_idx on public.parts (owner_id, lower(name));
create index parts_owner_part_number_idx
on public.parts (owner_id, lower(part_number))
where part_number is not null;
create index vehicle_parts_vehicle_status_idx
on public.vehicle_parts (vehicle_id, status, created_at);
create index vehicle_parts_part_id_idx on public.vehicle_parts (part_id);

create trigger parts_set_updated_at
before update on public.parts
for each row execute function private.set_updated_at();

create trigger vehicle_parts_set_updated_at
before update on public.vehicle_parts
for each row execute function private.set_updated_at();

alter table public.parts enable row level security;
alter table public.vehicle_parts enable row level security;

revoke all on table public.parts from anon, authenticated;
revoke all on table public.vehicle_parts from anon, authenticated;
grant select on table public.parts to authenticated;
grant select on table public.vehicle_parts to authenticated;

create policy "Owners can read parts" on public.parts
for select to authenticated using (owner_id = (select auth.uid()));

create policy "Owners can read vehicle parts" on public.vehicle_parts
for select to authenticated using (
  exists (
    select 1
    from public.vehicles
    join public.garages on garages.id = vehicles.garage_id
    where vehicles.id = vehicle_parts.vehicle_id
      and garages.owner_id = (select auth.uid())
  )
);

alter table public.task_part_requirements
drop constraint task_part_requirements_requirement_type_check;

alter table public.task_part_requirements
add constraint task_part_requirements_requirement_type_check
check (requirement_type in ('required', 'optional', 'related'));

-- ponytail: Existing Phase 2 UUID placeholders remain readable; new relationships
-- must reference a real VehiclePart. Validate this constraint during P3-04 cleanup.
alter table public.task_part_requirements
add constraint task_part_requirements_vehicle_part_fk
foreign key (part_id) references public.vehicle_parts (id) on delete cascade
not valid;

create index task_part_requirements_part_id_idx
on public.task_part_requirements (part_id);

create function private.assert_part_owner(requested_part_id uuid)
returns public.parts language plpgsql security definer set search_path = ''
as $$
declare owned_part public.parts;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select * into owned_part from public.parts
  where id = requested_part_id and owner_id = (select auth.uid());
  if owned_part.id is null then
    raise no_data_found using message = 'Part not found.';
  end if;
  return owned_part;
end;
$$;

create function private.assert_vehicle_part_owner(requested_vehicle_part_id uuid)
returns public.vehicle_parts language plpgsql security definer set search_path = ''
as $$
declare owned_vehicle_part public.vehicle_parts;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  select vehicle_parts.* into owned_vehicle_part
  from public.vehicle_parts
  join public.vehicles on vehicles.id = vehicle_parts.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where vehicle_parts.id = requested_vehicle_part_id
    and garages.owner_id = (select auth.uid());
  if owned_vehicle_part.id is null then
    raise no_data_found using message = 'Vehicle Part not found.';
  end if;
  return owned_vehicle_part;
end;
$$;

create function private.assert_vehicle_part_fitment(
  requested_vehicle_id uuid,
  requested_scope text,
  requested_entity_id uuid,
  requested_context text
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if requested_scope not in (
    'vehicle', 'chassis', 'engine', 'transmission', 'modification', 'custom'
  ) then
    raise check_violation using message = 'Invalid Part fitment scope.';
  end if;
  if requested_scope = 'vehicle' and requested_entity_id is not null then
    raise check_violation using message = 'Vehicle fitment cannot target another entity.';
  end if;
  if requested_scope = 'custom' then
    if requested_entity_id is not null
      or nullif(trim(requested_context), '') is null then
      raise check_violation using message = 'Custom fitment requires a description.';
    end if;
  elsif requested_scope in ('chassis', 'engine', 'transmission') then
    if not exists (
      select 1 from public.vehicle_components
      where id = requested_entity_id
        and vehicle_id = requested_vehicle_id
        and component_type = requested_scope
    ) then
      raise no_data_found using message = 'Vehicle component not found.';
    end if;
  elsif requested_scope = 'modification' and not exists (
    select 1 from public.modifications
    where id = requested_entity_id and vehicle_id = requested_vehicle_id
  ) then
    raise no_data_found using message = 'Vehicle modification not found.';
  end if;
end;
$$;

create function private.get_vehicle_part_detail(requested_vehicle_part_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'part', to_jsonb(parts),
    'vehicle_part', to_jsonb(vehicle_parts),
    'task_relations', coalesce((
      select jsonb_agg(to_jsonb(task_part_requirements) order by created_at, task_id)
      from public.task_part_requirements
      where part_id = vehicle_parts.id
    ), '[]'::jsonb)
  )
  from public.vehicle_parts
  join public.parts on parts.id = vehicle_parts.part_id
  where vehicle_parts.id = requested_vehicle_part_id;
$$;

revoke all on function private.assert_part_owner(uuid) from public;
revoke all on function private.assert_vehicle_part_owner(uuid) from public;
revoke all on function private.assert_vehicle_part_fitment(uuid, text, uuid, text) from public;
revoke all on function private.get_vehicle_part_detail(uuid) from public;

create function public.create_vehicle_part(
  requested_vehicle_id uuid,
  part_name text,
  part_manufacturer text default null,
  part_number text default null,
  part_category text default null,
  part_notes text default null,
  lifecycle_status text default 'wanted',
  part_quantity integer default 1,
  part_fitment_scope text default 'vehicle',
  part_fitment_entity_id uuid default null,
  part_fitment_status text default 'unknown',
  part_fitment_context text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare created_part public.parts;
declare created_vehicle_part public.vehicle_parts;
begin
  perform private.assert_vehicle_owner(requested_vehicle_id);
  perform private.assert_vehicle_part_fitment(
    requested_vehicle_id,
    part_fitment_scope,
    part_fitment_entity_id,
    part_fitment_context
  );
  insert into public.parts (
    owner_id, manufacturer, name, part_number, category, notes
  ) values (
    (select auth.uid()),
    nullif(trim(part_manufacturer), ''),
    trim(part_name),
    nullif(trim(part_number), ''),
    nullif(trim(part_category), ''),
    nullif(trim(part_notes), '')
  ) returning * into created_part;
  insert into public.vehicle_parts (
    vehicle_id, part_id, status, quantity, fitment_scope,
    fitment_entity_id, fitment_status, fitment_context
  ) values (
    requested_vehicle_id, created_part.id, lifecycle_status, part_quantity,
    part_fitment_scope, part_fitment_entity_id, part_fitment_status,
    nullif(trim(part_fitment_context), '')
  ) returning * into created_vehicle_part;
  return private.get_vehicle_part_detail(created_vehicle_part.id);
end;
$$;

create function public.get_vehicle_parts(
  requested_vehicle_id uuid default null,
  include_terminal boolean default false,
  search_text text default null
)
returns setof jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Authentication required.';
  end if;
  if requested_vehicle_id is not null then
    perform private.assert_vehicle_owner(requested_vehicle_id);
  end if;
  return query
  select private.get_vehicle_part_detail(vehicle_parts.id)
  from public.vehicle_parts
  join public.parts on parts.id = vehicle_parts.part_id
  join public.vehicles on vehicles.id = vehicle_parts.vehicle_id
  join public.garages on garages.id = vehicles.garage_id
  where garages.owner_id = (select auth.uid())
    and (
      requested_vehicle_id is null
      or vehicle_parts.vehicle_id = requested_vehicle_id
    )
    and (
      include_terminal
      or vehicle_parts.status not in ('sold', 'returned', 'canceled')
    )
    and (
      nullif(trim(search_text), '') is null
      or parts.name ilike '%' || trim(search_text) || '%'
      or parts.manufacturer ilike '%' || trim(search_text) || '%'
      or parts.part_number ilike '%' || trim(search_text) || '%'
    )
  order by
    case vehicle_parts.status
      when 'owned' then 1
      when 'ordered' then 2
      when 'researching' then 3
      when 'wanted' then 4
      when 'installed' then 5
      when 'removed' then 6
      else 7
    end,
    parts.name,
    vehicle_parts.created_at,
    vehicle_parts.id;
end;
$$;

create function public.get_vehicle_part(requested_vehicle_part_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  return private.get_vehicle_part_detail(requested_vehicle_part_id);
end;
$$;

create function public.set_vehicle_part_lifecycle_status(
  requested_vehicle_part_id uuid,
  requested_status text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  update public.vehicle_parts set status = requested_status
  where id = requested_vehicle_part_id;
  return private.get_vehicle_part_detail(requested_vehicle_part_id);
end;
$$;

create function public.mark_vehicle_part_received(
  requested_vehicle_part_id uuid,
  received_on date default current_date
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_vehicle_part_owner(requested_vehicle_part_id);
  if received_on > current_date then
    raise check_violation using message = 'Received date cannot be in the future.';
  end if;
  update public.vehicle_parts
  set status = 'owned', received_date = received_on
  where id = requested_vehicle_part_id;
  return private.get_vehicle_part_detail(requested_vehicle_part_id);
end;
$$;

create function public.associate_vehicle_part_task(
  requested_vehicle_part_id uuid,
  requested_task_id uuid,
  requested_relationship text
)
returns public.task_part_requirements
language plpgsql security definer set search_path = ''
as $$
declare owned_vehicle_part public.vehicle_parts;
declare owned_task public.tasks;
declare created_relation public.task_part_requirements;
begin
  owned_vehicle_part := private.assert_vehicle_part_owner(requested_vehicle_part_id);
  owned_task := private.assert_task_owner(requested_task_id);
  if owned_vehicle_part.vehicle_id <> owned_task.vehicle_id then
    raise check_violation using message = 'Part and Task must share a Vehicle.';
  end if;
  insert into public.task_part_requirements (
    task_id, part_id, requirement_type
  ) values (
    requested_task_id, requested_vehicle_part_id, requested_relationship
  )
  on conflict (task_id, part_id)
  do update set requirement_type = excluded.requirement_type
  returning * into created_relation;
  perform private.refresh_task_readiness(requested_task_id, false);
  return created_relation;
end;
$$;

create or replace function public.add_task_part_requirement(
  requested_task_id uuid,
  requested_part_id uuid,
  requested_requirement_type text
)
returns public.task_part_requirements
language plpgsql security definer set search_path = ''
as $$
begin
  return public.associate_vehicle_part_task(
    requested_part_id,
    requested_task_id,
    requested_requirement_type
  );
end;
$$;

revoke all on function public.create_vehicle_part(
  uuid, text, text, text, text, text, text, integer, text, uuid, text, text
) from public;
revoke all on function public.get_vehicle_parts(uuid, boolean, text) from public;
revoke all on function public.get_vehicle_part(uuid) from public;
revoke all on function public.set_vehicle_part_lifecycle_status(uuid, text) from public;
revoke all on function public.mark_vehicle_part_received(uuid, date) from public;
revoke all on function public.associate_vehicle_part_task(uuid, uuid, text) from public;

grant execute on function public.create_vehicle_part(
  uuid, text, text, text, text, text, text, integer, text, uuid, text, text
) to authenticated;
grant execute on function public.get_vehicle_parts(uuid, boolean, text) to authenticated;
grant execute on function public.get_vehicle_part(uuid) to authenticated;
grant execute on function public.set_vehicle_part_lifecycle_status(uuid, text) to authenticated;
grant execute on function public.mark_vehicle_part_received(uuid, date) to authenticated;
grant execute on function public.associate_vehicle_part_task(uuid, uuid, text) to authenticated;
