import type {Motion,Position} from '../sensors/types.ts';
import type {SkiRun} from './runs.ts';
import type {PlotPoint} from './session.ts';
import {motionComponents} from '../physics/pocket.ts';

export const IMU_TURN_LIMITS={binMs:50,maxGapMs:180,minYaw:12,releaseYaw:5,minDurationMs:500,maxDurationMs:6500,minAngleDeg:22,minUpright:.55,maxGyro:300,maxG:4.5,minSpeedMps:2.5,minSpeedCoverage:.70} as const;
export type ImuPoint={t:number;yaw:number;upright:number;gyro:number;horizontal:number;g:number};
export type ImuTurn={direction:'left'|'right';startMs:number;endMs:number;durationMs:number;angleDeg:number;radiusM:number|null;speedKmh:number|null;peakG:number;horizontalG:number;speedCoverage:number;quality:'speed-supported'|'imu-only';runIndex:number};
export type ImuTurnAnalysis={turns:ImuTurn[];eligibleMs:number;observedMs:number;signSource:'gps-check'|'prototype';signCorrelation:number|null;signSamples:number;rejected:number;available:boolean};
type RotationBias={alpha:number;beta:number;gamma:number};
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);

/** DeviceMotion axes: beta -> X, gamma -> Y, alpha -> Z.
 * OS gravity vector sign is implementation-dependent in practice. The projected
 * rotation is mapped to direction using the independent heading-sign check. */
export function projectTurnMotion(s:Motion,bias?:RotationBias):ImuPoint|null{
 if(s.phase!=='tracking'||!finite(s.gLoad))return null;
 const c=motionComponents(s.gravity,s.linear);
 const {alpha,beta,gamma}=s.rotation;
 if(!c||!finite(alpha)||!finite(beta)||!finite(gamma))return null;
 const x=beta-(bias?.beta??0),y=gamma-(bias?.gamma??0),z=alpha-(bias?.alpha??0);
 return {t:s.elapsedMs,yaw:x*c.up.x+y*c.up.y+z*c.up.z,upright:Math.abs(c.up.y),gyro:Math.hypot(x,y,z),horizontal:c.horizontal,g:s.gLoad};
}

/** Aggregate 60 Hz into short actual-time means, reducing memory and aliasing.
 * A missing or unsuitable input closes the current bin without bridging it. */
export class ImuBinner{
 private sum:ImuPoint|null=null;private count=0;private last=-Infinity;
 push(p:ImuPoint|null):ImuPoint|null{
  if(!p||!finite(p.t))return this.flush();
  let out:ImuPoint|null=null;
  if(this.sum&&(p.t-this.last>IMU_TURN_LIMITS.maxGapMs||Math.floor(p.t/50)!==Math.floor(this.last/50)||p.t<=this.last))out=this.flush();
  if(!this.sum)this.sum={...p};
  else{this.sum.t+=p.t;this.sum.yaw+=p.yaw;this.sum.upright+=p.upright;this.sum.gyro+=p.gyro;this.sum.horizontal+=p.horizontal;this.sum.g=Math.max(this.sum.g,p.g);}
  this.count++;this.last=p.t;return out;
 }
 flush():ImuPoint|null{
  const s=this.sum,n=this.count;this.sum=null;this.count=0;this.last=-Infinity;
  return s&&n?{t:s.t/n,yaw:s.yaw/n,upright:s.upright/n,gyro:s.gyro/n,horizontal:s.horizontal/n,g:s.g}:null;
 }
}

const lower=(p:readonly {t:number}[],t:number)=>{let lo=0,hi=p.length;while(lo<hi){const mid=(lo+hi)>>>1;if(p[mid].t<t)lo=mid+1;else hi=mid;}return lo;};
const valid=(p:ImuPoint)=>[p.t,p.yaw,p.upright,p.gyro,p.horizontal,p.g].every(finite)&&p.upright>=IMU_TURN_LIMITS.minUpright&&p.gyro<=IMU_TURN_LIMITS.maxGyro&&p.g>=.25&&p.g<=IMU_TURN_LIMITS.maxG;
const mean=(x:number[])=>x.reduce((s,v)=>s+v,0)/x.length;
const median=(x:number[])=>{const s=[...x].sort((a,b)=>a-b);return s.length?s[Math.floor(s.length/2)]:null;};

/** Independent direction-sign check against reliable system headings; GPS does
 * not locate or count individual turns. Allow latency in heading observations. */
export function headingSign(points:readonly ImuPoint[],fixes:readonly (Position|null)[],runs:readonly SkiRun[]){
 let best={sign:-1,correlation:0,count:0};const qualified:{t:number;delta:number;dt:number}[]=[];
 let prev:Position|null=null;
 for(const p of fixes){
  if(p&&prev&&p.quality==='accepted'&&prev.quality==='accepted'&&p.accuracyM<=10&&prev.accuracyM<=10&&finite(p.headingDeg)&&finite(prev.headingDeg)&&finite(p.speedMps)&&finite(prev.speedMps)&&p.speedMps>5&&prev.speedMps>5){
   const dt=p.elapsedMs-prev.elapsedMs,delta=((p.headingDeg-prev.headingDeg+540)%360)-180;
   if(dt>=700&&dt<=1500&&Math.abs(delta)>=10&&Math.abs(delta)<=120&&runs.some(r=>prev!.elapsedMs>=r.startMs&&p.elapsedMs<=r.endMs))qualified.push({t:p.elapsedMs,delta,dt});
  }prev=p;
 }
 for(const shift of [-1500,-1000,-500,0,500,1000]){
  const x:number[]=[],y:number[]=[];
  for(const q of qualified){
   const a=lower(points,q.t-q.dt+shift),b=lower(points,q.t+shift);
   let sum=0,n=0;for(let i=a;i<b;i++){const p=points[i];if(valid(p)){sum+=p.yaw;n++;}}
   if(n<q.dt/50*.65)continue;x.push(sum/n);y.push(q.delta/(q.dt/1000));
  }
  if(x.length<30)continue;const mx=mean(x),my=mean(y);let xy=0,xx=0,yy=0;
  for(let i=0;i<x.length;i++){const a=x[i]-mx,b=y[i]-my;xy+=a*b;xx+=a*a;yy+=b*b;}
  const corr=xx&&yy?xy/Math.sqrt(xx*yy):0;
  if(Math.abs(corr)>Math.abs(best.correlation))best={sign:corr>=0?1:-1,correlation:corr,count:x.length};
 }
 return Math.abs(best.correlation)>=.4?{...best,source:'gps-check' as const}:{sign:-1,correlation:best.count?best.correlation:null,count:best.count,source:'prototype' as const};
}

/** Interpolate only between adjacent qualified observations, never across a
 * source/gap boundary; no visual reconstruction or extrapolation. */
export function measuredSpeedAt(speed:readonly PlotPoint[],t:number):number|null{
 const i=lower(speed,t),a=speed[i-1],b=speed[i];
 if(b?.t===t)return b.y/3.6;
 if(!a||!b||b.breakBefore||b.t-a.t>2500||b.t<=a.t)return null;
 return (a.y+(b.y-a.y)*(t-a.t)/(b.t-a.t))/3.6;
}

export function detectImuTurns(points:readonly ImuPoint[],speed:readonly PlotPoint[],runs:readonly SkiRun[],fixes:readonly (Position|null)[]):ImuTurnAnalysis{
 const sign=headingSign(points,fixes,runs);
 const result:ImuTurnAnalysis={turns:[],eligibleMs:0,observedMs:0,signSource:sign.source,signCorrelation:sign.correlation,signSamples:sign.count,rejected:0,available:false};
 type EventPoint={p:ImuPoint;yaw:number;v:number|null;dt:number};
 let cursor=0;
 for(const [runIndex,run] of runs.entries()){
  let prev:ImuPoint|null=null,filtered:number|null=null,active:EventPoint[]=[],direction=0,lastStrong=0;
  const finish=()=>{
   if(!active.length)return;
   // Trim the low-rotation tail; low-rate transitions are not added to a turn.
   let last=active.length-1;while(last>=0&&(Math.abs(active[last].yaw)<IMU_TURN_LIMITS.releaseYaw||Math.sign(active[last].yaw)!==direction))last--;
   const part=active.slice(0,last+1);active=[];
   if(part.length<2)return;
   const start=part[0].p.t,end=part.at(-1)!.p.t,duration=end-start;
   let angle=0,travel=0,matchedAngle=0,matchedMs=0,knownMs=0,movingMs=0,horizontal=0,peakG=0;const radii:number[]=[];
   for(let i=1;i<part.length;i++){
    const x=part[i],dt=x.dt/1000,w=Math.max(0,direction*x.yaw)*Math.PI/180;
    angle+=w*dt;horizontal+=x.p.horizontal*dt;peakG=Math.max(peakG,x.p.g);
    if(x.v!==null){knownMs+=x.dt;if(x.v>=IMU_TURN_LIMITS.minSpeedMps){movingMs+=x.dt;if(w>=10*Math.PI/180){travel+=x.v*dt;matchedAngle+=w*dt;matchedMs+=x.dt;radii.push(x.v/w);}}}
   }
   const meanHorizontal=horizontal/Math.max(.001,duration/1000);
   if(duration<IMU_TURN_LIMITS.minDurationMs||duration>IMU_TURN_LIMITS.maxDurationMs||angle*180/Math.PI<IMU_TURN_LIMITS.minAngleDeg||meanHorizontal<.8||
      (knownMs>=duration*.35&&movingMs<knownMs*.65)||(knownMs<duration*.35&&meanHorizontal<2)){result.rejected++;return;}
   const coverage=Math.min(1,matchedMs/Math.max(1,duration)),r=matchedAngle>0?travel/matchedAngle:null,med=median(radii);
   // Phone yaw is a proxy for travel heading. Reject unstable radius and
   // obviously inconsistent centripetal demand, rather than invent a number.
   const demand=matchedMs>0&&r!==null?r*(matchedAngle/(matchedMs/1000))**2:Infinity;
   const radius=coverage>=IMU_TURN_LIMITS.minSpeedCoverage&&r!==null&&med!==null&&r>=1&&r<=300&&r/med>=.5&&r/med<=2&&demand<=Math.max(3,meanHorizontal*2.5)?r:null;
   result.turns.push({direction:direction*sign.sign>0?'right':'left',startMs:start,endMs:end,durationMs:duration,angleDeg:angle*180/Math.PI,radiusM:radius,speedKmh:matchedMs>0?travel/(matchedMs/1000)*3.6:null,peakG:Math.max(peakG,part[0].p.g),horizontalG:meanHorizontal/9.80665,speedCoverage:coverage,quality:movingMs>=duration*.5?'speed-supported':'imu-only',runIndex});
  };
  while(cursor<points.length&&points[cursor].t<run.startMs)cursor++;
  for(;cursor<points.length&&points[cursor].t<=run.endMs;cursor++){
   const p=points[cursor],dt=prev?p.t-prev.t:0;
   if(prev&&dt>0&&dt<=IMU_TURN_LIMITS.maxGapMs)result.observedMs+=dt;
   if(!valid(p)||dt>IMU_TURN_LIMITS.maxGapMs||dt<0){finish();filtered=null;prev=null;if(!valid(p))continue;}
   if(prev&&dt>0)result.eligibleMs+=dt;
   filtered=filtered===null?p.yaw:filtered+(1-Math.exp(-Math.max(1,dt)/180))*(p.yaw-filtered);
   const y=filtered,v=measuredSpeedAt(speed,p.t),s=Math.sign(y);
   if(v!==null&&v<IMU_TURN_LIMITS.minSpeedMps){finish();filtered=null;prev=p;continue;}
   // Sustained sign change or a long neutral interval ends the segment.
   if(active.length&&(s!==direction&&Math.abs(y)>=IMU_TURN_LIMITS.minYaw||p.t-lastStrong>220)){finish();}
   if(!active.length&&Math.abs(y)>=IMU_TURN_LIMITS.minYaw){direction=s;lastStrong=p.t;active=[{p,yaw:y,v,dt:0}];}
   else if(active.length){if(s===direction&&Math.abs(y)>=IMU_TURN_LIMITS.releaseYaw)lastStrong=p.t;active.push({p,yaw:y,v,dt:Math.max(0,dt)});}
   prev=p;
  }
  finish();
 }
 result.available=result.eligibleMs>=1000;
 return result;
}
