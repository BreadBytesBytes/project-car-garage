create or replace function private.record_vehicle_part_lifecycle_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare event_mileage integer;
declare event_date date;
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select current_mileage into event_mileage
  from public.vehicles where id = new.vehicle_id;
  event_date := case new.status
    when 'ordered' then coalesce(new.order_date, current_date)
    when 'owned' then coalesce(new.received_date, current_date)
    when 'installed' then coalesce(new.installed_date, current_date)
    when 'removed' then coalesce(new.removed_date, current_date)
    else current_date
  end;
  insert into public.vehicle_part_lifecycle_events (
    vehicle_part_id, previous_status, status,
    occurred_at, occurred_on, mileage
  ) values (
    new.id,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status,
    case when tg_op = 'INSERT'
      then coalesce(new.updated_at, clock_timestamp())
      else clock_timestamp()
    end,
    event_date,
    case when new.status = 'installed'
      then coalesce(new.installed_mileage, event_mileage)
      else event_mileage
    end
  );
  return new;
end;
$$;
