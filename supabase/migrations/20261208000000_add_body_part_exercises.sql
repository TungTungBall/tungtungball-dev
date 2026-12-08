-- 부위별 정면 운동 4종. 수치는 제품 초기 정책이며 재활 처방이 아니다.
-- 새 동작은 관련 관절의 불편함이 하나라도 있으면 추천에서 제외한다.
-- 기존 기록/푸시업·스쿼트 정책과 멱등키·소유자 검증은 유지한다.
insert into private.cycle_catalog(id,name,variant,loaded_parts,instructions,family,body_part,counter) values
('standing_side_bend','서서 옆구리 굽히기','side_bend',array['neck','lower_back','hip'],
'{"start":"정면에 서서 머리와 골반이 보이게 맞춰 주세요. 몸통을 한쪽으로 조금 기울였다 가운데로 돌아오면 1회예요. 좌우를 번갈아 해 주세요.","mistake":"앞으로 숙이거나 허리를 비틀지 말고 편안한 범위에서 움직여 주세요.","stop":"목·허리·고관절 통증이나 어지러움이 있으면 바로 멈추세요."}',
'side_bend','core','frontal-side-bend'),
('standing_arm_raise','양팔 옆으로 올리기','arm_raise',array['neck','shoulder','elbow'],
'{"start":"카메라 정면에 서서 머리 위와 양손까지 보이게 맞춰 주세요. 팔을 옆으로 들어 머리 위로 올린 뒤 내려오면 1회예요.","mistake":"어깨를 으쓱하거나 몸통을 흔들지 말고 팔을 천천히 올려 주세요. 통증을 참고 높이 들지 마세요.","stop":"목·어깨·팔꿈치 통증이나 저림이 있으면 바로 멈추세요."}',
'arm_raise','shoulder','frontal-arm-raise'),
('standing_chest_fly','맨몸 가슴 모으기','chest_fly',array['neck','shoulder','elbow','wrist'],
'{"start":"정면에 서서 양팔을 어깨높이로 옆에 펼쳐 주세요. 팔을 가슴 앞에서 모았다 다시 옆으로 펼치면 1회예요. 손과 골반이 화면에 보여야 해요.","mistake":"허리를 젖히거나 어깨를 올리지 말고 편안한 범위에서 움직여 주세요. 덤벨 없이 하는 가동성 동작이에요.","stop":"가슴·어깨·팔꿈치 통증이나 저림이 있으면 바로 멈추세요."}',
'chest_fly','chest','frontal-chest-fly'),
('seated_neck_tilt','앉아서 고개 기울이기','neck_tilt',array['neck','shoulder'],
'{"start":"등받이 있는 의자에 앉아 카메라를 눈높이에 고정하고 얼굴·양어깨와 무릎 위에 둔 양손을 보여 주세요. 고개를 편안한 범위로 한쪽 어깨 쪽으로 기울였다 정면으로 돌아오면 1회예요. 좌우를 번갈아 해 주세요.","mistake":"어깨를 들어 올리거나 고개를 돌리지 마세요. 목을 끝까지 꺾지 마세요. 손으로 머리를 밀지 마세요.","stop":"목 통증·어지러움·두통·저림이 있으면 바로 멈추세요."}',
'neck_tilt','neck','frontal-neck-tilt');

create or replace function private.cycle_family_plan(fam text, a jsonb, previous private.cycle_sessions, prior private.cycle_requests, pre jsonb) returns jsonb
language plpgsql set search_path='' as $$
#variable_conflict use_variable
declare variant text; n integer; baseline integer; cap integer := 15; rest integer := 60; item jsonb;
 c private.cycle_catalog%rowtype; reason text; hit boolean; mild boolean := false; budget integer;
begin
 if fam in ('side_bend','arm_raise','chest_fly','neck_tilt') then
   variant := fam;
   n := case when fam='neck_tilt' then 3 when a->>'experience'='beginner' then 5 else 8 end;
   if fam='neck_tilt' then cap:=5;end if;
 elsif fam='squat' then
   variant := 'squat';
   n := case a->>'experience' when 'beginner' then 5 when 'occasional' then 8 else 10 end;
 elsif fam='push_up' then
   variant := case when a->>'experience'='beginner' then 'knee' else 'standard' end;
   n := case a->>'experience' when 'beginner' then 3 when 'occasional' then 4 else 6 end;
 else return jsonb_build_object('blocked',true,'reason','지원하지 않는 운동이에요.');
 end if;
 reason := '저장된 운동 경험을 기준으로 시작해요.';
 if previous.id is not null and prior.snapshot->>'experience'=a->>'experience' then
   variant := prior.plan->>'variant'; n := (prior.plan->>'baseline_reps')::integer;
   hit := (select min(x) from unnest(previous.counts) x) >= (prior.plan->>'reps')::integer;
   if not previous.tracking_lost and coalesce(previous.stop_reason,'') <> 'pain' then
     if (previous.feedback->>'effort'='hard') or not hit then
       if fam='push_up' and variant='standard' and n<=2 then variant:='knee';n:=6;else n:=greatest(1,n-1);end if;
       reason := '지난 운동이 힘들었거나 목표에 못 미쳐 단계당 횟수를 줄였어요.';
     elsif previous.feedback->>'effort'='light' and hit then
       if fam='push_up' and variant='knee' and n>=6 then variant:='standard';n:=2;
         reason := '무릎 푸시업 목표를 달성하고 가볍다고 답해서 정자세 2회에 도전해요.';
       else n:=n+1;reason:='지난번에 가볍다고 답하고 목표를 달성해서 단계당 1회 늘렸어요.';end if;
     else reason := '지난 운동의 기준 횟수를 유지해요.';end if;
   else reason := '판정 누락이나 통증 중단이 있어 지난 기준을 유지해요.';end if;
 end if;
 select * into c from private.cycle_catalog where cycle_catalog.variant=variant and cycle_catalog.family=fam;
 if not found then return jsonb_build_object('blocked',true,'reason','지원하지 않는 운동 계획이에요.');end if;
 for item in select value from jsonb_array_elements(a->'limitations') loop
   if (fam in ('side_bend','arm_raise','chest_fly','neck_tilt') and item->>'part'=any(c.loaded_parts)) or (item->>'part'='knee' and variant in ('knee','squat')) or (item->>'part'=any(c.loaded_parts) and item->>'severity' in ('moderate','severe')) then
     return jsonb_build_object('blocked',true,'family',fam,'reason',case when fam='squat' then '제한 조건에 맞는 스쿼트가 없어요.' when fam='push_up' then '제한 조건에 맞는 푸시업이 없어요.' else c.name||'는 불편한 부위와 겹쳐 제외했어요.' end);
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
 return jsonb_build_object('policy_version','cycle-2026-12-08.1','exercise_id',c.id,'exercise_name',c.name,'variant',variant,
 'family',c.family,'body_part',c.body_part,'counter',c.counter,
 'baseline_reps',baseline,'reps',n,'stages',5,'cap',cap,'rest_seconds',rest,'max_rest_seconds',1800,
 'estimated_seconds',5*n*5+4*rest,'goal',a->>'goal','reason',reason,'instructions',c.instructions);
end;
$$;

create or replace function private.cycle_plan(a jsonb, previous private.cycle_sessions, prior private.cycle_requests, pre jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare actor uuid := coalesce(previous.user_id, auth.uid());
 focus text := coalesce(pre->>'focus','recommended');
 last_family text := case when prior.plan is null then null else coalesce(prior.plan->>'family','push_up') end;
 fam text; fam_prev private.cycle_sessions; fam_prior private.cycle_requests;
 plans jsonb := '{}'::jsonb; result jsonb; choice text; note text := ''; priorities text[]; candidate text; start_at integer := 0; i integer;
begin
 if focus not in ('recommended','upper','arms','legs','core','shoulder','chest','neck') then return jsonb_build_object('blocked',true,'reason','지원하지 않는 부위예요.');end if;
 foreach fam in array array['push_up','squat','side_bend','arm_raise','chest_fly','neck_tilt'] loop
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

 -- 새 부위를 우선 부위로 저장한 사용자는 해당 후보 안에서 순환한다.
 select array_agg(case value when 'arms' then 'push_up' when 'legs' then 'squat'
   when 'core' then 'side_bend' when 'shoulder' then 'arm_raise' when 'chest' then 'chest_fly' when 'neck' then 'neck_tilt' end order by ord)
 into priorities from jsonb_array_elements_text(coalesce(a->'priority_body_parts','[]'::jsonb)) with ordinality t(value,ord);
 if focus in ('core','shoulder','chest','neck') then
   choice:=case focus when 'core' then 'side_bend' when 'shoulder' then 'arm_raise' when 'chest' then 'chest_fly' else 'neck_tilt' end;
 elsif focus='recommended' and pre->>'catalog_version'='body-parts-v1' and coalesce(a->'priority_body_parts' ?| array['core','shoulder','chest','neck'],false) then
   start_at:=coalesce(array_position(priorities,last_family),0);
   for i in 1..coalesce(array_length(priorities,1),0) loop
     candidate:=priorities[1+((start_at+i-1)%array_length(priorities,1))];
     if coalesce((plans->candidate->>'blocked')::boolean,false)=false then choice:=candidate;exit;end if;
   end loop;
   if choice is null then return jsonb_build_object('blocked',true,'reason','선택한 부위의 운동은 모두 불편한 부위와 겹쳐요. 운동 조건을 확인해 주세요.');end if;
   note:='저장한 우선 부위와 지난 운동을 반영했어요. ';
 elsif focus in ('upper','arms') then choice:='push_up';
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
   if not(p ?& array['survey_id','survey_version','condition']) or (select count(*) from jsonb_object_keys(p))<>3+(case when p ? 'focus' then 1 else 0 end)+(case when p ? 'catalog_version' then 1 else 0 end)
     or p->>'condition' not in ('recommended','light','normal','hard')
     or (p ? 'focus' and coalesce(p->>'focus','') not in ('recommended','upper','arms','legs','core','shoulder','chest','neck'))
     or (p ? 'catalog_version' and coalesce(p->>'catalog_version','')<>'body-parts-v1')
     or (p->>'focus' in ('core','shoulder','chest','neck') and coalesce(p->>'catalog_version','')<>'body-parts-v1') then return jsonb_build_object('error','INVALID_INPUT');end if;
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

create or replace function public.generation_worker(p_operation text,p_worker_id uuid,p_seconds integer,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.cycle_requests%rowtype; v_explanation text;
begin
 if p_operation='cycle_poll' then
   update private.cycle_requests set status='failed',error='GENERATION_TIMEOUT' where (status='running' and lease_until<clock_timestamp()) or (status='queued' and created_at<clock_timestamp()-interval '5 minutes');
   select * into r from private.cycle_requests where status='queued' order by created_at for update skip locked limit 1;
   if not found then return 'null'::jsonb;end if;
   update private.cycle_requests set status='running',lease=gen_random_uuid(),lease_until=clock_timestamp()+make_interval(secs=>p_seconds) where id=r.id returning * into r;
   return jsonb_build_object('request_id',r.id,'lease_token',r.lease,'goal',r.snapshot->>'goal','plan',r.plan,
     'priority_body_parts',r.snapshot->'priority_body_parts','keywords',coalesce((select feedback->'keywords' from private.cycle_sessions where user_id=r.user_id and feedback_status='submitted' order by ended_at desc limit 1),'[]'::jsonb));
 elsif p_operation in ('cycle_publish','cycle_fail') then
   select * into r from private.cycle_requests where id=(p_payload->>'request_id')::uuid for update;
   if not found or r.status<>'running' or r.lease is distinct from (p_payload->>'lease_token')::uuid or r.lease_until<clock_timestamp() then return 'false';end if;
   if p_operation='cycle_publish' then
     if p_payload->'stages' is distinct from (select jsonb_agg(jsonb_build_object('stage_index',i,'exercise_id',r.plan->>'exercise_id','reps',(r.plan->>'reps')::integer) order by i) from generate_series(1,5) i) then return 'false';end if;
     v_explanation:=p_payload->>'explanation';
     -- 모델은 검토된 설명 ID만 고른다. 임의 동작·안전 지침을 생성해서 덮어쓸 수 없다.
     if v_explanation is null or v_explanation not in ('steady','habit','control') then return 'false';end if;
     update private.cycle_requests set status='succeeded',explanation=case v_explanation
       when 'steady' then '지금 정한 횟수에 맞춰 일정한 속도로 움직여 주세요.'
       when 'habit' then '오늘 가능한 만큼 차근차근 이어가 주세요. 통증이 생기면 멈춰도 괜찮아요.'
       when 'control' then '횟수를 서두르기보다 시작 자세로 돌아오는 한 번의 움직임에 집중해 주세요.' end where id=r.id;
   else update private.cycle_requests set status='failed',error='GENERATION_FAILED' where id=r.id;end if;
   return 'true';
 end if;
 return public.generation_worker_v1(p_operation,p_worker_id,p_seconds,p_payload);
end;
$$;
revoke all on function public.generation_worker(text,uuid,integer,jsonb) from public,anon,authenticated;
do $$ begin if exists(select 1 from pg_roles where rolname='service_role') then grant execute on function public.generation_worker(text,uuid,integer,jsonb) to service_role;end if;end $$;
