-- 토벌 보석 규칙 변경: 운동에서 완료한 세트(단계) 1개마다 보석 3~5개.
-- 개수는 세션 ID와 세트 번호로 정해지는 고정된 난수라서 다시 조회해도 바뀌지 않는다.
-- 세트 완료 기준은 운동 사이클과 같다(그 세트 횟수 >= 계획 횟수). 끝난 운동(ended_at 있음)만 센다.
-- 통증·인식 문제로 멈춘 운동도 이미 완료한 세트만큼은 보석을 준다.

alter table private.raid_gem_spends add column stage integer not null default 1 check(stage between 1 and 5),
 add column slot integer not null default 1 check(slot between 1 and 5);
alter table private.raid_gem_spends drop constraint raid_gem_spends_pkey;
alter table private.raid_gem_spends add primary key(session_id,stage,slot);

create function private.raid_gem_pool(actor uuid) returns table(session_id uuid, stage integer, slot integer, earned_at timestamptz)
language sql stable set search_path='' as $$
 select s.id, k, n, s.ended_at
 from private.cycle_sessions s
 join private.cycle_requests r on r.id=s.request_id
 cross join lateral generate_series(1,5) k
 cross join lateral generate_series(1,3+(abs(hashtextextended(s.id::text||':'||k,7))%3)::integer) n
 where s.user_id=actor and s.ended_at is not null
  and s.counts[k]>=greatest(1,coalesce((r.plan->>'reps')::integer,1))
$$;
revoke all on function private.raid_gem_pool(uuid) from public,anon,authenticated;

create or replace function private.raid_gems_available(actor uuid) returns integer language sql stable set search_path='' as $$
 select count(*)::integer from private.raid_gem_pool(actor) g
 where not exists(select 1 from private.raid_gem_spends x where x.session_id=g.session_id and x.stage=g.stage and x.slot=g.slot)
$$;

create or replace function public.raid_command(op text, entity uuid, request_key uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); cat jsonb:=private.raid_catalog(); receipt private.raid_receipts%rowtype; payload jsonb; reply jsonb;
 b private.raid_battles%rowtype; stage integer; enc jsonb; rune jsonb; gem uuid; gem_stage integer; gem_slot integer; t timestamptz:=clock_timestamp();
 dist float8; ok boolean; quality text; qmul numeric; el text; aff numeric; combo jsonb; cmul numeric:=1; per_hit integer; total integer:=0; hits jsonb:='[]';
 bonus integer:=0; bonus_aff numeric:=1; new_chain integer; left_gems integer; prev_el text; max_hp integer;
begin
 if actor is null then return jsonb_build_object('error','UNAUTHORIZED');end if;
 if p is null or jsonb_typeof(p)<>'object' or request_key is null then return jsonb_build_object('error','INVALID_INPUT');end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,77));
 payload:=jsonb_build_object('op',op,'entity',entity,'body',p);
 select * into receipt from private.raid_receipts r where r.user_id=actor and r.request_key=raid_command.request_key;
 if found then
  if receipt.payload<>payload then return jsonb_build_object('error','IDEMPOTENCY_CONFLICT');end if;
  return receipt.response;
 end if;
 perform private.raid_expire(actor);

 if op='start' then
  if p<>'{}'::jsonb then return jsonb_build_object('error','INVALID_INPUT');end if;
  if exists(select 1 from private.raid_battles where user_id=actor and status='active') then return jsonb_build_object('error','ACTIVE_BATTLE');end if;
  if private.raid_gems_available(actor)<1 then return jsonb_build_object('error','NO_GEMS');end if;
  insert into private.raid_progress(user_id) values(actor) on conflict do nothing;
  select r.stage into stage from private.raid_progress r where r.user_id=actor;
  enc:=private.raid_encounter(stage);
  insert into private.raid_battles(user_id,stage,encounter,enemy_hp,element) values(actor,stage,enc,(enc->>'hp')::integer,enc->>'element') returning * into b;
  reply:=jsonb_build_object('battle',private.raid_battle_view(b),'gems_available',private.raid_gems_available(actor));

 elsif op='cast' then
  if not(p ?& array['rune','drawing']) or (select count(*) from jsonb_object_keys(p))<>2
   or jsonb_typeof(p->'rune') not in ('string','null') or not private.raid_valid_drawing(p->'drawing') then return jsonb_build_object('error','INVALID_INPUT');end if;
  select * into b from private.raid_battles where id=entity and user_id=actor for update;
  if not found then return jsonb_build_object('error','NOT_FOUND');end if;
  if b.status<>'active' then return jsonb_build_object('error','INVALID_STATE');end if;
  if jsonb_typeof(p->'rune')='string' then
   select v into rune from jsonb_array_elements(cat->'runes') v where v->>'id'=p->>'rune';
   if rune is null then return jsonb_build_object('error','INVALID_INPUT');end if;
   if (b.cooldowns->>(rune->>'id'))::timestamptz>t then return jsonb_build_object('error','COOLDOWN_ACTIVE');end if;
  end if;
  -- 시전마다 가장 먼저 얻은 보석 1개를 쓴다. 사용자 단위 advisory lock이 같은 보석의 중복 사용을 막는다.
  select g.session_id,g.stage,g.slot into gem,gem_stage,gem_slot from private.raid_gem_pool(actor) g
   where not exists(select 1 from private.raid_gem_spends x where x.session_id=g.session_id and x.stage=g.stage and x.slot=g.slot)
   order by g.earned_at,g.session_id,g.stage,g.slot limit 1;
  if gem is null then
   update private.raid_battles set status='lost',end_reason='out_of_gems',ended_at=t,version=version+1 where id=b.id returning * into b;
   return jsonb_build_object('error','NO_GEMS','battle',private.raid_battle_view(b));
  end if;
  if rune is not null then dist:=private.raid_match(private.raid_cloud(p->'drawing'->'strokes'),private.raid_cloud(rune->'strokes')); end if;
  ok:=rune is not null and dist is not null and dist<=(cat->>'max_distance')::float8;
  insert into private.raid_gem_spends(session_id,stage,slot,user_id,battle_id,rune,outcome) values(gem,gem_stage,gem_slot,actor,b.id,rune->>'id',case when ok then 'cast' else 'broken' end);
  if not ok then
   update private.raid_battles set gems_broken=gems_broken+1,version=version+1 where id=b.id returning * into b;
  else
   quality:=case when dist<(cat->>'perfect_distance')::float8 then 'perfect' when dist<(cat->>'good_distance')::float8 then 'good' else 'faint' end;
   qmul:=(cat->'quality'->>quality)::numeric; el:=rune->>'element';
   prev_el:=case when b.last_element_at>t-make_interval(secs=>(cat->>'combo_window_ms')::numeric/1000) then b.last_element end;
   if el is not null and prev_el is not null then
    select v into combo from jsonb_array_elements(cat->'combos') v where (v->>'a'=prev_el and v->>'b'=el) or (v->>'a'=el and v->>'b'=prev_el) limit 1;
   end if;
   new_chain:=case when combo is null then b.chain when b.last_combo_at>t-make_interval(secs=>(cat->>'chain_window_ms')::numeric/1000) then b.chain+1 else 1 end;
   if combo is not null then cmul:=coalesce((combo->>'multiplier')::numeric,1)*least((cat->>'chain_max')::numeric,1+(cat->>'chain_step')::numeric*(new_chain-1)); end if;
   aff:=coalesce((cat->'affinity'->b.element->>el)::numeric,1);
   if (rune->>'hits')::integer>0 then
    per_hit:=greatest(1,round((rune->>'damage')::numeric*qmul*cmul*aff))::integer;
    for i in 1..(rune->>'hits')::integer loop hits:=hits||to_jsonb(per_hit); total:=total+per_hit; end loop;
   end if;
   if combo is not null and combo ? 'bonus' then
    bonus_aff:=case when combo->>'bonus_element' is null then 1 else coalesce((cat->'affinity'->b.element->>(combo->>'bonus_element'))::numeric,1) end;
    bonus:=greatest(1,round((combo->>'bonus')::numeric*bonus_aff))::integer;
   end if;
   max_hp:=(b.encounter->>'hp')::integer;
   update private.raid_battles set enemy_hp=greatest(0,enemy_hp-total-bonus),gems_cast=gems_cast+1,
    last_element=coalesce(el,last_element),last_element_at=case when el is null then last_element_at else t end,
    last_combo_at=case when combo is null then last_combo_at else t end,
    cooldowns=cooldowns||jsonb_build_object(rune->>'id',t+make_interval(secs=>(rune->>'cooldown_ms')::numeric/1000)),version=version+1
   where id=b.id returning * into b;
   update private.raid_battles set chain=new_chain where id=b.id returning * into b;
   if b.phase=1 and b.encounter ? 'element2' and b.enemy_hp>0 and b.enemy_hp<max_hp/2.0 then
    update private.raid_battles set phase=2,element=b.encounter->>'element2' where id=b.id returning * into b;
   end if;
   if b.enemy_hp=0 then
    update private.raid_battles set status='won',end_reason='defeated',ended_at=t where id=b.id returning * into b;
    update private.raid_progress set stage=raid_progress.stage+1,updated_at=t where user_id=actor;
   end if;
  end if;
  left_gems:=private.raid_gems_available(actor);
  if b.status='active' and left_gems=0 then
   update private.raid_battles set status='lost',end_reason='out_of_gems',ended_at=t where id=b.id returning * into b;
  end if;
  reply:=jsonb_build_object('cast',jsonb_build_object('rune',rune->>'id','status',case when ok then 'applied' else 'broken' end,'distance',dist,'quality',quality,
    'element',el,'affinity',aff,'hits',hits,'damage',total,'combo',case when combo is null then null else jsonb_build_object('id',combo->>'id','name',combo->>'name','bonus',bonus) end,
    'chain',case when combo is null then null else new_chain end),
   'battle',private.raid_battle_view(b),'gems_available',left_gems);

 elsif op='end' then
  if not(p ? 'reason') or (select count(*) from jsonb_object_keys(p))<>1 or p->>'reason' not in ('fallen','retreat') then return jsonb_build_object('error','INVALID_INPUT');end if;
  select * into b from private.raid_battles where id=entity and user_id=actor for update;
  if not found then return jsonb_build_object('error','NOT_FOUND');end if;
  if b.status<>'active' then return jsonb_build_object('error','INVALID_STATE');end if;
  update private.raid_battles set status='lost',end_reason=p->>'reason',ended_at=t,version=version+1 where id=b.id returning * into b;
  reply:=jsonb_build_object('battle',private.raid_battle_view(b),'gems_available',private.raid_gems_available(actor));
 else return jsonb_build_object('error','INVALID_INPUT');end if;

 insert into private.raid_receipts values(actor,request_key,payload,reply);
 return reply;
exception when invalid_text_representation or numeric_value_out_of_range then return jsonb_build_object('error','INVALID_INPUT');
end;
$$;
