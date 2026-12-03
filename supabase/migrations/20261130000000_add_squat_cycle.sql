-- 스쿼트(하체)를 새 흐름의 두 번째 운동으로 추가한다.
-- 정책 버전 cycle-2026-11-30.1. 의학적으로 검증된 처방이 아니며 팀 확인 전 초기값이다.
-- - 운동 계열(family)별로 직전 기록과 난이도 사다리를 따로 계산한다.
-- - 오늘 부위(focus)를 고르면 그 계열만, '추천대로'면 우선 부위에 다리가 있을 때만 상체·하체를 번갈아 고른다.
-- - 푸시업이 제한 조건으로 막히면 스쿼트로 대체한다. 둘 다 막히면 후보 없음.
-- - 스쿼트는 무릎 제한이 있으면 정도와 관계없이 제외한다(보수적 처리, 근거표 반영 전).

alter table private.cycle_catalog add column family text, add column body_part text, add column counter text;
update private.cycle_catalog set family='push_up', body_part='upper', counter='frontal-pushup' where id in ('push_up_knee','push_up_standard');
insert into private.cycle_catalog(id,name,variant,loaded_parts,instructions,family,body_part,counter) values
 ('squat_bodyweight','맨몸 스쿼트','squat',array['lower_back','hip','knee','ankle'],
 '{"start":"휴대폰을 세워 정면에 두고 머리부터 발끝까지 화면에 들어오게 선 다음, 발을 어깨너비로 벌리세요.","mistake":"무릎이 안쪽으로 모이거나 발뒤꿈치가 들리지 않도록 해 주세요.","stop":"무릎·허리 통증이나 어지러움이 생기면 즉시 멈추세요."}',
 'squat','legs','squat-knee-hip');
alter table private.cycle_catalog alter column family set not null, alter column body_part set not null, alter column counter set not null;

-- 한 운동 계열의 횟수·난이도를 정한다. previous/prior는 같은 계열의 직전 기록이어야 한다.
create function private.cycle_family_plan(fam text, a jsonb, previous private.cycle_sessions, prior private.cycle_requests, pre jsonb) returns jsonb
language plpgsql set search_path='' as $$
#variable_conflict use_variable
declare variant text; n integer; baseline integer; cap integer := 15; rest integer := 60; item jsonb;
 c private.cycle_catalog%rowtype; reason text; hit boolean; mild boolean := false; budget integer;
begin
 if fam='squat' then
   variant := 'squat';
   n := case a->>'experience' when 'beginner' then 5 when 'occasional' then 8 else 10 end;
 else
   variant := case when a->>'experience'='beginner' then 'knee' else 'standard' end;
   n := case a->>'experience' when 'beginner' then 3 when 'occasional' then 4 else 6 end;
 end if;
 reason := '저장된 운동 경험을 기준으로 시작해요.';
 if previous.id is not null and prior.snapshot->>'experience'=a->>'experience' then
   variant := prior.plan->>'variant'; n := (prior.plan->>'baseline_reps')::integer;
   hit := (select min(x) from unnest(previous.counts) x) >= (prior.plan->>'reps')::integer;
   if not previous.tracking_lost and coalesce(previous.stop_reason,'') <> 'pain' then
     if (previous.feedback->>'effort'='hard') or not hit then
       if variant='standard' and n<=2 then variant:='knee';n:=6;else n:=greatest(1,n-1);end if;
       reason := '지난 운동이 힘들었거나 목표에 못 미쳐 단계당 횟수를 줄였어요.';
     elsif previous.feedback->>'effort'='light' and hit then
       if variant='knee' and n>=6 then variant:='standard';n:=2;
         reason := '무릎 푸시업 목표를 달성하고 가볍다고 답해서 정자세 2회에 도전해요.';
       else n:=n+1;reason:='지난번에 가볍다고 답하고 목표를 달성해서 단계당 1회 늘렸어요.';end if;
     else reason := '지난 운동의 기준 횟수를 유지해요.';end if;
   else reason := '판정 누락이나 통증 중단이 있어 지난 기준을 유지해요.';end if;
 end if;
 select * into c from private.cycle_catalog where cycle_catalog.variant=variant;
 for item in select value from jsonb_array_elements(a->'limitations') loop
   if (item->>'part'='knee' and variant in ('knee','squat')) or (item->>'part'=any(c.loaded_parts) and item->>'severity' in ('moderate','severe')) then
     return jsonb_build_object('blocked',true,'family',fam,'reason',case when fam='squat' then '제한 조건에 맞는 스쿼트가 없어요.' else '제한 조건에 맞는 푸시업이 없어요.' end);
   end if;
   if item->>'part'=any(c.loaded_parts) then mild:=true;end if;
 end loop;
 n:=least(cap,greatest(1,n)); baseline:=n;
 -- 목표별 구성의 초기값. 난이도/다음 회차 기준값은 바꾸지 않는다.
 if a->>'goal' in ('strength','fitness') then n:=least(cap,n+1);end if;
 rest:=case a->>'goal' when 'strength' then 75 when 'fitness' then 45 when 'weight_management' then 45 else 60 end;
 if pre->>'condition'='light' then n:=greatest(1,round(n*0.8)::integer);
 elsif pre->>'condition'='hard' then n:=least(cap,round(n*1.2)::integer);end if;
 if mild then n:=greatest(1,floor(n*0.8)::integer); reason:=reason||' 불편한 부위가 있어 이번 횟수를 낮췄어요.';end if;
 -- 명시적 휴식 칩을 우선하고, 시간 만족도는 휴식만 보정한다. 강도 기준값은 유지한다.
 if previous.feedback->'keywords' ? 'more_rest' then rest:=75;
 elsif previous.feedback->'keywords' ? 'less_rest' then rest:=45;
 elsif previous.feedback->>'duration_feedback'='long' then rest:=greatest(15,rest-15);
 elsif previous.feedback->>'duration_feedback'='short' then rest:=rest+15;end if;
 budget:=(a->>'available_minutes')::integer*60;
 rest:=least(1800,rest,greatest(0,(budget-5*n*5)/4));
 return jsonb_build_object('policy_version','cycle-2026-11-30.1','exercise_id',c.id,'exercise_name',c.name,'variant',variant,
 'family',c.family,'body_part',c.body_part,'counter',c.counter,
 'baseline_reps',baseline,'reps',n,'stages',5,'cap',cap,'rest_seconds',rest,'max_rest_seconds',1800,
 'estimated_seconds',5*n*5+4*rest,'goal',a->>'goal','reason',reason,'instructions',c.instructions);
end;
$$;

-- 서명은 그대로 두고 운동 계열을 고른 뒤 계열별 계획을 만든다.
-- previous/prior는 계열과 관계없는 마지막 기록이다. 계열이 다르면 그 계열의 마지막 기록을 다시 찾는다.
create or replace function private.cycle_plan(a jsonb, previous private.cycle_sessions, prior private.cycle_requests, pre jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare actor uuid := coalesce(previous.user_id, auth.uid());
 focus text := coalesce(pre->>'focus','recommended');
 last_family text := case when prior.plan is null then null else coalesce(prior.plan->>'family','push_up') end;
 fam text; fam_prev private.cycle_sessions; fam_prior private.cycle_requests;
 plans jsonb := '{}'::jsonb; result jsonb; choice text; note text := '';
begin
 foreach fam in array array['push_up','squat'] loop
   fam_prev := null; fam_prior := null;
   if last_family = fam then fam_prev := previous; fam_prior := prior;
   elsif actor is not null then
     select s.* into fam_prev from private.cycle_sessions s join private.cycle_requests r on r.id=s.request_id
      where s.user_id=actor and s.status in ('completed','stopped') and coalesce(r.plan->>'family','push_up')=fam
      order by s.ended_at desc, s.id desc limit 1;
     if fam_prev.id is not null then select * into fam_prior from private.cycle_requests where id=fam_prev.request_id; end if;
   end if;
   plans := plans || jsonb_build_object(fam, private.cycle_family_plan(fam,a,fam_prev,fam_prior,pre));
 end loop;

 if focus='upper' then choice:='push_up';
 elsif focus='legs' then choice:='squat';
 elsif plans->'push_up'->>'blocked'='true' and plans->'squat'->>'blocked' is null then
   choice:='squat'; note:='푸시업은 제한 조건으로 제외해서 스쿼트를 골랐어요. ';
 elsif plans->'squat'->>'blocked'='true' then choice:='push_up';
 -- '추천대로'는 우선 부위와 관계없이 지난번과 다른 계열을 고른다. 첫 운동만 우선 부위로 정한다.
 elsif last_family='squat' then choice:='push_up'; note:='지난번에 하체를 해서 오늘은 상체예요. ';
 elsif last_family='push_up' then choice:='squat'; note:='지난번에 상체를 해서 오늘은 하체예요. ';
 elsif coalesce(a->'priority_body_parts' ? 'legs',false) then choice:='squat'; note:='우선 부위에 다리가 있어 하체부터 시작해요. ';
 else choice:='push_up';
 end if;

 result := plans->choice;
 if result->>'blocked'='true' then
   if focus='recommended' and plans->'squat'->>'blocked'='true' and plans->'push_up'->>'blocked'='true' then
     return jsonb_build_object('blocked',true,'reason','제한 조건에 맞는 푸시업이 없어요. 스쿼트도 제한 조건에 맞지 않아요. 무리해서 다른 자세로 바꾸지 않아요. 통증이 계속되면 전문가와 상담해 주세요.');
   end if;
   return jsonb_build_object('blocked',true,'reason',(result->>'reason')||' 무리해서 다른 자세로 바꾸지 않아요. 통증이 계속되면 전문가와 상담해 주세요.');
 end if;
 if note<>'' then result := jsonb_set(result,'{reason}',to_jsonb(note||(result->>'reason'))); end if;
 return result;
end;
$$;
revoke all on function private.cycle_family_plan(text,jsonb,private.cycle_sessions,private.cycle_requests,jsonb) from public,anon,authenticated;

-- 운동 전 조사에 선택 입력 focus(recommended/upper/legs)를 받는다. 나머지는 20261123010000과 같다.
create or replace function public.cycle_command(op text, entity uuid, request_key uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); a public.survey_submissions_v2%rowtype; r private.cycle_requests%rowtype;
 s private.cycle_sessions%rowtype; prev private.cycle_sessions%rowtype; prior private.cycle_requests%rowtype;
 receipt private.cycle_receipts%rowtype; payload jsonb; reply jsonb; plan jsonb; target integer; total integer;
 threshold numeric; item jsonb; t timestamptz:=clock_timestamp(); duration integer;
begin
 if actor is null then return jsonb_build_object('error','UNAUTHORIZED');end if;
 if p is null or jsonb_typeof(p)<>'object' then return jsonb_build_object('error','INVALID_INPUT');end if;
 -- All writes for one owner serialize, including different request keys.
 perform pg_advisory_xact_lock(hashtextextended(actor::text,33));
 if request_key is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 payload:=jsonb_build_object('op',op,'entity',entity,'body',p);
 select * into receipt from private.cycle_receipts where user_id=actor and cycle_receipts.request_key=cycle_command.request_key;
 if found then
   if receipt.payload<>payload then return jsonb_build_object('error','IDEMPOTENCY_CONFLICT');end if;
   return receipt.response;
 end if;
 if op='generate' then
   if not(p ?& array['survey_id','survey_version','condition']) or (select count(*) from jsonb_object_keys(p))<>3+(case when p ? 'focus' then 1 else 0 end)
     or p->>'condition' not in ('recommended','light','normal','hard')
     or (p ? 'focus' and coalesce(p->>'focus','') not in ('recommended','upper','legs')) then return jsonb_build_object('error','INVALID_INPUT');end if;
   select * into a from public.survey_submissions_v2 where id=(p->>'survey_id')::uuid and user_id=actor for share;
   if not found then return jsonb_build_object('error','NOT_FOUND');end if;
   if a.version<>(p->>'survey_version')::bigint then return jsonb_build_object('error','VERSION_CONFLICT');end if;
   if exists(select 1 from private.cycle_sessions where user_id=actor and status in ('active','paused')) or exists(select 1 from public.workout_sessions where user_id=actor and status in ('in_progress','paused')) then return jsonb_build_object('error','ACTIVE_SESSION');end if;
   update private.cycle_requests set status='failed',error='GENERATION_TIMEOUT' where user_id=actor and status in ('queued','running') and created_at<t-interval '5 minutes';
   if exists(select 1 from private.cycle_requests where user_id=actor and status in ('queued','running')) then return jsonb_build_object('error','GENERATION_IN_PROGRESS');end if;
   select * into prev from private.cycle_sessions where user_id=actor and status in ('completed','stopped') order by ended_at desc,id desc limit 1;
   select * into prior from private.cycle_requests where id=prev.request_id;
   plan:=private.cycle_plan(a.answers,prev,prior,p);
   insert into private.cycle_requests(user_id,survey_id,survey_version,snapshot,preworkout,plan,status,error)
     values(actor,a.id,a.version,a.answers,p,plan,case when plan->>'blocked'='true' then 'failed' else 'queued' end,
       case when plan->>'blocked'='true' then 'NO_CANDIDATES' end) returning * into r;
   reply:=private.cycle_request_view(r);
 elsif op='start' then
   select * into r from private.cycle_requests where id=entity and user_id=actor;
   if not found then return jsonb_build_object('error','NOT_FOUND');end if;
   if r.status<>'succeeded' or p<> '{"confirmed":true}'::jsonb then return jsonb_build_object('error','INVALID_STATE');end if;
   if exists(select 1 from private.cycle_sessions where user_id=actor and status in ('active','paused')) or exists(select 1 from public.workout_sessions where user_id=actor and status in ('in_progress','paused')) then return jsonb_build_object('error','ACTIVE_SESSION');end if;
   if not exists(select 1 from public.survey_submissions_v2 where id=r.survey_id and version=r.survey_version) then return jsonb_build_object('error','STALE_SURVEY');end if;
   if exists(select 1 from private.cycle_sessions where request_id=r.id) then return jsonb_build_object('error','ALREADY_STARTED');end if;
   insert into private.cycle_sessions(user_id,request_id) values(actor,r.id) returning * into s;
   reply:=private.cycle_session_view(s);
 else
   select * into s from private.cycle_sessions where id=entity and user_id=actor for update;
   if not found then return jsonb_build_object('error','NOT_FOUND');end if;
   select * into r from private.cycle_requests where id=s.request_id;
   if p->>'version' is null or (p->>'version')::integer<>s.version then return jsonb_build_object('error','VERSION_CONFLICT');end if;
   target:=(r.plan->>'reps')::integer;
   if op='repetition' then
     if s.status<>'active' or s.rest_until>t then return jsonb_build_object('error','INVALID_STATE');end if;
     if s.last_rep_at is not null and t-s.last_rep_at<interval '450 milliseconds' then return jsonb_build_object('error','TOO_FAST');end if;
     s.counts[s.stage]:=s.counts[s.stage]+1;
     if s.last_rep_at is not null then s.active_ms:=s.active_ms+least(5000,greatest(0,extract(epoch from t-s.last_rep_at)*1000))::bigint;end if;
     s.last_rep_at:=t;
     if s.counts[s.stage]>=target then
       if s.stage=5 then s.status:='completed';s.ended_at:=t;s.gem:='polished';
       else s.stage:=s.stage+1;s.rest_started_at:=t;s.rest_until:=t+make_interval(secs=>(r.plan->>'rest_seconds')::integer);s.last_rep_at:=null;end if;
     end if;
   elsif op='tracking-lost' then
     if s.status not in ('active','paused') then return jsonb_build_object('error','INVALID_STATE');end if;
     s.tracking_lost:=true;s.last_rep_at:=null;
   elsif op='pause' then
     if s.status<>'active' then return jsonb_build_object('error','INVALID_STATE');end if;
     s.status:='paused';s.last_rep_at:=null;
   elsif op='resume' then
     if s.status<>'paused' then return jsonb_build_object('error','INVALID_STATE');end if;
     s.status:='active';s.last_rep_at:=null;
   elsif op='rest' then
     if s.status<>'active' or s.rest_until is null then return jsonb_build_object('error','INVALID_STATE');end if;
     duration:=(p->>'seconds')::integer;
     if duration is null or duration<0 or duration>1800 then return jsonb_build_object('error','INVALID_INPUT');end if;
     s.rest_until:=least(t+make_interval(secs=>duration),s.rest_started_at+interval '30 minutes');s.last_rep_at:=null;
   elsif op='stop' then
     if s.status not in ('active','paused') or coalesce(p->>'reason','') not in ('pain','tracking','voluntary') then return jsonb_build_object('error','INVALID_STATE');end if;
     s.status:='stopped';s.stop_reason:=p->>'reason';s.ended_at:=t;s.feedback_status:='skipped';
     total:=(select sum(x) from unnest(s.counts) x);
     threshold:=case r.snapshot->>'experience' when 'beginner' then 0.5 when 'occasional' then 0.7 else 0.8 end;
     if s.tracking_lost or s.stop_reason in ('pain','tracking') then s.gem:=null;
     elsif total>=5*target*threshold then s.gem:='polished';
     else
       s.gem:='unfinished';
       if r.snapshot->>'experience'<>'beginner' and (select count(*) from (select gem from private.cycle_sessions where user_id=actor and ended_at is not null order by ended_at desc limit 2) x where gem in ('unfinished','dull'))=2 then s.gem:='dull';end if;
     end if;
   elsif op='feedback' then
     if s.status<>'completed' or s.feedback_status<>'pending' then return jsonb_build_object('error','INVALID_STATE');end if;
     if not(p ?& array['version','skip','effort','duration_feedback','satisfaction','comment','keywords']) or (select count(*) from jsonb_object_keys(p))<>7
       or jsonb_typeof(p->'skip')<>'boolean' or jsonb_typeof(p->'comment')<>'string' or length(p->>'comment')>500
       or jsonb_typeof(p->'keywords')<>'array' or jsonb_array_length(p->'keywords')>12
       or (p->'effort'<>'null'::jsonb and p->>'effort' not in ('light','normal','hard'))
       or (p->'duration_feedback'<>'null'::jsonb and p->>'duration_feedback' not in ('short','normal','long'))
       or (p->'satisfaction'<>'null'::jsonb and (p->>'satisfaction')!~'^[1-5]$') then return jsonb_build_object('error','INVALID_INPUT');end if;
     for item in select value from jsonb_array_elements(p->'keywords') loop
       if (item#>>'{}') not in ('other_area','same_exercise','variety','more_rest','less_rest','prefer_arms','prefer_legs','prefer_core','prefer_shoulder','prefer_chest','prefer_neck','avoid_arms','avoid_legs','avoid_core','avoid_shoulder','avoid_chest','avoid_neck') then return jsonb_build_object('error','INVALID_INPUT');end if;
     end loop;
     if p->'keywords' ? 'more_rest' and p->'keywords' ? 'less_rest' then return jsonb_build_object('error','INVALID_INPUT');end if;
     if (p->>'skip')::boolean or (p->'effort'='null' and p->'duration_feedback'='null' and p->'satisfaction'='null' and btrim(p->>'comment')='' and p->'keywords'='[]') then
       s.feedback_status:='skipped';s.feedback:=null;
     else s.feedback_status:='submitted';s.feedback:=p-array['version','skip'];end if;
   else return jsonb_build_object('error','INVALID_INPUT');end if;
   update private.cycle_sessions set status=s.status,counts=s.counts,stage=s.stage,version=version+1,rest_until=s.rest_until,rest_started_at=s.rest_started_at,
     tracking_lost=s.tracking_lost,stop_reason=s.stop_reason,active_ms=s.active_ms,last_rep_at=s.last_rep_at,
     feedback_status=s.feedback_status,feedback=s.feedback,gem=s.gem,ended_at=s.ended_at where id=s.id returning * into s;
   reply:=private.cycle_session_view(s);
 end if;
 insert into private.cycle_receipts values(actor,request_key,payload,reply);
 return reply;
exception when invalid_text_representation or numeric_value_out_of_range then return jsonb_build_object('error','INVALID_INPUT');
end;
$$;
