import type {FrontalMethod} from '../../src/lib/healthmith/frontal-exercises';
import type {Landmark} from '../../src/lib/healthmith/pose-counter';
/** Boundary tests only. These hand-authored poses are not camera accuracy evidence. */
export function frontalPose(method:FrontalMethod,target=false,side=1):Landmark[]{
 const p:Landmark[]=Array.from({length:33},()=>({x:0,y:0,z:0,visibility:0,in_frame:false}));
 const put=(i:number,x:number,y:number,z=0)=>p[i]={x,y,z,visibility:1,in_frame:true};
 put(11,-.18,-.5);put(12,.18,-.5);put(23,-.12,0);put(24,.12,0);
 put(13,-.2,-.22);put(14,.2,-.22);put(15,-.22,.06);put(16,.22,.06);
 put(25,-.12,.5);put(26,.12,.5);put(27,-.12,1);put(28,.12,1);
 put(0,0,-.75);put(7,-.08,-.75);put(8,.08,-.75);
 if(method==='frontal-side-bend'&&target){for(const i of [11,12]){p[i].x+=.2*side;p[i].y+=.03;}}
 if(method==='frontal-arm-raise'&&target){put(13,-.35,-.75);put(14,.35,-.75);put(15,-.3,-1);put(16,.3,-1);}
 if(method==='frontal-chest-fly'){
  put(13,target?-.18:-.45,-.5,target?-.3:0);put(14,target?.18:.45,-.5,target?-.3:0);
  put(15,target?-.04:-.7,-.5,target?-.6:0);put(16,target?.04:.7,-.5,target?-.6:0);
 }
 if(method==='frontal-neck-tilt'&&target){const a=25*Math.PI/180*side;put(7,-.08*Math.cos(a),-.75-.08*Math.sin(a));put(8,.08*Math.cos(a),-.75+.08*Math.sin(a));}
 return p;
}
