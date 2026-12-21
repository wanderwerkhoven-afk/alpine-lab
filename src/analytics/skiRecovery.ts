import type {ActivityDuration,LiftInterval} from './activity.ts';
import type {ImuPoint} from './imuTurns.ts';
import {RUN_LIMITS,runSegments,type RunAnalysis,type SkiRun} from './runs.ts';
import type {Position} from '../sensors/types.ts';
import {haversine,segmentDistance} from '../physics/metrics.ts';

export type RecoveryFix={position:Position;breakBefore:boolean};
const overlaps=(a:LiftInterval,b:LiftInterval)=>a.start<b.end&&a.end>b.start;
const median=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const merge=(intervals:LiftInterval[])=>{
 const out:LiftInterval[]=[];
 for(const i of [...intervals].sort((a,b)=>a.start-b.start)){
  const prev=out.at(-1);
  if(prev&&i.start<=prev.end)prev.end=Math.max(prev.end,i.end);
  else out.push({...i});
 }
 return out;
};
function observed(fixes:readonly RecoveryFix[],start:number,end:number){
 const points=fixes.filter(f=>f.position.elapsedMs>=start&&f.position.elapsedMs<=end);
 if(points.length<2||points[0].position.elapsedMs!==start||points.at(-1)!.position.elapsedMs!==end)return null;
 if(points.some((f,i)=>i>0&&(f.breakBefore||f.position.elapsedMs-points[i-1].position.elapsedMs>2500)))return null;
 return points.map(f=>f.position);
}
function movingImu(imu:readonly ImuPoint[],start:number,end:number){
 const bins=imu.filter(p=>p.t>=start&&p.t<end);
 // 50 ms bins; require actual coverage and repeated combined motion.
 return bins.length>=(end-start)/100&&bins.some(p=>p.t-start<200)&&
  bins.at(-1)!.t>=end-200&&bins.every((p,i)=>!i||p.t-bins[i-1].t<=500)&&
  bins.filter(p=>p.horizontal>=2.5&&p.gyro>=40).length>=bins.length*.25;
}
/** Recover only bounded, observed downhill gaps. Moderate GPS accuracy is
 * classification evidence, never a new speed or distance measurement. */
export function recoverSkiActivity(a:ActivityDuration,fixes:readonly RecoveryFix[],imu:readonly ImuPoint[]):ActivityDuration{
 const extra:LiftInterval[]=[];
 for(let i=1;i<a.skiIntervals.length;i++){
  const start=a.skiIntervals[i-1].end,end=a.skiIntervals[i].start,dt=(end-start)/1000;
  if(dt<3||dt>45||[...a.liftIntervals,...a.stillIntervals].some(x=>overlaps(x,{start,end})))continue;
  const points=observed(fixes,start,end);
  if(!points||!movingImu(imu,start,end))continue;
  const speeds=points.map(p=>p.speedMps).filter((v):v is number=>v!==null&&Number.isFinite(v)&&v>=0&&v<=60);
  const heights=points.map(p=>p.altitudeM).filter((v):v is number=>v!==null&&Number.isFinite(v));
  if(speeds.length<points.length*.8||heights.length<points.length*.8||
    speeds.filter(v=>v>=2.5).length<speeds.length*.8||speeds.some(v=>v<1.5))continue;
  const edge=Math.min(3,Math.floor(heights.length/2));
  const drop=median(heights.slice(0,edge))-median(heights.slice(-edge));
  if(drop<Math.max(10,dt*.4)||haversine(points[0],points.at(-1)!)/dt<2)continue;
  extra.push({start,end});
 }
 const added=extra.reduce((n,x)=>n+x.end-x.start,0);
 return {...a,skiIntervals:merge([...a.skiIntervals,...extra]),skiMs:a.skiMs+added,unknownMs:Math.max(0,a.unknownMs-added)};
}
/** Independently recover a missed lift-separated descent from classified
 * skiing. Only measured, accepted GPS edges contribute to its distance. */
export function recoverSkiRuns(result:RunAnalysis,a:ActivityDuration,fixes:readonly RecoveryFix[],imu:readonly ImuPoint[]):RunAnalysis{
 const clusters:LiftInterval[]=[];
 for(const s of a.skiIntervals){
  const prev=clusters.at(-1),bridge=prev&&{start:prev.end,end:s.start};
  if(prev&&bridge&&bridge.end-bridge.start<=25000&&!a.liftIntervals.some(l=>overlaps(l,bridge))&&
     observed(fixes,bridge.start,bridge.end))prev.end=s.end;
  else clusters.push({...s});
 }
 const recovered:SkiRun[]=[];
 for(const c of clusters){
  if(c.end-c.start<RUN_LIMITS.minDurationMs||
   result.runs.some(r=>overlaps(c,{start:r.startMs,end:r.endMs})))continue;
  // A missed descent must be independently anchored by the lift classification.
  if(!a.liftIntervals.some(l=>(l.end<=c.start&&c.start-l.end<=180000)||(l.start>=c.end&&l.start-c.end<=180000)))continue;
  const points=observed(fixes,c.start,c.end);
  if(!points||!movingImu(imu,c.start,c.end))continue;
  let distanceM=0,fastDistance=0;
  for(let i=1;i<points.length;i++){
   const p=points[i-1],q=points[i];
   if(p.quality!=='accepted'||q.quality!=='accepted'||!a.skiIntervals.some(s=>s.start<=p.elapsedMs&&s.end>=q.elapsedMs))continue;
   const d=segmentDistance(p,q);
   if(d===null)continue;
   distanceM+=d;
   if((q.speedMps??0)>=RUN_LIMITS.fastMps)fastDistance+=d;
  }
  const altitude=points.filter(p=>p.quality==='accepted'&&p.altitudeM!==null).map(p=>p.altitudeM!);
  if(altitude.length<6)continue;
  const dropM=median(altitude.slice(0,3))-median(altitude.slice(-3));
  if(distanceM>=RUN_LIMITS.minDistanceM&&fastDistance>=RUN_LIMITS.minFastDistanceM&&dropM>=RUN_LIMITS.minDropM)
   recovered.push({startMs:c.start,endMs:c.end,distanceM,dropM,endReason:'recovered'});
 }
 if(!recovered.length)return result;
 const runs=[...result.runs,...recovered].sort((a,b)=>a.startMs-b.startMs);
 return {...result,runs,count:runs.length};
}


// A manual pause can stop recording without ending the physical descent.
// A new descent needs independent evidence of a lift or a relocation;
// only join measured fragments when both sides support the same location.
export const PAUSE_JOIN_LIMITS={endpointMs:15000,neighborMs:180000,maxDistanceM:40,maxHeightM:15,maxAccuracyM:20} as const;
export function mergePausedRuns(result:RunAnalysis,a:ActivityDuration,fixes:readonly RecoveryFix[],pauses:readonly (LiftInterval&{open?:boolean})[]):RunAnalysis{
 const runs:SkiRun[]=[];
 const reliable=fixes.filter(f=>f.position.quality==='accepted'&&f.position.accuracyM<=PAUSE_JOIN_LIMITS.maxAccuracyM).map(f=>f.position);
 for(const current of result.runs){
  const prev=runs.at(-1);
  const pause=prev&&pauses.find(p=>!p.open&&prev.endMs<=p.start&&p.end<=current.startMs&&
   p.start-prev.endMs<=PAUSE_JOIN_LIMITS.neighborMs&&current.startMs-p.end<=PAUSE_JOIN_LIMITS.neighborMs);
  if(!prev||!pause||pauses.filter(p=>overlaps(p,{start:prev.endMs,end:current.startMs})).length!==1||
    a.liftIntervals.some(l=>overlaps(l,{start:prev.endMs,end:current.startMs}))){runs.push(current);continue;}
  const before=reliable.filter(p=>p.elapsedMs>=pause.start-PAUSE_JOIN_LIMITS.endpointMs&&p.elapsedMs<=pause.start).slice(-5);
  const after=reliable.filter(p=>p.elapsedMs>=pause.end&&p.elapsedMs<=pause.end+PAUSE_JOIN_LIMITS.endpointMs).slice(0,5);
  if(before.length<3||after.length<3){runs.push(current);continue;}
  const center=(ps:Position[])=>({latitude:median(ps.map(p=>p.latitude)),longitude:median(ps.map(p=>p.longitude)),altitude:median(ps.map(p=>p.altitudeM!))});
  const b=center(before),e=center(after);
  if(haversine(b,e)>PAUSE_JOIN_LIMITS.maxDistanceM||Math.abs(e.altitude-b.altitude)>PAUSE_JOIN_LIMITS.maxHeightM){runs.push(current);continue;}
  // Store measured fragments separately; do not measure through the pause.
  runs[runs.length-1]={startMs:prev.startMs,endMs:current.endMs,
   distanceM:prev.distanceM+current.distanceM,dropM:prev.dropM+current.dropM,endReason:current.endReason,
   segments:[...runSegments(prev),...runSegments(current)].map(s=>({startMs:s.startMs,endMs:s.endMs}))};
 }
 return runs.length===result.runs.length?result:{...result,runs,count:runs.length};
}
