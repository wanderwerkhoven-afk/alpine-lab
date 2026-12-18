import type {Calibration,Motion,Position,Sample} from '../sensors/types.ts';
import {calibrate,type Vector} from './pocket.ts';
import {angle,quiet,POCKET_CALIBRATION} from './pocketCalibration.ts';

export type RestReference=Extract<Calibration,{state:'complete'}>;
export const DYNAMIC_REST={maxSpeedMps:.5,maxGpsAgeMs:2500,maxFixGapMs:3000,minFixes:3,minRestMs:5000,rearmMs:1000} as const;

// A motion sensor cannot tell stationary from constant velocity. Require fresh,
// low raw system speed throughout the candidate, rather than a smoothed speed.
export class DynamicCalibration{
 private gps: {t:number;fix:number}[]=[];
 private lastFix:number|null=null;
 private rest:Motion[]=[];
 private lastMotion:number|null=null;
 private up:Vector|null=null;
 private latched=true; // initial calibration already represents the first stop
 private movementStart:number|null=null;
 private minRestMs:number=DYNAMIC_REST.minRestMs;
 reset(requireMovement=true){this.gps=[];this.rest=[];this.lastFix=null;this.lastMotion=null;this.up=null;this.movementStart=null;this.latched=requireMovement;this.minRestMs=requireMovement?DYNAMIC_REST.minRestMs:3500;}
 private clearRest(){this.rest=[];this.up=null;}
 private moving(t:number){
  this.clearRest();
  if(this.movementStart===null)this.movementStart=t;
  if(t-this.movementStart>=DYNAMIC_REST.rearmMs)this.latched=false;
 }
 gpsUpdate(p:Position){
  if(p.quality==='duplicate'||p.quality==='out_of_order'||(this.lastFix!==null&&p.fixTimestampMs<=this.lastFix))return;
  this.lastFix=p.fixTimestampMs;
  const age=p.timestampMs-p.fixTimestampMs,t=p.elapsedMs-age;
  if(p.quality!=='accepted'||!Number.isFinite(age)||age<0||age>DYNAMIC_REST.maxGpsAgeMs||!Number.isFinite(p.accuracyM)||p.accuracyM>20||p.accuracyM<0||p.speedMps===null||!Number.isFinite(p.speedMps)||p.speedMps<0){
   this.gps=[];this.clearRest();return;
  }
  if(p.speedMps>DYNAMIC_REST.maxSpeedMps){
   this.gps=[];this.clearRest();
   // Multiple motion samples also rearm this detector; fast GPS is independent evidence.
   if(p.speedMps>=1.5)this.latched=false;
   return;
  }
  if(this.gps.length&&t-this.gps.at(-1)!.t>DYNAMIC_REST.maxFixGapMs){this.gps=[];this.clearRest();}
  this.gps.push({t,fix:p.fixTimestampMs});
  this.gps=this.gps.filter(g=>t-g.t<=15000);
 }
 update(s:Motion):RestReference|null{
  const t=s.elapsedMs;
  if(this.lastMotion!==null&&t<=this.lastMotion)return null;
  if(this.lastMotion!==null&&t-this.lastMotion>POCKET_CALIBRATION.maxGapMs){this.clearRest();this.movementStart=null;this.gps=[];}
  this.lastMotion=t;
  const check=quiet(s);
  // Only definite movement rearms. Invalid/missing data is not movement.
  const l=s.linear,r=s.rotation;
  const linear=Math.hypot(l.x??NaN,l.y??NaN,l.z??NaN),gyro=Math.hypot(r.alpha??NaN,r.beta??NaN,r.gamma??NaN);
  if(linear>1||gyro>15){this.moving(t);return null;}
  this.movementStart=null;
  if(this.latched)return null;
  const lastGps=this.gps.at(-1);
  if(check.reason||!check.up||!lastGps||lastGps.t>t||t-lastGps.t>DYNAMIC_REST.maxGpsAgeMs){this.clearRest();return null;}
  if(this.up&&angle(this.up,check.up)>POCKET_CALIBRATION.maxTiltChangeDeg)this.clearRest();
  if(!this.rest.length)this.up=check.up;
  this.rest.push(s);
  // Bound memory even if GPS arrives too sparsely to confirm a candidate.
  while(this.rest.length&&t-this.rest[0].elapsedMs>this.minRestMs+3000)this.rest.shift();
  const start=this.rest[0].elapsedMs;
  if(t-start<this.minRestMs)return null;
  const fixes=this.gps.filter(g=>g.t>=start- DYNAMIC_REST.maxGpsAgeMs&&g.t<=t);
  if(fixes.length<DYNAMIC_REST.minFixes||fixes[0].t>start||fixes.at(-1)!.t<start+this.minRestMs-1000)return null;
  const result=calibrate(this.rest,t,this.minRestMs);
  this.clearRest();
  if(result.state!=='complete')return null;
  this.latched=true;this.minRestMs=DYNAMIC_REST.minRestMs;
  return result;
 }
}

export const DYNAMIC_MARKER='dynamic_calibration_result:';
export function readReference(label:string):RestReference|null{
 const prefix=label.startsWith(DYNAMIC_MARKER)?DYNAMIC_MARKER:'calibration_result:';
 if(!label.startsWith(prefix))return null;
 try{
  const r=JSON.parse(label.slice(prefix.length)) as RestReference;
  if(r.state!=='complete'||!Number.isFinite(r.elapsedMs)||!r.linearBias||!r.rotationBias||
    ![r.linearBias.x,r.linearBias.y,r.linearBias.z,r.rotationBias.alpha,r.rotationBias.beta,r.rotationBias.gamma].every(Number.isFinite))return null;
  return r;
 }catch{return null;}
}
export type CorrectedMotion={linear:{x:number|null;y:number|null;z:number|null};rotation:{alpha:number|null;beta:number|null;gamma:number|null};method:'rest-bias-interpolated'|'rest-bias-held'};
type Anchor={t:number;ref:RestReference};
const corrected=(v:number|null,b:number)=>v===null||!Number.isFinite(v)?null:v-b;
// Offline correction only, separate from raw signals. Never use a future anchor
// before the first confirmed reference or bridge a recording/placement gap.
export function offlineRestCorrection(samples:Sample[]):Map<Motion,CorrectedMotion>{
 const sorted=[...samples].sort((a,b)=>a.elapsedMs-b.elapsedMs);
 const output=new Map<Motion,CorrectedMotion>();
 let anchors:Anchor[]=[],motions:Motion[]=[],last:number|null=null;
 const finish=()=>{
  let i=0;
  for(const s of motions){
   if(!anchors.length||s.elapsedMs<anchors[0].t)continue;
   while(i+1<anchors.length&&anchors[i+1].t<=s.elapsedMs)i++;
   const a=anchors[i],b=anchors[i+1];
   const w=b?Math.max(0,Math.min(1,(s.elapsedMs-a.t)/(b.t-a.t))):0;
   const mix=(x:number,y:number)=>x+(y-x)*w;
   const l=a.ref.linearBias,r=a.ref.rotationBias,bl=b?.ref.linearBias??l,br=b?.ref.rotationBias??r;
   output.set(s,{linear:{x:corrected(s.linear.x,mix(l.x,bl.x)),y:corrected(s.linear.y,mix(l.y,bl.y)),z:corrected(s.linear.z,mix(l.z,bl.z))},
    rotation:{alpha:corrected(s.rotation.alpha,mix(r.alpha,br.alpha)),beta:corrected(s.rotation.beta,mix(r.beta,br.beta)),gamma:corrected(s.rotation.gamma,mix(r.gamma,br.gamma))},method:b?'rest-bias-interpolated':'rest-bias-held'});
  }
  anchors=[];motions=[];last=null;
 };
 for(const s of sorted){
  if(!Number.isFinite(s.elapsedMs))continue;
  if(s.kind==='marker'){
   if(['start','pause','resume','stop','page_hidden','page_visible','recording_recovered','calibration_interrupted','calibration_failed'].includes(s.label)||s.label.startsWith('pocket_placement_start:')||s.label.startsWith('motion_gap_ms_'))finish();
   const ref=readReference(s.label);
   if(ref){
    const t=s.label.startsWith(DYNAMIC_MARKER)&&Number.isFinite(ref.windowStartMs)&&Number.isFinite(ref.windowEndMs)?(ref.windowStartMs!+ref.windowEndMs!)/2:ref.elapsedMs;
    if(!anchors.length||t>anchors.at(-1)!.t)anchors.push({t,ref});
   }
  }else if(s.kind==='motion'){
   if(last!==null&&s.elapsedMs-last>500)finish();
   last=s.elapsedMs;
   if(s.phase==='tracking')motions.push(s);
  }
 }
 finish();return output;
}
