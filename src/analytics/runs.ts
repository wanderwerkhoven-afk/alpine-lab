import type {Position} from '../sensors/types.ts';
import {segmentDistance} from '../physics/metrics.ts';

// Prototype thresholds, to be tuned against labelled on-snow recordings.
export const RUN_LIMITS={minDistanceM:150,minDropM:40,minDurationMs:30000,minFastDistanceM:100,fastMps:3,liftRiseM:35,liftDurationMs:20000,maxGapMs:15000,bridgeGapMs:90000,bridgeHeightM:15} as const;
export type RunSegment={startMs:number;endMs:number};
export type SkiRun=RunSegment&{distanceM:number;dropM:number;endReason:'ascent'|'session_end'|'preview'|'recovered';segments?:RunSegment[]};
export const runSegments=(r:SkiRun):readonly RunSegment[]=>r.segments??[r];
export const runDurationMs=(r:SkiRun)=>runSegments(r).reduce((sum,s)=>sum+s.endMs-s.startMs,0);
export const runContains=(r:SkiRun,start:number,end=start)=>runSegments(r).some(s=>s.startMs<=start&&s.endMs>=end);
type Point={t:number;altitude:number;distance:number;fastDistance:number};
export type RunAnalysis={runs:SkiRun[];count:number|null;incomplete:boolean};
const good=(p:Position)=>p.quality==='accepted'&&Number.isFinite(p.elapsedMs)&&Number.isFinite(p.fixTimestampMs)&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180&&Number.isFinite(p.accuracyM)&&p.accuracyM>=0&&p.accuracyM<=30&&p.altitudeM!==null&&Number.isFinite(p.altitudeM)&&p.altitudeAccuracyM!==null&&Number.isFinite(p.altitudeAccuracyM)&&p.altitudeAccuracyM>=0&&p.altitudeAccuracyM<=15;

// Hysteresis on smoothed altitude: a trough is only closed by a sustained
// lift-like rise, not by short pauses, flat sections or small uphill stretches.
export class RunDetector{
 private runs:SkiRun[]=[];
 private previous:Position|null=null;
 private peak:Point|null=null;
 private trough:Point|null=null;
 private startTime:number|null=null;
 private riseStart:number|null=null;
 private distance=0;
 private fastDistance=0;
 private altitudes:{t:number;y:number}[]=[];
 private evaluable=false;
 private incomplete=false;
 private pausedAt:number|null=null;
 private resumed=false;
 result():RunAnalysis{return {runs:[...this.runs],count:this.evaluable?this.runs.length:null,incomplete:this.incomplete};}
 // Read-only snapshot for a pause: never adds a completed run to the recorder.
 preview(t:number):RunAnalysis{
  const result=this.result(),at=this.pausedAt??t;
  const candidate=this.previous&&at-this.previous.elapsedMs<=RUN_LIMITS.maxGapMs?this.candidate():null;
  if(candidate){result.runs.push({...candidate,endReason:'preview'});result.count=result.runs.length;}
  return result;
 }
 get count():number|null{return this.evaluable?this.runs.length:null;}
 private candidate():Omit<SkiRun,'endReason'>|null{
  if(!this.peak||!this.trough)return null;
  const start=this.peak,end=this.trough,dropM=start.altitude-end.altitude,distanceM=end.distance-start.distance;
  if(dropM<RUN_LIMITS.minDropM||distanceM<RUN_LIMITS.minDistanceM||end.t-start.t<RUN_LIMITS.minDurationMs||end.fastDistance-start.fastDistance<RUN_LIMITS.minFastDistanceM)return null;
  return {startMs:start.t,endMs:end.t,distanceM,dropM};
 }
 private clear(){this.previous=null;this.peak=null;this.trough=null;this.startTime=null;this.riseStart=null;this.distance=0;this.fastDistance=0;this.altitudes=[];}
 gap(){if(this.previous)this.incomplete=true;this.pausedAt=null;this.resumed=false;this.clear();}
 // A deliberate pause is not a lift. Keep the last descent until resume or stop.
 pause(t:number){this.pausedAt=t;}
 resume(){if(this.pausedAt!==null)this.resumed=true;this.pausedAt=null;}
 finish(t:number,reason:'session_end'|'ascent'='session_end'){
  t=this.pausedAt??t;this.pausedAt=null;
  if(this.previous&&t-this.previous.elapsedMs>RUN_LIMITS.maxGapMs){this.gap();return;}
  const candidate=this.candidate();if(candidate)this.runs.push({...candidate,endReason:reason});
  this.clear();
 }
 update(p:Position){
  if(this.pausedAt!==null||!good(p))return; // ignore bad fixes, but never span a long gap
  let d=0;
  if(this.previous){
   const dt=p.fixTimestampMs-this.previous.fixTimestampMs,elapsed=p.elapsedMs-this.previous.elapsedMs;
   if(dt<=0||elapsed<=0)return;
   // At most one observation per second, including cached bursts.
   if(dt<1000)return;
   const segment=segmentDistance(this.previous,p);
   if(this.resumed||dt>RUN_LIMITS.maxGapMs||elapsed>RUN_LIMITS.maxGapMs||segment===null||!Number.isFinite(segment)){
    // A qualified descent near its observed valley can survive a short GPS
    // outage at the lift queue. No distance or speed is invented in the gap.
    // The following measured ascent must still independently qualify.
    const bridge=(this.resumed||(dt<=RUN_LIMITS.bridgeGapMs&&elapsed<=RUN_LIMITS.bridgeGapMs))&&!!this.candidate()&&this.trough!==null&&
      Math.abs(p.altitudeM!-this.trough.altitude)<=RUN_LIMITS.bridgeHeightM&&Math.abs(this.previous.altitudeM!-this.trough.altitude)<=RUN_LIMITS.bridgeHeightM;
    if(bridge){this.incomplete=true;this.altitudes=[];this.riseStart=null;}
    else this.gap();
   }
   else{
    d=segment;const raw=p.speedMps;
    const speed=raw!==null&&Number.isFinite(raw)&&raw>=0&&raw<=60?raw:d/(dt/1000);
    this.distance+=d;if(speed>=RUN_LIMITS.fastMps)this.fastDistance+=d;
   }
  }
  this.resumed=false;this.previous=p;
  const t=p.elapsedMs;
  if(this.startTime===null)this.startTime=t;
  if(t-this.startTime>=RUN_LIMITS.minDurationMs)this.evaluable=true;
  this.altitudes.push({t,y:p.altitudeM!});
  this.altitudes=this.altitudes.filter(a=>t-a.t<=5000);
  const values=this.altitudes.map(a=>a.y).sort((a,b)=>a-b),mid=Math.floor(values.length/2);
  const altitude=values.length%2?values[mid]:(values[mid-1]+values[mid])/2;
  const current={t,altitude,distance:this.distance,fastDistance:this.fastDistance};
  if(!this.peak||altitude>=this.peak.altitude&&!this.trough){this.peak=current;return;}
  // Small drops while ascending do not start a new downhill phase.
  if(!this.trough){
   if(this.peak.altitude-altitude>=10)this.trough=current;
   return;
  }
  if(altitude<this.trough.altitude){this.trough=current;this.riseStart=null;return;}
  if(altitude-this.trough.altitude<8)this.riseStart=null;
  else if(this.riseStart===null)this.riseStart=t;
  if(altitude-this.trough.altitude>=RUN_LIMITS.liftRiseM&&this.riseStart!==null&&t-this.riseStart>=RUN_LIMITS.liftDurationMs){
   const candidate=this.candidate();
   if(candidate)this.runs.push({...candidate,endReason:'ascent'});
   this.peak=current;this.trough=null;this.riseStart=null;
  }
 }
}
