alter table public.profiles
  add column notification_preset text not null default 'normal' check(notification_preset in ('minimal','normal','detailed','off')),
  add column notify_maintenance boolean not null default true,
  add column notify_events boolean not null default true,
  add column notify_blockers boolean not null default true,
  add column notify_work boolean not null default true;

create function public.get_notification_preferences()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise insufficient_privilege; end if;
  return (select jsonb_build_object('preset',notification_preset,'maintenance',notify_maintenance,
    'events',notify_events,'blockers',notify_blockers,'work',notify_work) from public.profiles where id=(select auth.uid()));
end;
$$;
create function public.save_notification_preferences(
  preset text, maintenance_enabled boolean, events_enabled boolean, blockers_enabled boolean, work_enabled boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise insufficient_privilege; end if;
  if preset is null or preset not in ('minimal','normal','detailed','off') or maintenance_enabled is null
    or events_enabled is null or blockers_enabled is null or work_enabled is null then raise check_violation; end if;
  update public.profiles set notification_preset=preset,notify_maintenance=maintenance_enabled,
    notify_events=events_enabled,notify_blockers=blockers_enabled,notify_work=work_enabled where id=(select auth.uid());
  return public.get_notification_preferences();
end;
$$;
create function public.get_notification_context()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare zone text; today date; morning timestamptz;
begin
  if (select auth.uid()) is null then raise insufficient_privilege; end if;
  today := private.event_today();
  select time_zone into zone from public.profiles where id=(select auth.uid());
  morning := (today+time '09:00') at time zone zone;
  if morning<=now() then morning:=((today+1)+time '09:00') at time zone zone; end if;
  return jsonb_build_object('now',now(),'nextMorningAt',morning,
    'vehicleIds',coalesce((select jsonb_agg(v.id) from public.vehicles v join public.garages g on g.id=v.garage_id
      where g.owner_id=(select auth.uid()) and v.archived_at is null),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,
      'weekAt',((e.event_on-7)+time '09:00') at time zone zone,
      'beforeAt',((e.event_on-1)+time '09:00') at time zone zone,
      'dayAt',(e.event_on+time '09:00') at time zone zone,
      'blockerCount',(select count(*) from public.event_checklist_items c join public.tasks t on t.id=c.source_entity_id
        where c.event_id=e.id and c.source='task' and c.is_blocker and t.vehicle_id=e.vehicle_id and t.status<>'completed')) order by e.event_on,e.id)
      from public.events e join public.vehicles v on v.id=e.vehicle_id join public.garages g on g.id=v.garage_id
      where g.owner_id=(select auth.uid()) and v.archived_at is null and e.status='planned' and e.event_on between today and today+30),'[]'::jsonb),
    'workPlans',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'dayAt',(p.planned_date+time '09:00') at time zone zone) order by p.planned_date,p.id)
      from public.work_plans p join public.vehicles v on v.id=p.vehicle_id join public.garages g on g.id=v.garage_id
      where g.owner_id=(select auth.uid()) and v.archived_at is null and p.status<>'completed' and p.planned_date between today and today+30),'[]'::jsonb));
end;
$$;
revoke all on function public.get_notification_preferences(), public.save_notification_preferences(text,boolean,boolean,boolean,boolean), public.get_notification_context() from public,anon,authenticated;
grant execute on function public.get_notification_preferences(), public.save_notification_preferences(text,boolean,boolean,boolean,boolean), public.get_notification_context() to authenticated;
