import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {FrontalExerciseCounter,imagePlane,type FrontalMethod} from '@/lib/healthmith/frontal-exercises';
import type {Landmark} from '@/lib/healthmith/pose-counter';
import manifest from '../../datasets/pose/ulred-clips.json';
import neckManifest from '../../datasets/pose/neck-clips.json';
const data=JSON.parse(gunzipSync(readFileSync(new URL('../../datasets/pose/ulred-landmarks.json.gz',import.meta.url))).toString()) as {clips:{id:string;frames:[number,Record<string,[number,number,number]|null>][]}[]};
const methods:Record<string,FrontalMethod>={side_bend:'frontal-side-bend',arm_raise:'frontal-arm-raise',chest_fly:'frontal-chest-fly'};
it('출처·파일 해시·참가자 분리·타임스탬프를 보존한다',()=>{
 expect(data.clips.map(c=>c.id)).toEqual(manifest.clips.map(c=>c.id));expect(data.clips).toHaveLength(30);
 const calibration=new Set(manifest.clips.filter(c=>c.split==='calibration').map(c=>c.subject));
 expect(manifest.clips.filter(c=>c.split==='holdout')).toHaveLength(6);
 for(const c of manifest.clips){expect(c.sha256).toMatch(/^[a-f0-9]{64}$/);if(c.split==='holdout')expect(calibration.has(c.subject)).toBe(false);}
 for(const c of data.clips){expect(c.frames.every(([t],i)=>t>(c.frames[i-1]?.[0]??-1))).toBe(true);}
});
it.each(manifest.clips)('UL-RED $split $id: 프로토콜의 $expected_returns 회를 재현한다',clip=>{
 const counter=new FrontalExerciseCounter(methods[clip.exercise]);let count=0;
 for(const [time,body] of data.clips.find(c=>c.id===clip.id)!.frames){
  const points:Landmark[]=[];
  // Optical marker 자료는 confidence를 제공하지 않는다. 좌표 판정만 검사하며 MediaPipe 검출률 검사가 아니다.
  for(const [i,p] of Object.entries(body))if(p)points[+i]={x:p[0],y:p[1],z:p[2],visibility:1,in_frame:true};
  count+=+counter.update(points,time).completed;
 }
 expect(count).toBe(clip.expected_returns);
});
type Point=[number,number,number,number,number];
const neck=JSON.parse(gunzipSync(readFileSync(new URL('../../datasets/pose/neck-landmarks.json.gz',import.meta.url))).toString()) as {model_sha256:string;first_landmark:number;clips:{id:string;aspect:number;sha256:string;frames:[number,Point[],Point[]][]}[]};
it.each(neckManifest.clips)('실제 영상 MediaPipe 목 재생 $id: $expected_repetitions 회',clip=>{
 expect(neck.first_landmark).toBe(0);expect(neck.model_sha256).toBe(neckManifest.model_sha256);
 const c=neck.clips.find(c=>c.id===clip.id)!;expect(c.sha256).toBe(clip.sha256);
 const counter=new FrontalExerciseCounter('frontal-neck-tilt');const times:number[]=[];
 for(const [t,,body] of c.frames){const r=counter.update(imagePlane(body.map(([x,y,z,visibility,f])=>({x,y,z,visibility,in_frame:!!f})),c.aspect),t);if(r.completed)times.push(t);}
 expect(times).toHaveLength(clip.expected_repetitions);
 // 원형 목 돌리기와 손으로 머리 누르기는 횟수로 인정하지 않는다.
 if(clip.id==='neck-seated')expect(times.every(t=>t>=11000&&t<=21000)).toBe(true);
});
