import { jointAngle, type Landmark } from './pose-counter';

export type FrontalMethod = 'frontal-side-bend' | 'frontal-arm-raise' | 'frontal-chest-fly' | 'frontal-neck-tilt';
export const FRONTAL_EXERCISES_VERSION = 'frontal-body-parts-1-candidate';
export const isFrontalMethod = (value: string): value is FrontalMethod => ['frontal-side-bend','frontal-arm-raise','frontal-chest-fly','frontal-neck-tilt'].includes(value);
const valid = (p: Landmark | undefined): p is Landmark => !!p && p.in_frame && Number.isFinite(p.visibility) && p.visibility >= .5 && [p.x,p.y,p.z].every(Number.isFinite);
const midpoint = (a: Landmark,b: Landmark): Landmark => ({...a,x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2});
const distance = (a: Landmark,b: Landmark) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export type FrontalMeasurement = { value: number; neutral: boolean; target: boolean; side: number };

/** 목 기울기는 영상 좌표를 같은 축척으로 맞춰 쓴다. world 얼굴 좌표는 기울기가 과도하게 축소된다. */
export const imagePlane = (points: Landmark[], aspect: number): Landmark[] => !Number.isFinite(aspect)||aspect<=0 ? [] : points.map(p=>({...p,x:p.x*aspect,z:0}));

/** 몸통/팔은 MediaPipe world 좌표(m), 목은 imagePlane 좌표. 좌우 반전과 촬영 거리 변화는 비율/각도로 흡수한다.
 * 유효한 정면 동작인지 확인할 수 없으면 null. 자세 교정/의학적 안전 판정은 아니다. */
export function measureFrontal(method: FrontalMethod, p: Landmark[]): FrontalMeasurement | null {
  const required = method === 'frontal-neck-tilt' ? [0,7,8,11,12,15,16] : method === 'frontal-side-bend' ? [11,12,23,24] : [11,12,13,14,15,16,23,24];
  if (!required.every(i=>valid(p[i]))) return null;
  const l=p[11],r=p[12],shoulder=midpoint(l,r),width=distance(l,r);
  // 어깨가 옆면으로 돌아간 영상은 지원하지 않는다.
  if (width < .1 || Math.abs(l.z-r.z)/width > (method==='frontal-side-bend'?.55:.45) || Math.abs(l.y-r.y)/width > (method==='frontal-side-bend'?.95:.5)) return null;
  if(method==='frontal-neck-tilt') {
    if(p[15].y<shoulder.y || p[16].y<shoulder.y) return null;
    const ears=midpoint(p[7],p[8]),earWidth=distance(p[7],p[8]);
    if(earWidth < .05 || Math.abs(p[0].x-ears.x)/earWidth>.4 || Math.abs(p[0].y-ears.y)/earWidth>.28) return null;
    // 귀의 기울기에서 어깨 기울기를 뺀다. 몸통 전체를 기울이거나 고개를 돌리는 동작은 제외.
    const sx=r.x-l.x, sy=r.y-l.y;
    const ex=p[8].x-p[7].x, ey=p[8].y-p[7].y;
    const value=Math.atan2(ey*sx-ex*sy,ex*sx+ey*sy)*180/Math.PI;
    if(Math.abs(value)>45 || Math.abs(sy)/width>.15) return null;
    return {value,neutral:Math.abs(value)<5,target:Math.abs(value)>12,side:Math.sign(value)};
  }
  const hip=midpoint(p[23],p[24]);
  const torso=distance(shoulder,hip);
  if(torso<width*.5 || shoulder.y>=hip.y || Math.abs(shoulder.z-hip.z)>torso*.55) return null;
  if(method==='frontal-side-bend') {
    const value=Math.atan2(shoulder.x-hip.x,hip.y-shoulder.y)*180/Math.PI;
    if(Math.abs(value)>65) return null;
    return {value,neutral:Math.abs(value)<7,target:Math.abs(value)>15,side:Math.sign(value)};
  }
  const a=jointAngle(p[23],l,p[13]),b=jointAngle(p[24],r,p[14]);
  if(a===null || b===null || Math.abs(a-b)>30) return null;
  if(method==='frontal-arm-raise') {
    // 몸통 길이/어깨 폭에 따라 각도 기준이 달라지지 않게 양손의 실제 높이를 본다.
    // 컬처럼 팔꿈치만 굽힌 동작은 팔꿈치 높이 조건으로 제외한다.
    const value=Math.min((shoulder.y-p[15].y)/width,(shoulder.y-p[16].y)/width);
    const elbowsUp=p[13].y<shoulder.y-width*.25 && p[14].y<shoulder.y-width*.25;
    return {value,neutral:value<-.5,target:value>.85&&elbowsUp,side:0};
  }
  if(Math.abs(p[15].y-shoulder.y)>width*.7 || Math.abs(p[16].y-shoulder.y)>width*.7 || Math.min(a,b)<55) return null;
  const value=distance(p[15],p[16])/width;
  return {value,neutral:value>2.6,target:value<1.1,side:0};
}

/** 시작 → 동작 → 시작을 확인해야 1회. 추적 누락은 부분 동작만 폐기하며 서버 횟수/단계는 건드리지 않는다. */
export class FrontalExerciseCounter {
  private phase: 'unready'|'ready'|'target'='unready';
  private lastTime=-Infinity;
  private lastValid=-Infinity;
  private start=0;
  private stable=0;
  private previous: number|null=null;
  private side=0;
  private lastSide=0;
  constructor(readonly method: FrontalMethod) {}
  reset() { this.phase='unready';this.stable=0;this.previous=null;this.side=0;this.lastValid=-Infinity; }
  suspend() { this.stable=0;this.previous=null; }
  update(points: Landmark[],time:number) {
    const none={completed:false,tracking:false,moving:false};
    if(!Number.isFinite(time)||time<=this.lastTime) return none;
    if(time-this.lastValid>300) this.reset();
    this.lastTime=time;
    const m=measureFrontal(this.method,points);
    if(!m) {this.stable=0;this.previous=null;return none;}
    this.lastValid=time;
    const moving=this.previous!==null&&Math.abs(m.value-this.previous)>(this.method==='frontal-side-bend'||this.method==='frontal-neck-tilt'?2:.03);
    this.previous=m.value;
    const alternating=this.method==='frontal-side-bend'||this.method==='frontal-neck-tilt';
    const reached=this.phase==='ready'?m.target&&(!alternating||m.side!==this.lastSide):m.neutral;
    this.stable=reached?this.stable+1:0;
    let completed=false;
    if(this.stable>=2) {
      this.stable=0;
      if(this.phase==='unready'){this.phase='ready';this.start=time;}
      else if(this.phase==='ready'){this.phase='target';this.side=m.side;this.start=time;}
      else {completed=time-this.start>=350&&time-this.start<=10_000;this.phase='ready';if(completed)this.lastSide=this.side;}
    }
    if(this.phase==='target'&&time-this.start>10_000)this.reset();
    return {completed,tracking:true,moving};
  }
}
