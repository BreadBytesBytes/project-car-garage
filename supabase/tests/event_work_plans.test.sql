begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres, anon, authenticated;
set local search_path = public, extensions, pg_catalog;
select plan(34);
insert into auth.users(id,email) values
 ('c1111111-1111-4111-8111-111111111111','prep-a@example.test'),
 ('d1111111-1111-4111-8111-111111111111','prep-b@example.test');
insert into public.vehicles(id,garage_id,year,make,model,configuration_state,current_mileage,mileage_unit)
select 'c2222222-2222-4222-8222-222222222222',id,1992,'Nissan','240SX','stock',1100,'mi' from public.garages where owner_id='c1111111-1111-4111-8111-111111111111';
insert into public.vehicles(id,garage_id,year,make,model,configuration_state,current_mileage,mileage_unit)
select 'c2222222-2222-4222-8222-222222222223',id,2013,'Scion','FR-S','stock',500,'mi' from public.garages where owner_id='c1111111-1111-4111-8111-111111111111';
insert into public.vehicles(id,garage_id,year,make,model,configuration_state,current_mileage,mileage_unit)
select 'd2222222-2222-4222-8222-222222222222',id,2013,'Scion','FR-S','stock',500,'mi' from public.garages where owner_id='d1111111-1111-4111-8111-111111111111';
insert into public.tasks(id,vehicle_id,title,status) values
 ('c3333333-3333-4333-8333-333333333333','c2222222-2222-4222-8222-222222222222','Selected preparation work','ready'),
 ('c3333333-3333-4333-8333-333333333334','c2222222-2222-4222-8222-222222222222','Confirmed Event blocker','ready'),
 ('c3333333-3333-4333-8333-333333333335','c2222222-2222-4222-8222-222222222222','Other open work','ready'),
 ('c3333333-3333-4333-8333-333333333336','c2222222-2222-4222-8222-222222222223','Other Vehicle work','ready');
set local role authenticated;
set local request.jwt.claim.sub='c1111111-1111-4111-8111-111111111111';
select public.create_event('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222222','Preparation Event','track_day',current_date+20);
set local request.jwt.claim.sub='d1111111-1111-4111-8111-111111111111';
select public.create_event('d4444444-4444-4444-8444-444444444444','d2222222-2222-4222-8222-222222222222','Foreign Event','track_day',current_date+20);
set local request.jwt.claim.sub='c1111111-1111-4111-8111-111111111111';
select has_column('public','work_plans','event_id','Work Plans retain Event context');
select lives_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222222','Event prep plan',array['c3333333-3333-4333-8333-333333333333'::uuid])$$,'owner creates a plan from a planned same-Vehicle Event');
select is((select event_id from public.work_plans where title='Event prep plan'),'c4444444-4444-4444-8444-444444444444'::uuid,'Event context is persisted');
select is((select event_id from public.tasks where title='Selected preparation work'),null::uuid,'planning does not relink the original Task');
select is((select count(*) from public.event_checklist_items),0::bigint,'planning does not create checklist items or blockers');
select is((select event_blocker_confirmed from public.tasks where title='Selected preparation work'),false,'Task selection is not blocker confirmation');
select lives_ok($$select public.create_work_plan('c2222222-2222-4222-8222-222222222222','Ordinary plan',array['c3333333-3333-4333-8333-333333333333'::uuid])$$,'ordinary Work Plan creation stays compatible');
select is((select event_id from public.work_plans where title='Ordinary plan'),null::uuid,'ordinary plans have no invented Event context');
select throws_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222223','Wrong Vehicle',array['c3333333-3333-4333-8333-333333333336'::uuid])$$,'23514',null,'Event and Vehicle must match');
select is((select count(*) from public.work_plans),2::bigint,'failed Event validation creates no partial plan');
select throws_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222222','Wrong Task',array['c3333333-3333-4333-8333-333333333336'::uuid])$$,'23514',null,'existing same-Vehicle Task validation is retained');
select lives_ok($$select public.set_event_task_blocker('c4444444-4444-4444-8444-444444444444','c3333333-3333-4333-8333-333333333334',true)$$,'owner explicitly confirms an Event-specific blocker');
select ok((select upcoming_event from public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Event prep plan')) where candidate_task->>'id'='c3333333-3333-4333-8333-333333333334'),'canonical blocker adds Event relevance even without a primary Task Event ID');
select ok(not (select upcoming_event from public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Event prep plan')) where candidate_task->>'id'='c3333333-3333-4333-8333-333333333335'),'unconfirmed unrelated work has no invented Event relevance');
select lives_ok($$select public.record_recommendation_feedback((select id from public.recommendations where candidate_task_id='c3333333-3333-4333-8333-333333333334'),'rejected')$$,'Event-context recommendations preserve explicit feedback');
select is((select feedback_action from public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Event prep plan')) where candidate_task->>'id'='c3333333-3333-4333-8333-333333333334'),'rejected','rejected feedback is retained for deterministic suppression');
set local role postgres;
-- Simulate a retained Event UUID placeholder from before Event ownership validation existed.
alter table public.tasks disable trigger tasks_validate_event_context;
update public.tasks set event_id='d4444444-4444-4444-8444-444444444444',event_blocker_confirmed=true where id='c3333333-3333-4333-8333-333333333335';
alter table public.tasks enable trigger tasks_validate_event_context;
set local role authenticated;
select ok(not (select upcoming_event from public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Ordinary plan')) where candidate_task->>'id'='c3333333-3333-4333-8333-333333333335'),'historical context cannot expose another Vehicle or owner Event relevance');
set local request.jwt.claim.sub='d1111111-1111-4111-8111-111111111111';
select is((select count(*) from public.work_plans),0::bigint,'cross-user RLS hides Event-linked Work Plans');
select throws_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','d2222222-2222-4222-8222-222222222222','Foreign Event plan',array['c3333333-3333-4333-8333-333333333333'::uuid])$$,'P0002',null,'own Vehicle cannot smuggle a foreign Event into a plan');
select throws_ok($$select public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Event prep plan'))$$,'P0002',null,'cross-user recommendation context is denied');
set local role anon;
select throws_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222222','Anonymous plan',array['c3333333-3333-4333-8333-333333333333'::uuid])$$,'42501',null,'anonymous Event plan creation is denied');
set local role authenticated;
set local request.jwt.claim.sub='c1111111-1111-4111-8111-111111111111';
select public.set_event_canceled('c4444444-4444-4444-8444-444444444444',true);
select throws_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222222','Canceled prep',array['c3333333-3333-4333-8333-333333333333'::uuid])$$,'23514',null,'cancellation between planner load and save is rejected');
select ok(not (select upcoming_event from public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Event prep plan')) where candidate_task->>'id'='c3333333-3333-4333-8333-333333333334'),'canceled Event stops contributing upcoming relevance');
select is((select count(*) from public.work_plans),2::bigint,'cancellation preserves existing Work Plans');
select public.set_event_canceled('c4444444-4444-4444-8444-444444444444',false);
select public.set_task_status('c3333333-3333-4333-8333-333333333334','completed');
select is(jsonb_array_length(public.get_event_detail('c4444444-4444-4444-8444-444444444444')->'tasks'),3,'preparation retains completed confirmed Task state for recalculation');
select ok(not exists(select 1 from public.get_work_plan_recommendation_candidates((select id from public.work_plans where title='Event prep plan')) where candidate_task->>'id'='c3333333-3333-4333-8333-333333333334'),'completed blocker is not recommended again');
select throws_ok($$update public.work_plans set event_id='d4444444-4444-4444-8444-444444444444'$$,'42501',null,'raw Event context changes are denied');
set local role postgres;
update public.events set status='completed',completed_at=clock_timestamp() where id='c4444444-4444-4444-8444-444444444444';
set local role authenticated;
select throws_ok($$select public.create_event_work_plan('c4444444-4444-4444-8444-444444444444','c2222222-2222-4222-8222-222222222222','Completed prep',array['c3333333-3333-4333-8333-333333333333'::uuid])$$,'23514',null,'completed Events cannot create new preparation plans');
select lives_ok($$select public.delete_vehicle('c2222222-2222-4222-8222-222222222222','DELETE')$$,'controlled Vehicle deletion includes Event-linked plans');
select is((select count(*) from public.work_plans),0::bigint,'controlled deletion leaves no orphan Work Plans');
set local role postgres;
set local request.jwt.claim.sub='';
select is(private.event_today(),null::date,'unauthenticated query planning has no invented Event day');
set local request.jwt.claim.sub='c1111111-1111-4111-8111-111111111111';
update public.profiles set time_zone='America/La_Paz' where id='c1111111-1111-4111-8111-111111111111';
select is(private.event_today(),(now() at time zone 'America/La_Paz')::date,'authenticated Event clock still uses the account timezone');
update public.profiles set time_zone='Invalid/Timezone' where id='c1111111-1111-4111-8111-111111111111';
select throws_ok($$select private.event_today()$$,'23514',null,'invalid signed-in timezone remains a validation error');
set local role authenticated;
select throws_ok($$select private.event_today()$$,'42501',null,'private Event clock execution remains denied to clients');
select * from finish(true);
rollback;
