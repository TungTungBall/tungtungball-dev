-- 룬 캐스터 토벌(raid) 1인 전투. 기존 PvP·PvE(combat_*) 객체는 건드리지 않고 새 객체만 추가한다.
-- 보석 = 운동 사이클에서 'polished'로 끝난 세션 1개. 시전 1회마다 보석 1개를 쓰고, 룬 인식에 실패하면 그 보석은 깨진다.
-- 아래 카탈로그 수치(적 체력·피해·쿨다운)는 프로토타입에서 가져온 초안이며 검토한 운영 밸런스가 아니다.

create table private.raid_progress(
 user_id uuid primary key references auth.users(id),
 stage integer not null default 1 check(stage>0),
 updated_at timestamptz not null default clock_timestamp()
);
create table private.raid_battles(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
 stage integer not null check(stage>0), encounter jsonb not null,
 status text not null default 'active' check(status in ('active','won','lost')),
 end_reason text check(end_reason in ('defeated','out_of_gems','fallen','retreat','expired')),
 enemy_hp integer not null check(enemy_hp>=0), element text not null, phase integer not null default 1,
 last_element text, last_element_at timestamptz, chain integer not null default 0, last_combo_at timestamptz,
 cooldowns jsonb not null default '{}', gems_cast integer not null default 0, gems_broken integer not null default 0,
 version integer not null default 1, started_at timestamptz not null default clock_timestamp(), ended_at timestamptz,
 check((status='active')=(ended_at is null)), check((status='active')=(end_reason is null))
);
create unique index raid_one_active on private.raid_battles(user_id) where status='active';
create table private.raid_gem_spends(
 session_id uuid primary key references private.cycle_sessions(id),
 user_id uuid not null references auth.users(id),
 battle_id uuid not null references private.raid_battles(id),
 rune text, outcome text not null check(outcome in ('cast','broken')),
 spent_at timestamptz not null default clock_timestamp()
);
create table private.raid_receipts(user_id uuid not null, request_key uuid not null, payload jsonb not null, response jsonb not null, primary key(user_id,request_key));
revoke all on private.raid_progress, private.raid_battles, private.raid_gem_spends, private.raid_receipts from public,anon,authenticated;

-- 룬 문양·속성·콤보·적 목록. 클라이언트에도 같은 문양이 있지만 판정은 이 값으로 한다.
create function private.raid_catalog() returns jsonb language sql immutable set search_path='' as $$
select '{
 "version":"rune-caster-v1","samples":48,"start_step":6,"max_distance":1.9,"perfect_distance":0.85,"good_distance":1.35,
 "quality":{"perfect":1.25,"good":1.0,"faint":0.8},"combo_window_ms":4000,"chain_window_ms":6000,"chain_step":0.15,"chain_max":1.6,
 "battle_expire_minutes":60,
 "runes":[
  {"id":"kenaz","name":"켄나즈","spell":"화염탄","element":"fire","kind":"attack","damage":12,"hits":1,"cooldown_ms":2000,"strokes":[[[70,5],[25,50],[70,95]]]},
  {"id":"laguz","name":"라구즈","spell":"물줄기","element":"water","kind":"attack","damage":9,"hits":1,"cooldown_ms":2000,"strokes":[[[35,0],[35,100]],[[35,0],[70,35]]]},
  {"id":"isa","name":"이사","spell":"빙결","element":"water","kind":"attack","damage":6,"hits":1,"cooldown_ms":6000,"strokes":[[[50,0],[50,100]]]},
  {"id":"thurisaz","name":"수리사즈","spell":"뇌격","element":"bolt","kind":"attack","damage":16,"hits":1,"cooldown_ms":5000,"strokes":[[[30,0],[30,100]],[[30,22],[72,50],[30,78]]]},
  {"id":"sowilo","name":"소윌로","spell":"태양광","element":"light","kind":"attack","damage":22,"hits":1,"cooldown_ms":9000,"strokes":[[[68,0],[32,38],[68,62],[32,100]]]},
  {"id":"tiwaz","name":"티와즈","spell":"빛의 창","element":"light","kind":"attack","damage":14,"hits":1,"cooldown_ms":4000,"strokes":[[[50,0],[50,100]],[[12,40],[50,0],[88,40]]]},
  {"id":"hagalaz","name":"하갈라즈","spell":"파멸","element":"dark","kind":"attack","damage":5,"hits":3,"cooldown_ms":6000,"strokes":[[[25,0],[25,100]],[[75,0],[75,100]],[[25,30],[75,70]]]},
  {"id":"uruz","name":"우루즈","spell":"강타","element":null,"kind":"interrupt","damage":10,"hits":1,"cooldown_ms":5000,"strokes":[[[25,100],[25,0],[75,35],[75,100]]]},
  {"id":"algiz","name":"알기즈","spell":"보호막","element":null,"kind":"defense","damage":0,"hits":0,"cooldown_ms":8000,"strokes":[[[50,0],[50,100]],[[50,50],[12,8]],[[50,50],[88,8]]]},
  {"id":"berkano","name":"베르카노","spell":"치유","element":null,"kind":"heal","damage":0,"hits":0,"cooldown_ms":12000,"strokes":[[[30,0],[30,100]],[[30,0],[70,25],[30,50],[70,75],[30,100]]]}
 ],
 "affinity":{"fire":{"water":2,"fire":0.5},"water":{"bolt":2,"water":0.5,"fire":0.5},"bolt":{"water":2,"bolt":0.5},"light":{"dark":2,"light":0.5},"dark":{"light":2,"fire":2,"dark":0.5}},
 "combos":[
  {"id":"shock","name":"감전","a":"water","b":"bolt","multiplier":1.5},
  {"id":"steam","name":"증기","a":"fire","b":"water"},
  {"id":"burn","name":"화상","a":"fire","b":"bolt","bonus":16,"bonus_element":"fire"},
  {"id":"chill","name":"빙결","a":"water","b":"water"},
  {"id":"pure","name":"정화의 불꽃","a":"light","b":"fire","bonus":10,"bonus_element":"light"},
  {"id":"eclipse","name":"일식","a":"light","b":"dark","bonus":15,"bonus_element":null},
  {"id":"mud","name":"저주의 늪","a":"dark","b":"water"}
 ],
 "foes":[
  {"id":"frost_wolf","name":"서리 늑대","element":"water","hp":30,"attack":8,"interval_ms":5000},
  {"id":"bog_troll","name":"늪 트롤","element":"water","hp":40,"attack":10,"interval_ms":6000},
  {"id":"shadow_wraith","name":"그림자 망령","element":"dark","hp":32,"attack":9,"interval_ms":5000},
  {"id":"flame_lizard","name":"화염 도마뱀","element":"fire","hp":34,"attack":9,"interval_ms":5000},
  {"id":"crystal_golem","name":"수정 골렘","element":"light","hp":44,"attack":12,"interval_ms":7000},
  {"id":"storm_bat","name":"폭풍 박쥐","element":"bolt","hp":26,"attack":7,"interval_ms":4500},
  {"id":"thunder_snake","name":"천둥 뱀","element":"bolt","hp":32,"attack":9,"interval_ms":5000},
  {"id":"ember_draugr","name":"잿불 드라우그","element":"fire","hp":36,"attack":10,"interval_ms":6000}
 ],
 "bosses":[
  {"id":"fenrir","name":"펜리르","element":"dark","element2":"fire","hp":90,"attack":14,"interval_ms":5500},
  {"id":"jormungandr","name":"요르문간드","element":"water","element2":"bolt","hp":90,"attack":14,"interval_ms":5500},
  {"id":"surtr","name":"수르트","element":"fire","element2":"dark","hp":90,"attack":15,"interval_ms":5500},
  {"id":"hel","name":"헬","element":"dark","element2":"water","hp":90,"attack":14,"interval_ms":5500}
 ]
}'::jsonb
$$;

-- 5번째마다 보스, 나머지는 졸개를 순서대로 만난다.
create function private.raid_encounter(stage integer) returns jsonb language sql immutable set search_path='' as $$
 select case when stage%5=0
  then (private.raid_catalog()->'bosses'->((stage/5-1)%jsonb_array_length(private.raid_catalog()->'bosses')))||'{"boss":true}'::jsonb
  else (private.raid_catalog()->'foes'->((stage-stage/5-1)%jsonb_array_length(private.raid_catalog()->'foes')))||'{"boss":false}'::jsonb end
$$;

-- $P 점 구름 인식(프론트와 같은 방식). 획 [[x,y],...] 배열을 48점으로 다시 찍고 크기·위치를 맞춘다.
create function private.raid_cloud(strokes jsonb) returns float8[] language plpgsql immutable set search_path='' as $$
declare n constant integer:=48; xs float8[]:='{}'; ys float8[]:='{}'; ids integer[]:='{}'; s jsonb; p jsonb; sid integer:=0; k integer; i integer;
 total float8:=0; step float8; d float8; acc float8:=0; px float8; py float8; t float8; ox float8[]; oy float8[];
 minx float8; maxx float8; miny float8; maxy float8; sc float8; mx float8:=0; my float8:=0; res float8[]:='{}';
begin
 for s in select value from jsonb_array_elements(strokes) loop
  for p in select value from jsonb_array_elements(s) loop xs:=xs||(p->>0)::float8; ys:=ys||(p->>1)::float8; ids:=ids||sid; end loop;
  sid:=sid+1;
 end loop;
 k:=coalesce(array_length(xs,1),0);
 if k<2 then return null; end if;
 for i in 2..k loop if ids[i]=ids[i-1] then total:=total+sqrt((xs[i]-xs[i-1])*(xs[i]-xs[i-1])+(ys[i]-ys[i-1])*(ys[i]-ys[i-1])); end if; end loop;
 if total<=0 then return null; end if;
 step:=total/(n-1); ox:=array[xs[1]]; oy:=array[ys[1]]; px:=xs[1]; py:=ys[1];
 for i in 2..k loop
  if ids[i]<>ids[i-1] then px:=xs[i]; py:=ys[i]; continue; end if;
  d:=sqrt((xs[i]-px)*(xs[i]-px)+(ys[i]-py)*(ys[i]-py));
  while acc+d>=step and d>0 loop
   t:=(step-acc)/d; px:=px+t*(xs[i]-px); py:=py+t*(ys[i]-py); ox:=ox||px; oy:=oy||py; acc:=0;
   d:=sqrt((xs[i]-px)*(xs[i]-px)+(ys[i]-py)*(ys[i]-py));
  end loop;
  acc:=acc+d; px:=xs[i]; py:=ys[i];
 end loop;
 while array_length(ox,1)<n loop ox:=ox||xs[k]; oy:=oy||ys[k]; end loop;
 ox:=ox[1 : n]; oy:=oy[1 : n];
 select min(v),max(v) into minx,maxx from unnest(ox) v; select min(v),max(v) into miny,maxy from unnest(oy) v;
 sc:=greatest(maxx-minx,maxy-miny); if sc=0 then sc:=1; end if;
 for i in 1..n loop ox[i]:=(ox[i]-minx)/sc; oy[i]:=(oy[i]-miny)/sc; mx:=mx+ox[i]; my:=my+oy[i]; end loop;
 mx:=mx/n; my:=my/n;
 for i in 1..n loop res:=res||(ox[i]-mx)||(oy[i]-my); end loop;
 return res;
end $$;
create function private.raid_cloud_distance(a float8[],b float8[],st integer) returns float8 language plpgsql immutable set search_path='' as $$
declare n integer:=array_length(a,1)/2; used boolean[]:=array_fill(false,array[array_length(a,1)/2]); total float8:=0; i integer:=st; c integer:=0; j integer; mn float8; ix integer; dx float8; dy float8; dd float8;
begin
 loop
  mn:='Infinity'; ix:=0;
  for j in 1..n loop
   if not used[j] then dx:=a[2*i+1]-b[2*j-1]; dy:=a[2*i+2]-b[2*j]; dd:=sqrt(dx*dx+dy*dy); if dd<mn then mn:=dd; ix:=j; end if; end if;
  end loop;
  used[ix]:=true; total:=total+(1-((i-st+n)%n)::float8/n)*mn; i:=(i+1)%n; c:=c+1;
  exit when c=n;
 end loop;
 return total;
end $$;
create function private.raid_match(a float8[],b float8[]) returns float8 language plpgsql immutable set search_path='' as $$
declare n integer:=array_length(a,1)/2; st integer:=0; best float8:='Infinity'; stride integer:=(private.raid_catalog()->>'start_step')::integer;
begin
 while st<n loop best:=least(best,private.raid_cloud_distance(a,b,st),private.raid_cloud_distance(b,a,st)); st:=st+stride; end loop;
 return best;
end $$;
-- 그림 입력 형식 검사: 획 1~8개, 획마다 2~400점, 전체 1500점 이하, 좌표는 유한한 수.
create function private.raid_valid_drawing(d jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare s jsonb; p jsonb; total integer:=0;
begin
 if jsonb_typeof(d) is distinct from 'object' or (d-'strokes')<>'{}'::jsonb or jsonb_typeof(d->'strokes') is distinct from 'array'
  or jsonb_array_length(d->'strokes') not between 1 and 8 then return false; end if;
 for s in select value from jsonb_array_elements(d->'strokes') loop
  if jsonb_typeof(s) is distinct from 'array' or jsonb_array_length(s) not between 2 and 400 then return false; end if;
  total:=total+jsonb_array_length(s); if total>1500 then return false; end if;
  for p in select value from jsonb_array_elements(s) loop
   if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p)<>2 or jsonb_typeof(p->0)<>'number' or jsonb_typeof(p->1)<>'number'
    or abs((p->>0)::numeric)>100000 or abs((p->>1)::numeric)>100000 then return false; end if;
  end loop;
 end loop;
 return true;
exception when others then return false;
end $$;

create function private.raid_gems_available(actor uuid) returns integer language sql stable set search_path='' as $$
 select count(*)::integer from private.cycle_sessions s where s.user_id=actor and s.gem='polished'
  and not exists(select 1 from private.raid_gem_spends x where x.session_id=s.id)
$$;
create function private.raid_battle_view(b private.raid_battles) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',b.id,'stage',b.stage,'status',b.status,'end_reason',b.end_reason,'encounter',b.encounter,
  'enemy_hp',b.enemy_hp,'element',b.element,'phase',b.phase,'last_element',b.last_element,'last_element_at',b.last_element_at,'chain',b.chain,
  'cooldowns',(select coalesce(jsonb_object_agg(key,greatest(0,floor(extract(epoch from (value#>>'{}')::timestamptz-clock_timestamp())*1000))),'{}') from jsonb_each(b.cooldowns)),
  'gems_cast',b.gems_cast,'gems_broken',b.gems_broken,'version',b.version,'started_at',b.started_at,'ended_at',b.ended_at,'server_time',clock_timestamp())
$$;
-- 오래 방치된 전투는 패배(expired)로 닫는다. 이미 쓴 보석은 돌려주지 않는다.
create function private.raid_expire(actor uuid) returns void language sql set search_path='' as $$
 update private.raid_battles set status='lost',end_reason='expired',ended_at=clock_timestamp(),version=version+1
 where user_id=actor and status='active' and started_at<clock_timestamp()-make_interval(mins=>(private.raid_catalog()->>'battle_expire_minutes')::integer)
$$;
revoke all on function private.raid_catalog(),private.raid_encounter(integer),private.raid_cloud(jsonb),private.raid_cloud_distance(float8[],float8[],integer),
 private.raid_match(float8[],float8[]),private.raid_valid_drawing(jsonb),private.raid_gems_available(uuid),private.raid_battle_view(private.raid_battles),private.raid_expire(uuid) from public,anon,authenticated;

create function public.raid_command(op text, entity uuid, request_key uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); cat jsonb:=private.raid_catalog(); receipt private.raid_receipts%rowtype; payload jsonb; reply jsonb;
 b private.raid_battles%rowtype; stage integer; enc jsonb; rune jsonb; gem uuid; t timestamptz:=clock_timestamp();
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
  -- 시전마다 가장 오래된 보석 1개를 쓴다.
  select s.id into gem from private.cycle_sessions s where s.user_id=actor and s.gem='polished'
   and not exists(select 1 from private.raid_gem_spends x where x.session_id=s.id) order by s.ended_at nulls last, s.id limit 1 for update;
  if gem is null then
   update private.raid_battles set status='lost',end_reason='out_of_gems',ended_at=t,version=version+1 where id=b.id returning * into b;
   return jsonb_build_object('error','NO_GEMS','battle',private.raid_battle_view(b));
  end if;
  if rune is not null then dist:=private.raid_match(private.raid_cloud(p->'drawing'->'strokes'),private.raid_cloud(rune->'strokes')); end if;
  ok:=rune is not null and dist is not null and dist<=(cat->>'max_distance')::float8;
  insert into private.raid_gem_spends(session_id,user_id,battle_id,rune,outcome) values(gem,actor,b.id,rune->>'id',case when ok then 'cast' else 'broken' end);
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
revoke all on function public.raid_command(text,uuid,uuid,jsonb) from public,anon;
grant execute on function public.raid_command(text,uuid,uuid,jsonb) to authenticated;

create function public.raid_query(op text, entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); reply jsonb; stage integer; cat jsonb:=private.raid_catalog();
begin
 if actor is null then return jsonb_build_object('error','UNAUTHORIZED');end if;
 perform private.raid_expire(actor);
 if op='state' then
  select r.stage into stage from private.raid_progress r where r.user_id=actor;
  stage:=coalesce(stage,1);
  reply:=jsonb_build_object('stage',stage,'next_encounter',private.raid_encounter(stage),'gems_available',private.raid_gems_available(actor),
   'gems_spent',(select count(*) from private.raid_gem_spends x where x.user_id=actor),
   'active_battle',(select private.raid_battle_view(b) from private.raid_battles b where b.user_id=actor and b.status='active'),
   'rules',jsonb_build_object('version',cat->'version','combo_window_ms',cat->'combo_window_ms','chain_window_ms',cat->'chain_window_ms',
     'runes',(select jsonb_agg(v-'strokes') from jsonb_array_elements(cat->'runes') v),'affinity',cat->'affinity',
     'combos',(select jsonb_agg(v-array['multiplier','bonus_element']) from jsonb_array_elements(cat->'combos') v)));
 elsif op='battle' then
  select private.raid_battle_view(b) into reply from private.raid_battles b where b.id=entity and b.user_id=actor;
 else return jsonb_build_object('error','INVALID_INPUT');end if;
 return coalesce(reply,'null'::jsonb);
end;
$$;
revoke all on function public.raid_query(text,uuid) from public,anon;
grant execute on function public.raid_query(text,uuid) to authenticated;
