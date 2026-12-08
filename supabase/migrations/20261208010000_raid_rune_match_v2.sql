-- 룬 인식 개선: 위치만 보던 점 구름 비교를 선 방향까지 보는 양방향 비교로 바꾼다.
-- 화면(healthmith-frontend/src/lib/healthmith/rune-recognizer.ts)과 같은 계산이며 함께 배포해야 한다.
-- raid_command는 바꾸지 않는다. 거리 한도(max/perfect/good)도 카탈로그 값을 그대로 쓰도록 거리 눈금(9.5)을 맞췄다.
-- 수치는 합성 입력으로 고른 초안이며 실제 사용자 그림으로 검증하지 않았다.

-- 획 [[x,y],...] 배열을 길이를 따라 고르게 찍어 [x,y,방향, ...]으로 돌려준다. 길이가 0이면 null.
create or replace function private.raid_cloud(strokes jsonb) returns float8[] language plpgsql immutable set search_path='' as $$
declare s jsonb; p jsonb; total float8:=0; len float8; stp float8; win float8; xs float8[]; ys float8[]; cum float8[]; res float8[]:='{}';
 k integer; m integer; j integer; i integer; w integer; d float8; c float8; l float8; t float8; qx float8[]; qy float8[];
begin
 for s in select value from jsonb_array_elements(strokes) loop
  xs:=null; ys:=null;
  for p in select value from jsonb_array_elements(s) loop
   if xs is not null then total:=total+sqrt(((p->>0)::float8-xs[array_length(xs,1)])^2+((p->>1)::float8-ys[array_length(ys,1)])^2); end if;
   xs:=xs||(p->>0)::float8; ys:=ys||(p->>1)::float8;
  end loop;
 end loop;
 if total<=0 then return null; end if;
 stp:=total/48; win:=total/32;
 for s in select value from jsonb_array_elements(strokes) loop
  xs:='{}'; ys:='{}'; cum:='{}'; len:=0; k:=0;
  for p in select value from jsonb_array_elements(s) loop
   if k>0 then len:=len+sqrt(((p->>0)::float8-xs[k])^2+((p->>1)::float8-ys[k])^2); end if;
   xs:=xs||(p->>0)::float8; ys:=ys||(p->>1)::float8; cum:=cum||len; k:=k+1;
  end loop;
  if k<2 or len<=0 then continue; end if;
  m:=greatest(2,floor(len/stp+0.5)::integer);
  for j in 0..m-1 loop
   d:=(j+0.5)*len/m;
   -- w=1 점 위치, w=2 앞, w=3 뒤. 앞뒤 점의 현이 그 점의 선 방향이다.
   for w in 1..3 loop
    c:=greatest(0,least(len,d+case w when 1 then 0 when 2 then -win else win end));
    i:=2; while i<k and cum[i]<c loop i:=i+1; end loop;
    l:=cum[i]-cum[i-1]; t:=case when l>0 then (c-cum[i-1])/l else 0 end;
    qx[w]:=xs[i-1]+(xs[i]-xs[i-1])*t; qy[w]:=ys[i-1]+(ys[i]-ys[i-1])*t;
   end loop;
   res:=res||array[qx[1],qy[1],case when qx[3]=qx[2] and qy[3]=qy[2] then 0 else atan2(qy[3]-qy[2],qx[3]-qx[2]) end];
  end loop;
 end loop;
 return res;
end $$;

-- 기울이고 가로로 늘린 뒤 큰 변의 길이를 1, 무게중심을 원점으로 맞춘다.
create function private.raid_normalize(c float8[],rotation float8,stretch float8) returns float8[] language plpgsql immutable strict set search_path='' as $$
declare n integer:=array_length(c,1)/3; cs float8:=cos(radians(rotation)); sn float8:=sin(radians(rotation)); res float8[]:=c; i integer;
 x float8; y float8; dx float8; dy float8; ax float8; ay float8; minx float8:='Infinity'; miny float8:='Infinity'; maxx float8:='-Infinity'; maxy float8:='-Infinity';
 mx float8:=0; my float8:=0; sz float8;
begin
 for i in 0..n-1 loop
  x:=(c[3*i+1]*cs-c[3*i+2]*sn)*stretch; y:=c[3*i+1]*sn+c[3*i+2]*cs; dx:=cos(c[3*i+3]); dy:=sin(c[3*i+3]);
  ax:=(dx*cs-dy*sn)*stretch; ay:=dx*sn+dy*cs;
  res[3*i+1]:=x; res[3*i+2]:=y; res[3*i+3]:=case when ax=0 and ay=0 then 0 else atan2(ay,ax) end;
  minx:=least(minx,x); maxx:=greatest(maxx,x); miny:=least(miny,y); maxy:=greatest(maxy,y); mx:=mx+x; my:=my+y;
 end loop;
 sz:=greatest(maxx-minx,maxy-miny); if sz=0 then sz:=1; end if; mx:=mx/n; my:=my/n;
 for i in 0..n-1 loop res[3*i+1]:=(res[3*i+1]-mx)/sz; res[3*i+2]:=(res[3*i+2]-my)/sz; end loop;
 return res;
end $$;

-- a의 각 점에서 b의 가장 가까운 점까지 거리. 평균과 가장 먼 15% 평균을 반씩 섞는다. 각도 가중 0.4, 그은 방향은 무시.
create function private.raid_one_way(a float8[],b float8[]) returns float8 language plpgsql immutable strict set search_path='' as $$
declare n integer:=array_length(a,1)/3; m integer:=array_length(b,1)/3; i integer; j integer; mn float8; d float8; ang float8; ds float8[]:='{}'; res float8;
begin
 for i in 0..n-1 loop
  mn:='Infinity';
  for j in 0..m-1 loop
   ang:=abs(a[3*i+3]-b[3*j+3]); if ang>=pi() then ang:=ang-pi()*floor(ang/pi()); end if; if ang>pi()/2 then ang:=pi()-ang; end if;
   d:=(a[3*i+1]-b[3*j+1])*(a[3*i+1]-b[3*j+1])+(a[3*i+2]-b[3*j+2])*(a[3*i+2]-b[3*j+2])+(0.4*ang)*(0.4*ang);
   if d<mn then mn:=d; end if;
  end loop;
  ds:=ds||sqrt(mn);
 end loop;
 select (avg(v)+avg(v) filter (where rn<=ceil(n*0.15)))/2 into res from (select v,row_number() over(order by v desc) rn from unnest(ds) v) q;
 return res;
end $$;

-- a는 그림, b는 문양(raid_cloud 결과). 그림의 변형 9개 중 가장 가까운 것의 거리.
create or replace function private.raid_match(a float8[],b float8[]) returns float8 language plpgsql immutable set search_path='' as $$
declare t float8[]; v float8[]; best float8:='Infinity'; r float8; s float8;
begin
 if a is null or b is null then return null; end if;
 t:=private.raid_normalize(b,0,1);
 foreach r in array array[-10,0,10]::float8[] loop
  foreach s in array array[0.8,1,1.25]::float8[] loop
   v:=private.raid_normalize(a,r,s);
   best:=least(best,greatest(private.raid_one_way(v,t),private.raid_one_way(t,v)));
  end loop;
 end loop;
 return best*9.5;
end $$;

drop function private.raid_cloud_distance(float8[],float8[],integer);
revoke all on function private.raid_cloud(jsonb),private.raid_match(float8[],float8[]),private.raid_normalize(float8[],float8,float8),private.raid_one_way(float8[],float8[])
 from public,anon,authenticated;
