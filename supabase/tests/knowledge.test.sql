begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
grant usage on schema extensions to postgres,anon,authenticated;
set local search_path=public,extensions,pg_catalog;
select no_plan();
insert into auth.users(id,email) values('a5111111-1111-4111-8111-111111111111','knowledge-a@example.test');
insert into public.knowledge_sources(id,title,url,source_type,publisher,source_version) values
 ('a5222222-2222-4222-8222-222222222222','Fictional authoritative fixture','https://example.test/fixture','oem','Fixture publisher','test-only'),
 ('a5222222-2222-4222-8222-222222222223','Fictional community fixture','https://example.test/community','community','Fixture community','test-only');
select throws_ok($$insert into public.knowledge_sources(title,url,source_type,publisher,source_version) values('AI output','https://example.test/ai','ai','AI','1')$$,'23514',null,'AI cannot be a source authority type');
insert into public.knowledge_claims(id,title,body,kind) values
 ('a5333333-3333-4333-8333-333333333333','Fictional M50 claim','Test-only applicability content; no repair instructions.','known_issue'),
 ('a5333333-3333-4333-8333-333333333334','Incomplete draft','Fictional draft','reference');
select throws_ok($$select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333333')$$,'23514',null,'draft cannot skip review');
insert into public.knowledge_claim_sources values
 ('a5333333-3333-4333-8333-333333333333','a5222222-2222-4222-8222-222222222222','supports','Fictional supporting citation'),
 ('a5333333-3333-4333-8333-333333333333','a5222222-2222-4222-8222-222222222223','contradicts','Fictional conflicting citation retained for review');
insert into public.knowledge_applicability(claim_id,dimension,value,manufacturer) values('a5333333-3333-4333-8333-333333333333','engine','M50','BMW');
select lives_ok($$select public.review_knowledge_claim('a5333333-3333-4333-8333-333333333333','limited','Test curation: conflict remains unresolved. No automotive claim is seeded.')$$,'curator records human review and evidence separately');
select throws_ok($$update public.knowledge_claims set body='Changed after review' where id='a5333333-3333-4333-8333-333333333333'$$,'23514',null,'changed content cannot reuse stale review');
select throws_ok($$update public.knowledge_applicability set value='FA20' where claim_id='a5333333-3333-4333-8333-333333333333'$$,'23514',null,'changed applicability requires a fresh review');
select lives_ok($$select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333333')$$,'reviewed source-backed claim publishes');
select lives_ok($$select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333333')$$,'unchanged publication retry is safe');
select throws_ok($$update public.knowledge_claims set body='Rewrite published content' where id='a5333333-3333-4333-8333-333333333333'$$,'23514',null,'published content is immutable');
select throws_ok($$delete from public.knowledge_claim_sources where stance='contradicts'$$,'23514',null,'conflicting citations cannot silently disappear');
select throws_ok($$update public.knowledge_sources set source_type='individual' where id='a5222222-2222-4222-8222-222222222222'$$,'23514',null,'published source authority cannot be rewritten');
select throws_ok($$delete from public.knowledge_claims where id='a5333333-3333-4333-8333-333333333333'$$,'23514',null,'published history cannot be deleted');
select public.review_knowledge_claim('a5333333-3333-4333-8333-333333333334','limited','Incomplete fixture review');
select throws_ok($$select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333334')$$,'23514',null,'review alone cannot replace sources/applicability');
set local role authenticated;
set local request.jwt.claim.sub='a5111111-1111-4111-8111-111111111111';
select is((select count(*) from public.knowledge_claims where id::text like 'a5333333-%'),1::bigint,'draft/review claims are hidden from normal users');
select is(jsonb_array_length(public.get_knowledge_claims('Fictional M50')),1,'published catalogue is readable');
select is(jsonb_array_length(public.get_knowledge_claims('Fictional M50')),1,'published Knowledge supports search');
select is(jsonb_array_length(public.get_knowledge_claim('a5333333-3333-4333-8333-333333333333')->'sources'),2,'supporting and contradictory sources both reach the client');
select is((select count(*) from public.knowledge_sources where id::text like 'a5222222-%'),2::bigint,'published source provenance is readable through RLS');
select throws_ok($$select public.get_knowledge_claim('a5333333-3333-4333-8333-333333333334')$$,'P0002',null,'draft detail cannot be fetched by ID');
select throws_ok($$select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333334')$$,'42501',null,'normal clients cannot publish');
select throws_ok($$select public.review_knowledge_claim('a5333333-3333-4333-8333-333333333334','high','Pretend review')$$,'42501',null,'normal clients cannot strengthen evidence');
select throws_ok($$insert into public.knowledge_claims(title,body,kind) values('Private promotion','User note','reference')$$,'42501',null,'private content cannot be promoted through raw inserts');
set local role postgres;
select lives_ok($$select public.version_knowledge_claim('a5333333-3333-4333-8333-333333333333','a5333333-3333-4333-8333-333333333335')$$,'curator creates a new draft version with provenance');
select is((select evidence from public.knowledge_claims where id='a5333333-3333-4333-8333-333333333335'),'unverified','new version does not inherit evidence approval');
select is((select count(*) from public.knowledge_claim_sources where claim_id='a5333333-3333-4333-8333-333333333335'),2::bigint,'new version retains conflicting sources');
select public.review_knowledge_claim('a5333333-3333-4333-8333-333333333335','high','Fictional test-only authoritative review');
select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333335');
select is((select status from public.knowledge_claims where id='a5333333-3333-4333-8333-333333333333'),'retired','publishing a new version retires the previous version atomically');
select is((select count(*) from public.knowledge_claims where status='published' and id::text like 'a5333333-%'),1::bigint,'only one published version remains');
insert into public.knowledge_claims(id,title,body,kind,safety_critical) values('a5333333-3333-4333-8333-333333333336','Fictional safety fixture','Use authoritative instructions; no invented values.','reference',true);
insert into public.knowledge_claim_sources values('a5333333-3333-4333-8333-333333333336','a5222222-2222-4222-8222-222222222223','supports','Community fixture only');
insert into public.knowledge_applicability(claim_id,dimension,value) values('a5333333-3333-4333-8333-333333333336','chassis','S13');
select public.review_knowledge_claim('a5333333-3333-4333-8333-333333333336','high','Fictional review');
select throws_ok($$select public.publish_reviewed_claim('a5333333-3333-4333-8333-333333333336')$$,'23514',null,'safety-critical publication rejects community-only support');
set local role authenticated;
select is(public.get_knowledge_claim('a5333333-3333-4333-8333-333333333333')->'claim'->>'status','retired','retired historical detail remains labeled and accessible');
set local role anon;
select throws_ok($$select public.get_knowledge_claims()$$,'42501',null,'anonymous catalogue access denied');
select * from finish(true);
rollback;
