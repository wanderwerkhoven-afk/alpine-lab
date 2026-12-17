import type {Calibration,Motion} from '../sensors/types.ts';
import {calibrate,motionComponents,type Vector} from './pocket.ts';
import {G0} from './metrics.ts';

export const POCKET_CALIBRATION={placementMs:10000,settleMs:1000,restMs:5000,timeoutMs:90000,maxGapMs:150,minSamples:100,maxLinear:1.0,maxGyro:15,maxTiltChangeDeg:10,minLongAxis:.6} as const;
export type PocketPhase='placement'|'waiting'|'calibration'|'tracking'|'failed';
export type CalibrationProgress={phase:PocketPhase;remaining:number;reason:string|null;result?:Calibration;resetReason?:string};
const len=(v:Vector)=>Math.hypot(v.x,v.y,v.z);
export function quiet(sample:Motion):{up:Vector|null;reason:string|null}{
 const l=sample.linear,r=sample.rotation;
 const component=motionComponents(sample.gravity,l);
 if(!component||l.x===null||l.y===null||l.z===null||r.alpha===null||r.beta===null||r.gamma===null||
    ![r.alpha,r.beta,r.gamma].every(Number.isFinite)||sample.gLoad===null||!Number.isFinite(sample.gLoad))return {up:null,reason:'Wacht op volledige sensordata.'};
 if(Math.abs(component.up.y)<POCKET_CALIBRATION.minLongAxis)return {up:null,reason:'Houd de telefoon rechtop in je zak.'};
 if(Math.hypot(l.x,l.y,l.z)>POCKET_CALIBRATION.maxLinear||Math.hypot(r.alpha,r.beta,r.gamma)>POCKET_CALIBRATION.maxGyro||Math.abs(sample.gLoad-1)>.15)return {up:null,reason:'Beweging gedetecteerd. Blijf even stilstaan.'};
 return {up:component.up,reason:null};
}
export function angle(a:Vector,b:Vector):number{
 return Math.acos(Math.min(1,Math.max(-1,(a.x*b.x+a.y*b.y+a.z*b.z)/(len(a)*len(b)))))*180/Math.PI;
}

// Uses recorded monotonic elapsed timestamps, not the wall-clock countdown.
// A result can only be completed by real, consecutive sensor observations.
export class PocketCalibration{
 private settleStart:number|null=null;
 private anchor:Vector|null=null;
 private last:number|null=null;
 private rest:Motion[]=[];
 private phase:PocketPhase='placement';
 private reason:string|null=null;
 private completed:Calibration|null=null;
 private started:number;
 constructor(started:number){this.started=started;}
 private reset(reason:string){this.settleStart=null;this.anchor=null;this.last=null;this.rest=[];this.phase='waiting';this.reason=reason;}
 private snapshot(now:number,resetReason?:string):CalibrationProgress{
  const remaining=this.phase==='placement'?Math.max(0,Math.ceil((POCKET_CALIBRATION.placementMs-(now-this.started))/1000)):this.phase==='calibration'?Math.max(1,Math.ceil((POCKET_CALIBRATION.restMs-(this.rest.length?this.rest.at(-1)!.elapsedMs-this.rest[0].elapsedMs:0))/1000)):0;
  return {phase:this.phase,remaining,reason:this.reason,...(this.completed?{result:this.completed}:{}),...(resetReason?{resetReason}:{})};
 }
 update(now:number,sample?:Motion):CalibrationProgress{
  if(this.completed)return this.snapshot(now);
  if(now-this.started>=POCKET_CALIBRATION.timeoutMs){
   const reason=this.reason??'Geen vijf seconden ononderbroken rust gemeten.';
   this.completed={state:'failed',reason,sampleCount:this.rest.length,elapsedMs:now};this.phase='failed';
   return this.snapshot(now);
  }
  if(now-this.started<POCKET_CALIBRATION.placementMs)return this.snapshot(now);
  if(this.phase==='placement'){this.phase='waiting';this.reason='Wacht tot de telefoon stabiel zit.';}
  let resetReason:string|undefined;
  if(this.last!==null&&now-this.last>POCKET_CALIBRATION.maxGapMs){
   if(this.phase==='calibration')resetReason='Meetgat tijdens kalibratie.';
   this.reset('Meetgat gedetecteerd. Wacht opnieuw op rust.');
  }
  if(!sample)return this.snapshot(now,resetReason);
  if(this.last!==null&&sample.elapsedMs<=this.last)return this.snapshot(now,resetReason);
  const check=quiet(sample);
  const problem=check.reason??(this.anchor&&check.up&&angle(this.anchor,check.up)>POCKET_CALIBRATION.maxTiltChangeDeg?'Telefoonoriëntatie veranderd. Wacht opnieuw op rust.':null);
  if(problem){if(this.phase==='calibration')resetReason=problem;this.reset(problem);return this.snapshot(now,resetReason);}
  this.last=sample.elapsedMs;
  if(this.settleStart===null){this.settleStart=sample.elapsedMs;this.anchor=check.up;}
  if(this.phase==='waiting'){
   this.reason='Stabiliteit controleren…';
   if(sample.elapsedMs-this.settleStart>=POCKET_CALIBRATION.settleMs){this.phase='calibration';this.reason=null;this.rest=[];}
   return this.snapshot(now,resetReason);
  }
  this.rest.push(sample);
  if(sample.elapsedMs-this.rest[0].elapsedMs>=POCKET_CALIBRATION.restMs){
   const result=calibrate(this.rest,sample.elapsedMs);
   if(result.state==='complete'){this.phase='tracking';this.completed=result;this.reason=null;}
   else {resetReason=result.reason;this.reset(result.reason);}
  }
  return this.snapshot(now,resetReason);
 }
}
