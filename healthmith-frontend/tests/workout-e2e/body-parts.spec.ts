import {test,expect} from '@playwright/test';
import {frontalPose} from '../fixtures/frontal-poses';
import type {FrontalMethod} from '../../src/lib/healthmith/frontal-exercises';
const cases:[string,string,string,FrontalMethod][]=[
 ['core','코어 · 옆구리 굽히기','서서 옆구리 굽히기','frontal-side-bend'],
 ['shoulder','어깨 · 양팔 올리기','양팔 옆으로 올리기','frontal-arm-raise'],
 ['chest','가슴 · 가슴 모으기','맨몸 가슴 모으기','frontal-chest-fly'],
 ['neck','목 · 고개 기울이기','앉아서 고개 기울이기','frontal-neck-tilt'],
];
for(const [focus,label,name,method] of cases)test(`${focus}: 선택 → 실제 DB 생성·저장 → 판정기 → 추적 누락 → 기록`,async({page,request,context})=>{
 expect((await request.post('http://127.0.0.1:8091/test/cycle-reset')).ok()).toBe(true);
 const auth=await(await request.get('http://127.0.0.1:8091/test/session')).json();const headers={Authorization:`Bearer ${auth.token}`};
 await context.addCookies([{name:'sb-127-auth-token',value:auth.cookie,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 const survey=await request.post('http://127.0.0.1:8081/api/v2/survey-submissions',{headers:{...headers,'Idempotency-Key':crypto.randomUUID()},data:{answers:{goal:'habit',experience:'beginner',available_minutes:10,days_per_week:3,limitations_present:false,limitations:[],priority_body_parts:[focus]}}});expect(survey.ok()).toBe(true);
 // Worker 좌표 주입: 화면/API/DB 통합 검사. 실제 영상 인식 검사는 dataset test와 분리한다.
 await page.addInitScript(({neutral,target})=>{
  const Real=window.Worker;let active=false,missing=false;
  window.addEventListener('body-target',e=>active=(e as CustomEvent<boolean>).detail);window.addEventListener('body-missing',e=>missing=(e as CustomEvent<boolean>).detail);
  window.Worker=class extends Real{
   constructor(){super(URL.createObjectURL(new Blob([''])));}
   postMessage(data:{type:string;time:number;frame?:ImageBitmap}){
    if(data.type==='init'){setTimeout(()=>this.onmessage?.(new MessageEvent('message',{data:{type:'ready'}})),0);return;}
    data.frame?.close();const points=missing?[]:(active?target:neutral);
    const v=document.querySelector('video');const aspect=(v?.videoWidth||640)/(v?.videoHeight||480);
    const normalized=points.map(p=>({...p,x:(p.x*.4+.6)/aspect,y:p.y*.4+.6,z:0}));
    setTimeout(()=>this.onmessage?.(new MessageEvent('message',{data:{type:'pose',points,normalized,time:data.time}})),0);
   }
  };
 },{neutral:frontalPose(method),target:frontalPose(method,true)});
 await page.goto('/');await page.getByRole('button',{name:label,exact:true}).click();await page.getByRole('button',{name:'루틴 만들고 카메라 준비'}).click();await expect(page).toHaveURL(/prepare\?requestId=/);
 expect((await request.post('http://127.0.0.1:8091/test/cycle-publish')).ok()).toBe(true);
 await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'운동 시작',exact:true}).click();await expect(page).toHaveURL(/workout\?cycleId=/);
 const id=new URL(page.url()).searchParams.get('cycleId')!;
 await expect(page.locator('[data-camera-status]')).toHaveText('측정 중');await page.waitForTimeout(400);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('body-target',{detail:true})));await page.waitForTimeout(800);await page.evaluate(()=>window.dispatchEvent(new CustomEvent('body-target',{detail:false})));
 await expect.poll(async()=>{const row=await(await request.get(`http://127.0.0.1:8081/api/v2/cycle/session?id=${id}`,{headers})).json();expect(row.request.plan.counter).toBe(method);return row.counts;}).toEqual([1,0,0,0,0]);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('body-missing',{detail:true})));await expect(page.locator('[data-camera-status]')).toHaveText('판정 불가');
 await expect.poll(async()=>{const row=await(await request.get(`http://127.0.0.1:8081/api/v2/cycle/session?id=${id}`,{headers})).json();expect(row.counts).toEqual([1,0,0,0,0]);expect(row.stage).toBe(1);return row.tracking_lost;}).toBe(true);
 await page.getByRole('button',{name:'여기까지 운동하기'}).click();await expect(page.getByRole('heading',{name:'오늘은 여기까지.'})).toBeVisible();await page.goto('/records');await expect(page.getByText(name,{exact:true})).toBeVisible();
});
