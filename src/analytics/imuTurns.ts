import type {Motion,Position} from '../sensors/types.ts';
import {runContains,runSegments,type SkiRun} from './runs.ts';
import type {PlotPoint} from './session.ts';
import {motionComponents} from '../physics/pocket.ts';

export const IMU_TURN_LIMITS={binMs:50,maxGapMs:180,minYaw:10,releaseYaw:5,minDurationMs:350,maxDurationMs:6500,minAngleDeg:16,minUpright:.55,maxGyro:300,maxG:4.5,minSpeedMps:2.5,minSpeedCoverage:.70,filterMs:180,minGDeviation:.045,peakGSupport:1.10} as const;
export type ImuPoint={t:number;yaw:number;upright:number;gyro:number;horizontal:number;g:number;meanG?:number;provisional?:boolean;breakBefore?:boolean};
export type ImuTurn={direction:'left'|'right';startMs:number;endMs:number;durationMs:number;distanceM:number|null;angleDeg:number;radiusM:number|null;speedKmh:number|null;peakG:number;horizontalG:number;speedCoverage:number;quality:'speed-supported'|'imu-only';provisional:boolean;filteredPeakG:number;meanGDeviation:number;sequenceWarning:boolean;runIndex:number};
export type ImuTurnAnalysis={turns:ImuTurn[];eligibleMs:number;observedMs:number;signSource:'gps-check'|'prototype';signCorrelation:number|null;signSamples:number;rejected:number;available:boolean;provisionalMs?:number;sequenceWarnings?:number;signals?:{yaw:PlotPoint[];g:PlotPoint[]}};
type RotationBias={alpha:number;beta:number;gamma:number};
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);

/** DeviceMotion axes: beta -> X, gamma -> Y, alpha -> Z.
 * OS gravity vector sign is implementation-dependent in practice. The projected
 * rotation is mapped to direction using the independent heading-sign check. */
export function projectTurnMotion(s:Motion,bias?:RotationBias,allowProvisional=false):ImuPoint|null{
 if((s.phase!=='tracking'&&!(allowProvisional&&s.phase==='unvalidated'))||!finite(s.gLoad))return null;
 const c=motionComponents(s.gravity,s.linear);
 const {alpha,beta,gamma}=s.rotation;
 if(!c||!finite(alpha)||!finite(beta)||!finite(gamma))return null;
 const x=beta-(bias?.beta??0),y=gamma-(bias?.gamma??0),z=alpha-(bias?.alpha??0);
 return {t:s.elapsedMs,yaw:x*c.up.x+y*c.up.y+z*c.up.z,upright:Math.abs(c.up.y),gyro:Math.hypot(x,y,z),horizontal:c.horizontal,g:s.gLoad,meanG:s.gLoad,provisional:s.phase!=='tracking'||(allowProvisional&&!bias)};
}

/** Aggregate 60 Hz into short actual-time means, reducing memory and aliasing.
 * A missing or unsuitable input closes the current bin without bridging it. */
export class ImuBinner{
 private sum:ImuPoint|null=null;private count=0;private last=-Infinity;private nextBreak=true;
 push(p:ImuPoint|null):ImuPoint|null{
  if(!p||!finite(p.t))return this.boundary();
  let out:ImuPoint|null=null;
  const gap=this.last!==-Infinity&&(p.t-this.last>IMU_TURN_LIMITS.maxGapMs||p.t<=this.last);
  const changed=!!this.sum&&!!p.provisional!==!!this.sum.provisional;
  if(this.sum&&(gap||changed||p.breakBefore||Math.floor(p.t/50)!==Math.floor(this.last/50)))out=this.flush();
  if(gap||changed||p.breakBefore)this.nextBreak=true;
  if(!this.sum){this.sum={...p,meanG:p.meanG??p.g,breakBefore:this.nextBreak};this.nextBreak=false;}
  else{this.sum.t+=p.t;this.sum.yaw+=p.yaw;this.sum.upright+=p.upright;this.sum.gyro+=p.gyro;this.sum.horizontal+=p.horizontal;this.sum.g=Math.max(this.sum.g,p.g);this.sum.meanG!+=p.meanG??p.g;}
  this.count++;this.last=p.t;return out;
 }
 flush():ImuPoint|null{
  const s=this.sum,n=this.count;this.sum=null;this.count=0;
  return s&&n?{...s,t:s.t/n,yaw:s.yaw/n,upright:s.upright/n,gyro:s.gyro/n,horizontal:s.horizontal/n,meanG:s.meanG!/n}:null;
 }
 boundary():ImuPoint|null{const out=this.flush();this.last=-Infinity;this.nextBreak=true;return out;}
}

const lower=(p:readonly {t:number}[],t:number)=>{let lo=0,hi=p.length;while(lo<hi){const mid=(lo+hi)>>>1;if(p[mid].t<t)lo=mid+1;else hi=mid;}return lo;};
const valid=(p:ImuPoint)=>[p.t,p.yaw,p.upright,p.gyro,p.horizontal,p.g].every(finite)&&p.upright>=IMU_TURN_LIMITS.minUpright&&p.gyro<=IMU_TURN_LIMITS.maxGyro&&p.g>=.25&&p.g<=20;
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
   if(dt>=700&&dt<=1500&&Math.abs(delta)>=10&&Math.abs(delta)<=120&&runs.some(r=>runContains(r,prev!.elapsedMs,p.elapsedMs)))qualified.push({t:p.elapsedMs,delta,dt});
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
 const result:ImuTurnAnalysis={turns:[],eligibleMs:0,observedMs:0,signSource:sign.source,signCorrelation:sign.correlation,signSamples:sign.count,rejected:0,available:false,provisionalMs:0,sequenceWarnings:0,signals:{yaw:[],g:[]}};
 type EventPoint={p:ImuPoint;yaw:number;v:number|null;dt:number;gSmooth:number;horizontalSmooth:number};
 let cursor=0;
 for(const {runIndex,run} of runs.flatMap((r,runIndex)=>runSegments(r).map(run=>({runIndex,run})))){
  let prev:ImuPoint|null=null,filtered:number|null=null,gSmooth:number|null=null,hSmooth:number|null=null,active:EventPoint[]=[],direction=0,lastStrong=0;
  const finish=()=>{
   if(!active.length)return;
   // Trim the low-rotation tail; low-rate transitions are not added to a turn.
   let last=active.length-1;while(last>=0&&(Math.abs(active[last].yaw)<IMU_TURN_LIMITS.releaseYaw||Math.sign(active[last].yaw)!==direction))last--;
   const part=active.slice(0,last+1);active=[];
   if(part.length<2)return;
   const start=part[0].p.t,end=part.at(-1)!.p.t,duration=end-start;
   let angle=0,travel=0,knownTravel=0,matchedAngle=0,matchedMs=0,knownMs=0,movingMs=0,horizontal=0,peakG=0,gDeviation=0,filteredPeakG=part[0].gSmooth;const radii:number[]=[];
   for(let i=1;i<part.length;i++){
    const x=part[i],dt=x.dt/1000,w=Math.max(0,direction*x.yaw)*Math.PI/180;
    angle+=w*dt;horizontal+=x.horizontalSmooth*dt;peakG=Math.max(peakG,x.p.g);gDeviation+=Math.abs(x.gSmooth-1)*dt;filteredPeakG=Math.max(filteredPeakG,x.gSmooth);
    if(x.v!==null){knownMs+=x.dt;knownTravel+=x.v*dt;if(x.v>=IMU_TURN_LIMITS.minSpeedMps){movingMs+=x.dt;if(w>=10*Math.PI/180){travel+=x.v*dt;matchedAngle+=w*dt;matchedMs+=x.dt;radii.push(x.v/w);}}}
   }
   const meanHorizontal=horizontal/Math.max(.001,duration/1000),meanGDeviation=gDeviation/Math.max(.001,duration/1000);
   if(duration<IMU_TURN_LIMITS.minDurationMs||duration>IMU_TURN_LIMITS.maxDurationMs||angle*180/Math.PI<IMU_TURN_LIMITS.minAngleDeg||meanHorizontal<.8||(meanGDeviation<IMU_TURN_LIMITS.minGDeviation&&filteredPeakG<IMU_TURN_LIMITS.peakGSupport)||
      (knownMs>=duration*.35&&movingMs<knownMs*.65)||(knownMs<duration*.35&&meanHorizontal<2)){result.rejected++;return;}
   const coverage=Math.min(1,matchedMs/Math.max(1,duration)),r=matchedAngle>0?travel/matchedAngle:null,med=median(radii);
   // Phone yaw is a proxy for travel heading. Reject unstable radius and
   // obviously inconsistent centripetal demand, rather than invent a number.
   const demand=matchedMs>0&&r!==null?r*(matchedAngle/(matchedMs/1000))**2:Infinity;
   const provisional=part.some(x=>x.p.provisional);
   const lastTurn=result.turns.at(-1),turnDirection=direction*sign.sign>0?'right':'left';
   const sequenceWarning=!!lastTurn&&lastTurn.runIndex===runIndex&&lastTurn.startMs>=run.startMs&&lastTurn.direction===turnDirection;
   if(sequenceWarning)result.sequenceWarnings!++;
   const radius=!provisional&&coverage>=IMU_TURN_LIMITS.minSpeedCoverage&&r!==null&&med!==null&&r>=1&&r<=300&&r/med>=.5&&r/med<=2&&demand<=Math.max(3,meanHorizontal*2.5)?r:null;
   // Estimate full-interval distance from the mean valid speed when coverage is sufficient.
   const distanceM=knownMs>=duration*IMU_TURN_LIMITS.minSpeedCoverage?knownTravel*duration/knownMs:null;
   result.turns.push({direction:turnDirection,startMs:start,endMs:end,durationMs:duration,distanceM,angleDeg:angle*180/Math.PI,radiusM:radius,speedKmh:matchedMs>0?travel/(matchedMs/1000)*3.6:null,peakG:Math.max(peakG,part[0].p.g),horizontalG:meanHorizontal/9.80665,speedCoverage:coverage,provisional,filteredPeakG,meanGDeviation,sequenceWarning,quality:movingMs>=duration*.5?'speed-supported':'imu-only',runIndex});
  };
  while(cursor<points.length&&points[cursor].t<run.startMs)cursor++;
  for(;cursor<points.length&&points[cursor].t<=run.endMs;cursor++){
   const p=points[cursor],dt=prev?p.t-prev.t:0;
   if(prev&&!p.breakBefore&&dt>0&&dt<=IMU_TURN_LIMITS.maxGapMs)result.observedMs+=dt;
   if(!valid(p)||p.breakBefore||dt>IMU_TURN_LIMITS.maxGapMs||dt<=0&&prev!==null){finish();filtered=gSmooth=hSmooth=null;prev=null;if(!valid(p))continue;}
   const weight=1-Math.exp(-Math.max(1,dt)/IMU_TURN_LIMITS.filterMs);
   filtered=filtered===null?p.yaw:filtered+weight*(p.yaw-filtered);
   const g=p.meanG??p.g;
   gSmooth=gSmooth===null?g:gSmooth+weight*(g-gSmooth);
   hSmooth=hSmooth===null?p.horizontal:hSmooth+weight*(p.horizontal-hSmooth);
   // Suppress sustained extreme load, not a single raw spike.
   if(gSmooth>IMU_TURN_LIMITS.maxG||gSmooth<.25){finish();filtered=gSmooth=hSmooth=null;prev=null;continue;}
   result.signals!.yaw.push({t:p.t,y:filtered,breakBefore:prev===null});
   result.signals!.g.push({t:p.t,y:gSmooth,breakBefore:prev===null});
   if(prev&&dt>0){result.eligibleMs+=dt;if(p.provisional)result.provisionalMs!+=dt;}
   const y=filtered,v=measuredSpeedAt(speed,p.t),s=Math.sign(y);
   if(v!==null&&v<IMU_TURN_LIMITS.minSpeedMps){finish();filtered=gSmooth=hSmooth=null;prev=p;continue;}
   // Sustained sign change or a long neutral interval ends the segment.
   if(active.length&&(s!==direction&&Math.abs(y)>=IMU_TURN_LIMITS.minYaw||p.t-lastStrong>220)){finish();}
   if(!active.length&&Math.abs(y)>=IMU_TURN_LIMITS.minYaw){direction=s;lastStrong=p.t;active=[{p,yaw:y,v,dt:0,gSmooth,horizontalSmooth:hSmooth}];}
   else if(active.length){if(s===direction&&Math.abs(y)>=IMU_TURN_LIMITS.releaseYaw)lastStrong=p.t;active.push({p,yaw:y,v,dt:Math.max(0,dt),gSmooth,horizontalSmooth:hSmooth});}
   prev=p;
  }
  finish();
 }
 result.available=result.eligibleMs>=1000;
 return result;
}
