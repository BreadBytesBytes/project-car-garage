alter table public.notes add column transcript_revision integer not null default 0 check(transcript_revision>=0),
 add column transcription_request_id uuid, add column transcription_model text,
 add column transcript_edited_at timestamptz;
create index notes_audio_transcript_idx on public.notes(audio_attachment_id,created_at,id) where audio_attachment_id is not null;

create table private.ai_operation_policy (
 operation text primary key check(operation in ('transcription','source_summary','knowledge_draft','related_reasoning')),
 enabled boolean not null default false, model text check(length(trim(model)) between 1 and 100),
 input_usd_per_million numeric(12,6) check(input_usd_per_million>0),
 output_usd_per_million numeric(12,6) check(output_usd_per_million>0),
 audio_usd_per_minute numeric(12,6) check(audio_usd_per_minute>0),
 max_output_tokens integer not null default 800 check(max_output_tokens between 32 and 1200)
);
insert into private.ai_operation_policy(operation) values('transcription'),('source_summary'),('knowledge_draft'),('related_reasoning');
revoke all on private.ai_operation_policy from public,anon,authenticated;
alter table public.ai_usage drop constraint ai_usage_operation_check;
alter table public.ai_usage add constraint ai_usage_operation_check check(operation in ('inbox_classification','transcription','source_summary','knowledge_draft','related_reasoning'));
alter table public.ai_usage drop constraint ai_usage_input_bytes_check;
alter table public.ai_usage add constraint ai_usage_input_bytes_check check(input_bytes between 1 and 20971520);
alter table public.ai_usage add column audio_seconds numeric, add column audio_rate numeric,
 add column target_id uuid, add column target_revision integer,add column provider_audio_seconds numeric;

create function public.get_ai_operation_policy(requested_owner_id uuid,requested_operation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p private.ai_operation_policy; project_enabled boolean;
begin
 select * into p from private.ai_operation_policy where operation=requested_operation;
 if p.operation is null then raise check_violation; end if;
 select a.enabled into project_enabled from private.ai_policy a where singleton;
 return jsonb_build_object('mode',(select ai_mode from public.profiles where id=requested_owner_id),
 'enabled',project_enabled and p.enabled,'model',p.model,'maxOutputTokens',p.max_output_tokens);
end;
$$;
create function public.reserve_ai_operation(request_id uuid,requested_owner_id uuid,requested_operation text,
 requested_cache_key text,requested_input_bytes integer,requested_audio_seconds numeric default null,requested_target_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare global_policy private.ai_policy; p private.ai_operation_policy; spent numeric; cost numeric; cached jsonb; previous public.ai_usage;
begin
 select * into strict global_policy from private.ai_policy where singleton for update;
 select * into p from private.ai_operation_policy where operation=requested_operation;
 if p.operation is null or request_id is null or requested_owner_id is null or requested_cache_key is null
 or requested_cache_key !~ '^[a-f0-9]{64}$' or requested_input_bytes is null or requested_input_bytes<1 then raise check_violation; end if;
 if not exists(select 1 from public.profiles where id=requested_owner_id) then raise insufficient_privilege; end if;
 if (requested_operation='transcription' and (requested_input_bytes>20971520 or requested_audio_seconds is null or requested_audio_seconds not between 1 and 600 or requested_target_id is null))
 or (requested_operation<>'transcription' and requested_input_bytes>8000) then return jsonb_build_object('status','input_limit'); end if;
 cached:=public.get_ai_cached_result(requested_owner_id,requested_cache_key);
 if cached is not null then return jsonb_build_object('status','cached','output',cached); end if;
 if (select ai_mode from public.profiles where id=requested_owner_id)='off' then return jsonb_build_object('status','off'); end if;
 if not global_policy.enabled or not p.enabled or p.model is null or
 (requested_operation='transcription' and p.audio_usd_per_minute is null) or
 (requested_operation<>'transcription' and (p.input_usd_per_million is null or p.output_usd_per_million is null)) then return jsonb_build_object('status','unconfigured'); end if;
 select * into previous from public.ai_usage where id=request_id;
 if found then
  if previous.owner_id<>requested_owner_id then raise insufficient_privilege; end if;
  return jsonb_build_object('status',case when previous.status='reserved' then 'busy' else 'retry_required' end);
 end if;
 if exists(select 1 from public.ai_usage where owner_id=requested_owner_id and cache_key=requested_cache_key and status='reserved') then return jsonb_build_object('status','busy'); end if;
 cost:=case when requested_operation='transcription' then ceil(requested_audio_seconds*p.audio_usd_per_minute/60*1000000)/1000000
 else ceil((requested_input_bytes+4096)*p.input_usd_per_million+p.max_output_tokens*p.output_usd_per_million)/1000000 end;
 select coalesce(sum(case when status='completed' then estimated_usd else reserved_usd end),0) into spent from public.ai_usage
 where created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
 if spent+cost>global_policy.monthly_budget_usd then return jsonb_build_object('status','budget'); end if;
 insert into public.ai_usage(id,owner_id,operation,model,cache_key,input_bytes,reserved_input_tokens,max_output_tokens,input_rate,output_rate,reserved_usd,audio_seconds,audio_rate,target_id)
 values(request_id,requested_owner_id,requested_operation,p.model,requested_cache_key,requested_input_bytes,
 case when requested_operation='transcription' then 0 else requested_input_bytes+4096 end,
 case when requested_operation='transcription' then 0 else p.max_output_tokens end,coalesce(p.input_usd_per_million,0),coalesce(p.output_usd_per_million,0),cost,requested_audio_seconds,p.audio_usd_per_minute,requested_target_id);
 return jsonb_build_object('status','reserved','model',p.model,'maxOutputTokens',p.max_output_tokens,'maxInputTokens',requested_input_bytes+4096);
end;
$$;

create function private.audio_note(requested_owner_id uuid,requested_attachment_id uuid)
returns public.notes language plpgsql security definer set search_path='' as $$
declare a public.attachments; n public.notes;
begin
 select * into a from public.attachments where id=requested_attachment_id and owner_id=requested_owner_id and attachment_type='audio' for update;
 if a.id is null then raise no_data_found; end if;
 select * into n from public.notes where owner_id=requested_owner_id and audio_attachment_id=a.id
 order by case when transcription_model is not null or transcript is not null or transcript_revision>0 then 0 else 1 end,created_at,id limit 1 for update;
 if n.id is null then
  insert into public.notes(owner_id,vehicle_id,entity_type,entity_id,audio_attachment_id) values(requested_owner_id,a.vehicle_id,a.entity_type,a.entity_id,a.id) returning * into n;
 end if;
 return n;
end;
$$;
revoke all on function private.audio_note(uuid,uuid) from public,anon,authenticated;

create function public.get_audio_transcript(requested_attachment_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.notes;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if not exists(select 1 from public.attachments where id=requested_attachment_id and owner_id=(select auth.uid()) and attachment_type='audio') then raise no_data_found; end if;
 select * into n from public.notes where owner_id=(select auth.uid()) and audio_attachment_id=requested_attachment_id
 order by case when transcription_model is not null or transcript is not null or transcript_revision>0 then 0 else 1 end,created_at,id limit 1;
 return jsonb_build_object('transcript',n.transcript,'status',coalesce(n.transcription_status,'not_requested'),
 'revision',coalesce(n.transcript_revision,0),'editedAt',n.transcript_edited_at,'model',n.transcription_model);
end;
$$;
create function public.save_audio_transcript(requested_attachment_id uuid,expected_revision integer,transcript_text text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.notes;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if transcript_text is null or length(trim(transcript_text)) not between 1 and 50000 or expected_revision is null then raise check_violation; end if;
 n:=private.audio_note((select auth.uid()),requested_attachment_id);
 if n.transcript=trim(transcript_text) then return public.get_audio_transcript(requested_attachment_id); end if;
 if n.transcript_revision<>expected_revision then raise serialization_failure using message='Transcript changed; reload before saving.'; end if;
 update public.notes set transcript=trim(transcript_text),transcription_status='completed',transcript_revision=transcript_revision+1,
 transcription_request_id=null,transcript_edited_at=now() where id=n.id;
 return public.get_audio_transcript(requested_attachment_id);
end;
$$;
create function public.get_voice_notes(before_at timestamptz default null,before_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; more boolean;
begin
 if (select auth.uid()) is null then raise insufficient_privilege; end if;
 if (before_at is null)<>(before_id is null) then raise check_violation; end if;
 with page as (select * from public.attachments where owner_id=(select auth.uid()) and attachment_type='audio'
 and (before_at is null or (created_at,id)<(before_at,before_id)) order by created_at desc,id desc limit 21)
 select (select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc,s.id desc),'[]'::jsonb) from (select * from page order by created_at desc,id desc limit 20) s),
 (select count(*)>20 from page) into result,more;
 return jsonb_build_object('items',result,'hasMore',more);
end;
$$;
create function public.get_ai_audio_context(requested_owner_id uuid,requested_attachment_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.attachments; n public.notes;
begin
 select * into a from public.attachments where id=requested_attachment_id and owner_id=requested_owner_id and attachment_type='audio';
 if a.id is null then raise no_data_found; end if;
 select * into n from public.notes where owner_id=requested_owner_id and audio_attachment_id=a.id
 order by case when transcription_model is not null or transcript is not null or transcript_revision>0 then 0 else 1 end,created_at,id limit 1;
 return jsonb_build_object('attachment',to_jsonb(a),'transcript',n.transcript,'revision',coalesce(n.transcript_revision,0));
end;
$$;
create function public.begin_audio_transcription(request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.ai_usage; n public.notes;
begin
 perform 1 from private.ai_policy where singleton for update;
 select * into strict r from public.ai_usage where id=request_id and operation='transcription' and status='reserved' for update;
 n:=private.audio_note(r.owner_id,r.target_id);
 if n.transcript is not null then
  update public.ai_usage set status='completed',estimated_usd=0,finished_at=now() where id=request_id;
  return jsonb_build_object('status','existing');
 end if;
 update public.notes set transcription_status='pending',transcription_request_id=request_id,transcription_model=r.model where id=n.id;
 update public.ai_usage set target_revision=n.transcript_revision where id=request_id;
 return jsonb_build_object('status','ready');
end;
$$;
create function public.finish_audio_transcription(request_id uuid,transcript_text text,measured_input_tokens integer default null,measured_output_tokens integer default null,measured_audio_seconds numeric default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.ai_usage; n public.notes;
begin
 perform 1 from private.ai_policy where singleton for update;
 select * into strict r from public.ai_usage where id=request_id and operation='transcription' for update;
 if r.status<>'reserved' then return jsonb_build_object('status','already_finished'); end if;
 -- Completion must never recreate a note removed by a controlled lifecycle action while the provider was running.
 select * into n from public.notes where owner_id=r.owner_id and audio_attachment_id=r.target_id
 and transcription_request_id=request_id order by created_at,id limit 1 for update;
 if transcript_text is null or length(trim(transcript_text)) not between 1 and 16000 or (measured_audio_seconds is not null and measured_audio_seconds not between 0 and r.audio_seconds) then
  update public.ai_usage set status='failed',finished_at=now() where id=request_id;
  update public.notes set transcription_status='failed',transcription_request_id=null where id=n.id and transcription_request_id=request_id and transcript is null;
  return jsonb_build_object('status','unavailable');
 end if;
 -- Duration is conservatively bounded from the fetched media; success keeps that estimate, not a guessed token conversion.
 update public.ai_usage set status='completed',estimated_usd=reserved_usd,finished_at=now(),
 provider_audio_seconds=measured_audio_seconds,
 input_tokens=case when measured_input_tokens>=0 then measured_input_tokens end,
 output_tokens=case when measured_output_tokens>=0 then measured_output_tokens end where id=request_id;
 if n.id is null then return jsonb_build_object('status',case when exists(select 1 from public.notes where owner_id=r.owner_id and audio_attachment_id=r.target_id) then 'conflict' else 'target_removed' end); end if;
 if n.transcription_request_id is distinct from request_id or n.transcript_revision is distinct from r.target_revision or n.transcript is not null then
  return jsonb_build_object('status','conflict');
 end if;
 update public.notes set transcript=trim(transcript_text),transcription_status='completed',transcription_request_id=null,
 transcript_revision=transcript_revision+1,transcription_model=r.model where id=n.id;
 -- The note is the canonical cache: edits must never be replaced by an old provider result.
 return jsonb_build_object('status','completed');
end;
$$;
revoke all on function public.get_ai_operation_policy(uuid,text),public.reserve_ai_operation(uuid,uuid,text,text,integer,numeric,uuid),
 public.get_ai_audio_context(uuid,uuid),public.begin_audio_transcription(uuid),public.finish_audio_transcription(uuid,text,integer,integer,numeric),
 public.get_audio_transcript(uuid),public.save_audio_transcript(uuid,integer,text),public.get_voice_notes(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.get_audio_transcript(uuid),public.save_audio_transcript(uuid,integer,text),public.get_voice_notes(timestamptz,uuid) to authenticated;
grant execute on function public.get_ai_operation_policy(uuid,text),public.reserve_ai_operation(uuid,uuid,text,text,integer,numeric,uuid),
 public.get_ai_audio_context(uuid,uuid),public.begin_audio_transcription(uuid),public.finish_audio_transcription(uuid,text,integer,integer,numeric) to service_role;
