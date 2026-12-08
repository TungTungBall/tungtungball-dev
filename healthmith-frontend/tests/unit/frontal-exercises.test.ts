import {describe,it,expect} from 'vitest';
import {FrontalExerciseCounter,measureFrontal,imagePlane,type FrontalMethod} from '@/lib/healthmith/frontal-exercises';
import {frontalPose} from '../fixtures/frontal-poses';
const methods:FrontalMethod[]=['frontal-side-bend','frontal-arm-raise','frontal-chest-fly','frontal-neck-tilt'];
describe.each(methods)('%s',method=>{
 it('시작-동작-복귀만 1회로 세고 정지/반복 프레임은 세지 않는다',()=>{
  const c=new FrontalExerciseCounter(method);let time=0,count=0;
  const feed=(target:boolean,n=10)=>{for(let i=0;i<n;i++){const r=c.update(frontalPose(method,target),time+=66);count+=+r.completed;}};
  feed(true);feed(false);expect(count).toBe(0);feed(true);expect(count).toBe(0);feed(false);expect(count).toBe(1);feed(false,30);expect(count).toBe(1);
  expect(c.update(frontalPose(method),time).tracking).toBe(false);
 });
 it('긴 추적 누락 뒤 미완성 동작을 이어 세지 않는다',()=>{
  const c=new FrontalExerciseCounter(method);let time=0;
  for(const target of [false,true])for(let i=0;i<10;i++)c.update(frontalPose(method,target),time+=66);
  for(let i=0;i<8;i++)expect(c.update([],time+=66)).toEqual({tracking:false,moving:false,completed:false});
  for(let i=0;i<10;i++)expect(c.update(frontalPose(method),time+=66).completed).toBe(false);
 });
 it('프레임 밖·비정상 좌표·한쪽 관절 누락·옆면은 판정 불가',()=>{
  const p=frontalPose(method);p[11].visibility=0;expect(measureFrontal(method,p)).toBeNull();
  p[11].visibility=1;p[11].x=NaN;expect(measureFrontal(method,p)).toBeNull();
  p[11].x=-.18;p[11].in_frame=false;expect(measureFrontal(method,p)).toBeNull();
  const q=frontalPose(method);q[11].x=q[12].x=0;q[11].z=-.18;q[12].z=.18;expect(measureFrontal(method,q)).toBeNull();
 });
});
it('목: 영상 종횡비 보정, 고개 숙이기와 손으로 머리 누르기는 제외',()=>{
 const p=frontalPose('frontal-neck-tilt',true);
 expect(measureFrontal('frontal-neck-tilt',p)?.target).toBe(true);
 expect(imagePlane(p.map(x=>({...x,x:x.x/2})),2)).toEqual(p);
 p[15].y=-.9;expect(measureFrontal('frontal-neck-tilt',p)).toBeNull();
 p[15].y=.1;p[0].y=-.5;expect(measureFrontal('frontal-neck-tilt',p)).toBeNull();
});
it('목·코어는 같은 쪽만 반복하면 중복 계산하지 않는다',()=>{
 for(const method of ['frontal-side-bend','frontal-neck-tilt'] as const){const c=new FrontalExerciseCounter(method);let t=0,n=0;
 for(const side of [1,1,-1])for(const target of [false,true,false])for(let i=0;i<10;i++)n+=+c.update(frontalPose(method,target,side),t+=66).completed;
 expect(n).toBe(2);}
});

it('다른 동작을 새 판정기로 잘못 세지 않는다',()=>{
 for(const method of methods)for(const other of methods.filter(m=>m!==method)){
  const c=new FrontalExerciseCounter(method);let t=0,n=0;
  for(const target of [false,true,false,true,false])for(let i=0;i<10;i++)n+=+c.update(frontalPose(other,target),t+=66).completed;
  expect(n,`${method} must reject ${other}`).toBe(0);
 }
});
