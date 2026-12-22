begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres,anon,authenticated;
set local search_path=public,extensions,pg_catalog;
select no_plan();

select is((select count(*) from public.knowledge_claims where id::text like 'b5100000-%'),7::bigint,'seven traceable seed claims exist independently of later human publication');
select ok(not exists(select 1 from public.knowledge_claims where id::text like 'b5100000-%' and status='draft' and (evidence<>'unverified' or reviewed_at is not null)),'draft seed rows never contain a fabricated human review');
create temporary table expected_seed_relationships as select count(*) as amount from public.knowledge_work_relationships k join public.knowledge_claims c on c.id=k.claim_id where c.id::text like 'b5100000-%' and c.status in ('published','retired');
grant select on expected_seed_relationships to authenticated;
insert into auth.users(id,email) values
('c5100000-0000-4000-8000-000000000001','knowledge-work-a@example.invalid'),
('c5100000-0000-4000-8000-000000000002','knowledge-work-b@example.invalid');
insert into public.vehicles(id,garage_id,year,make,model,configuration_state,current_mileage,mileage_unit)
select 'c5200000-0000-4000-8000-000000000001',id,1992,'Nissan','240SX','swapped',1000,'mi'
from public.garages where owner_id='c5100000-0000-4000-8000-000000000001';
insert into public.tasks(id,vehicle_id,title,component_area) values
('c5400000-0000-4000-8000-000000000001','c5200000-0000-4000-8000-000000000001','Fictional wheel work','front wheel'),
('c5400000-0000-4000-8000-000000000002','c5200000-0000-4000-8000-000000000001','Fictional brake research','brakes');
insert into public.work_plans(id,vehicle_id,title) values('c5500000-0000-4000-8000-000000000001','c5200000-0000-4000-8000-000000000001','Fictional source plan');
insert into public.work_plan_tasks(work_plan_id,task_id,sequence) values('c5500000-0000-4000-8000-000000000001','c5400000-0000-4000-8000-000000000001',1);
insert into public.knowledge_sources(id,title,url,source_type,publisher,source_version) values('c5600000-0000-4000-8000-000000000001','Fictional community source','https://example.invalid/retained-source','community','Fictional publisher','test-1');
insert into public.knowledge_claims(id,title,body,kind) values('c5700000-0000-4000-8000-000000000001','Fictional reviewed relationship','Synthetic integration fixture only, not technical advice.','reference');
insert into public.knowledge_claim_sources values('c5700000-0000-4000-8000-000000000001','c5600000-0000-4000-8000-000000000001','supports','Fictional support');
insert into public.knowledge_applicability(claim_id,dimension,value) values('c5700000-0000-4000-8000-000000000001','engine','M50');
insert into public.knowledge_work_relationships(claim_id,planned_area,related_area,reason) values('c5700000-0000-4000-8000-000000000001','front wheel','brakes','Fictional relationship for deterministic planning tests.');
select public.review_knowledge_claim('c5700000-0000-4000-8000-000000000001','limited','Fictional test review, not a review of automotive content.');
select throws_ok($$update public.knowledge_work_relationships set reason='Changed after review' where claim_id='c5700000-0000-4000-8000-000000000001'$$,'23514',null,'reviewed relationship metadata is immutable');
select public.publish_reviewed_claim('c5700000-0000-4000-8000-000000000001');

set local role anon;
select throws_ok($$select public.get_work_plan_knowledge_candidates('c5500000-0000-4000-8000-000000000001')$$,'42501',null,'anonymous candidate access denied');
set local role authenticated;
set local request.jwt.claim.sub='c5100000-0000-4000-8000-000000000001';
select is((select count(*) from public.knowledge_work_relationships where claim_id::text like 'b5100000-%'),(select amount from expected_seed_relationships),'draft seed relationships are hidden from clients');
select throws_ok($$insert into public.knowledge_work_relationships(claim_id,planned_area,related_area,reason) values('c5700000-0000-4000-8000-000000000001','x','y','No client curation')$$,'42501',null,'clients cannot curate planning relationships');
select ok(exists(select 1 from jsonb_array_elements(public.get_work_plan_knowledge_candidates('c5500000-0000-4000-8000-000000000001')->'candidates') r cross join jsonb_array_elements(r->'knowledge') k where k->'claim'->'claim'->>'id'='c5700000-0000-4000-8000-000000000001'),'candidate retains the reviewed claim and source payload');
select is((select count(*) from public.tasks where vehicle_id='c5200000-0000-4000-8000-000000000001'),2::bigint,'reading recommendations creates no Tasks');
select is((select count(*) from public.work_plan_tasks where work_plan_id='c5500000-0000-4000-8000-000000000001'),1::bigint,'reading recommendations adds no work');
select is((select count(*) from public.maintenance_rules where vehicle_id='c5200000-0000-4000-8000-000000000001'),0::bigint,'Knowledge creates no maintenance routines or schedules');
select public.record_recommendation_feedback((select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002'),'deferred');
select is((select action from public.recommendation_feedback where recommendation_id=(select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002')),'deferred','Later feedback is stored for this context');
select throws_ok($$select public.accept_sourced_work_plan_recommendation((select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002'),array['c5700000-0000-4000-8000-000000000099'::uuid])$$,'23514',null,'invalid or stale source rejects the entire addition');
select is((select count(*) from public.recommendation_knowledge_sources),0::bigint,'failed acceptance leaves no provenance rows');
select is((select count(*) from public.work_plan_tasks where work_plan_id='c5500000-0000-4000-8000-000000000001'),1::bigint,'failed acceptance leaves the plan unchanged');
select lives_ok($$select public.accept_sourced_work_plan_recommendation((select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002'),array['c5700000-0000-4000-8000-000000000001'::uuid])$$,'explicit acceptance atomically adds existing work and source snapshots');
select is((select count(*) from public.recommendation_knowledge_sources),1::bigint,'one immutable source snapshot is retained');
select throws_ok($$select public.accept_sourced_work_plan_recommendation((select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002'),array['c5700000-0000-4000-8000-000000000001'::uuid,'c5700000-0000-4000-8000-000000000099'::uuid])$$,'23514',null,'a later retry cannot add new sources to an accepted operation');
select is((select count(*) from public.work_plan_tasks where work_plan_id='c5500000-0000-4000-8000-000000000001'),2::bigint,'only the explicitly selected Task was added');
select is(public.get_task_detail('c5400000-0000-4000-8000-000000000002')#>>'{knowledge_sources,0,urls,0}','https://example.invalid/retained-source','Task detail exposes the saved original source URL');
select throws_ok($$insert into public.recommendation_knowledge_sources(recommendation_id,claim_id,snapshot) values(gen_random_uuid(),'c5700000-0000-4000-8000-000000000001','{}')$$,'42501',null,'raw provenance writes denied');

set local request.jwt.claim.sub='c5100000-0000-4000-8000-000000000002';
select is((select count(*) from public.recommendation_knowledge_sources),0::bigint,'cross-owner provenance rows hidden by RLS');
select throws_ok($$select public.get_work_plan_knowledge_candidates('c5500000-0000-4000-8000-000000000001')$$,'P0002',null,'cross-owner planning access denied');
select throws_ok($$select public.get_task_detail('c5400000-0000-4000-8000-000000000002')$$,'P0002',null,'cross-owner Task source access denied');
set local role postgres;
select public.version_knowledge_claim('c5700000-0000-4000-8000-000000000001','c5700000-0000-4000-8000-000000000002');
select is((select count(*) from public.knowledge_work_relationships where claim_id='c5700000-0000-4000-8000-000000000002'),1::bigint,'new versions inherit relationship metadata as editable drafts');
select public.retire_knowledge_claim('c5700000-0000-4000-8000-000000000001');
set local role authenticated;
set local request.jwt.claim.sub='c5100000-0000-4000-8000-000000000001';
select lives_ok($$select public.accept_sourced_work_plan_recommendation((select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002'),array['c5700000-0000-4000-8000-000000000001'::uuid])$$,'an exact accepted retry retains its original source after retirement');
select is((select count(*) from public.recommendation_knowledge_sources),1::bigint,'retry creates neither duplicate sources nor duplicate work');
select is(public.get_task_detail('c5400000-0000-4000-8000-000000000002')#>>'{knowledge_sources,0,snapshot,claim,version}','1','old source version remains inspectable');
select public.start_work_plan_session('c5500000-0000-4000-8000-000000000001');
select lives_ok($$select public.complete_work_plan('c5500000-0000-4000-8000-000000000001','c5800000-0000-4000-8000-000000000001',array['c5400000-0000-4000-8000-000000000002'::uuid])$$,'completion snapshots cited Knowledge with the selected work');
select is((select knowledge_sources#>>'{0,urls,0}' from public.work_record_tasks where task_id='c5400000-0000-4000-8000-000000000002'),'https://example.invalid/retained-source','completed work retains original URLs independently of recommendation refresh');
select is((select knowledge_sources#>>'{0,version}' from public.work_record_tasks where task_id='c5400000-0000-4000-8000-000000000002'),'1','completed work retains the cited claim version');
select is(jsonb_array_length(public.get_work_plan_knowledge_candidates('c5500000-0000-4000-8000-000000000001')->'candidates'),0,'completed plans expose no new work suggestions');
select lives_ok($$select public.accept_work_plan_recommendation((select id from public.recommendations where context_id='c5500000-0000-4000-8000-000000000001' and candidate_task_id='c5400000-0000-4000-8000-000000000002'))$$,'an already accepted retry after completion changes no historical work');
select public.create_task('c5200000-0000-4000-8000-000000000001','Fictional later work');
select public.get_work_plan_recommendation_candidates('c5500000-0000-4000-8000-000000000001');
select throws_ok($$select public.accept_work_plan_recommendation((select r.id from public.recommendations r join public.tasks t on t.id=r.candidate_task_id where r.context_id='c5500000-0000-4000-8000-000000000001' and t.title='Fictional later work'))$$,'23514',null,'stale suggestions cannot add new work to a completed plan');
select * from finish(true);
rollback;
