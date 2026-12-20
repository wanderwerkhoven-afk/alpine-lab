import type {SkiRun} from './runs.ts';
import type {Position} from '../sensors/types.ts';
import {SPEED_POSITION_ACCURACY_M} from '../physics/velocity.ts';

/** Estimates only, based on measured intervals; unobserved/unclassified time
 * remains separate from stationary time. Never use visual interpolation. */
export type ActivityFix={t:number;speed:number|null;altitude:number|null;weakSpeed?:number|null;breakBefore?:boolean};
export type LiftInterval={start:number;end:number};
export type ActivityDuration={skiMs:number;liftMs:number;stillMs:number;unknownMs:number;liftIntervals:LiftInterval[];skiIntervals:LiftInterval[];stillIntervals:LiftInterval[]};
const MAX_GAP=5000;
const MAX_SKI_CONNECTOR_MS=45000;
export function activityFix(p:Position,speed:number|null,breakBefore:boolean):ActivityFix{
 const measured=p.quality==='accepted'&&Number.isFinite(p.accuracyM)&&p.accuracyM>=0&&p.accuracyM<=SPEED_POSITION_ACCURACY_M?p.speedMps:null;
 const v=measured!==null&&Number.isFinite(measured)&&measured>=0&&measured<=60?measured:speed;
 const altitude=p.altitudeM!==null&&Number.isFinite(p.altitudeM)&&p.altitudeAccuracyM!==null&&Number.isFinite(p.altitudeAccuracyM)&&p.altitudeAccuracyM>=0&&p.altitudeAccuracyM<=15?p.altitudeM:null;
 const weakSpeed=p.quality==='accepted'&&p.accuracyM> SPEED_POSITION_ACCURACY_M&&p.accuracyM<=30&&p.speedMps!==null&&Number.isFinite(p.speedMps)&&p.speedMps>=0&&p.speedMps<=60?p.speedMps:null;
 return {t:p.elapsedMs,weakSpeed,speed:v!==null&&Number.isFinite(v)&&v>=0&&v<=60?v:null,altitude,breakBefore};
}
// Extend a detected ascent through a consistent moving-speed block, including
// flat or downhill sections. A steady descent alone does not confirm a lift.
function extendLiftIntervals(fixes:readonly ActivityFix[],lift:boolean[]){
 let start=0;
 while(start<fixes.length-1){
  const first=fixes[start].speed;
  if(first===null||first<.8||first>12){start++;continue;}
  const tolerance=Math.max(.65,first*.2);
  let end=start;
  // A brief speed dropout or outlier only belongs to the block if the
  // measured cruising speed returns within sixteen seconds.
  for(let i=start+1;i<fixes.length&&fixes[i].t-fixes[end].t<=16000;i++){
   const speed=fixes[i].speed;
   if(speed!==null&&speed>=.8&&Math.abs(speed-first)<=tolerance)end=i;
  }
  let risingMs=0;
  let riseM=0;
  for(let i=start;i<end;i++){
   const a=fixes[i],b=fixes[i+1];
   if(lift[i]&&a.altitude!==null&&b.altitude!==null){
    risingMs+=b.t-a.t;
    riseM+=b.altitude-a.altitude;
   }
  }
  if(risingMs>=5000&&riseM>=8)lift.fill(true,start,end);
  start=Math.max(start+1,end);
 }
}

// A gradual traverse can lose little height in a short GPS window.
function gradualDescent(fixes:readonly ActivityFix[],lift:readonly boolean[]){
 const downhill=Array<boolean>(lift.length).fill(false);
 let start=0;
 while(start<lift.length){
  if(lift[start]){start++;continue;}
  let end=start;
  while(end<lift.length&&!lift[end])end++;
  let left=start,right=start;
  for(let i=start;i<end;i++){
   const midpoint=(fixes[i].t+fixes[i+1].t)/2;
   while(left<i&&fixes[left].t<midpoint-45000)left++;
   while(right<end&&fixes[right+1].t<=midpoint+45000)right++;
   const from=fixes[left],to=fixes[right],dt=to.t-from.t;
   if(dt>=30000&&from.altitude!==null&&to.altitude!==null){
    const drop=from.altitude-to.altitude;
    downhill[i]=drop>=20&&drop/(dt/1000)>=.2;
   }
  }
  start=end;
 }
 return downhill;
}

export function activityDuration(fixes:readonly ActivityFix[],elapsedMs:number,runs:readonly SkiRun[]):ActivityDuration{
 const total=Number.isFinite(elapsedMs)?Math.max(0,elapsedMs):0;
 const a:ActivityDuration={skiMs:0,liftMs:0,stillMs:0,unknownMs:total,liftIntervals:[],skiIntervals:[],stillIntervals:[]};
 const groups:ActivityFix[][]=[];let group:ActivityFix[]=[];
 for(const p of fixes){
  if(!Number.isFinite(p.t)||p.t<0||p.t>total)continue;
  const prev=group.at(-1);
  if(prev&&p.t<=prev.t)continue;
  if(!prev||p.breakBefore||p.t-prev.t>MAX_GAP){group=[];groups.push(group);}
  group.push(p);
 }
 let runIndex=0;
 for(const g of groups){
  if(g.length<2)continue;
  // Qualify sustained near-zero speed separately; a single zero is not rest.
  const rest=new Set<number>();
  let restStart:number|null=null;
  const finishRest=(end:number)=>{
   if(restStart===null)return;
   if(g[end].t-g[restStart].t>=5000){
    // Evaluate local height stability rather than requiring a full lunch
    // break to have no GNSS drift. Sliding windows stay inside the low-speed block.
    let lo=restStart,hi=restStart;
    for(let i=restStart;i<end;i++){
     const mid=(g[i].t+g[i+1].t)/2;
     while(lo<i&&g[lo].t<mid-8000)lo++;
     while(hi<end&&g[hi+1].t<=mid+8000)hi++;
     if(g[hi].t-g[lo].t<5000)continue;
     const vals=g.slice(lo,hi+1).map(x=>x.altitude).filter((x):x is number=>x!==null);
     if(vals.length<3||vals.length<(hi-lo+1)*.7)continue;
     const edge=Math.min(3,Math.floor(vals.length/2));
     const median=(values:number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
     if(Math.abs(median(vals.slice(-edge))-median(vals.slice(0,edge)))<=4&&vals.every(x=>Math.abs(x-vals[0])<=15))rest.add(i);
    }
   }
   restStart=null;
  };
  for(let i=0;i<g.length;i++){
   const v=g[i].speed;
   if(v!==null&&v>=0&&v<=.5){if(restStart===null)restStart=i;}
   else if(restStart!==null)finishRest(i-1);
  }
  if(restStart!==null)finishRest(g.length-1);
  const lift=Array<boolean>(g.length-1).fill(false),falling=Array<boolean>(g.length-1).fill(false);
  let left=0,right=0;
  for(let i=0;i<g.length-1;i++){
   const p=g[i],q=g[i+1],mid=(p.t+q.t)/2;
   // Estimate local vertical trend over ±12 s, using small endpoint medians
   // to resist individual GPS altitude spikes. No windows cross a gap.
   while(left<i&&g[left].t<mid-12000)left++;
   while(right+1<g.length&&g[right+1].t<=mid+12000)right++;
   const valid=g.slice(left,right+1).filter(x=>x.altitude!==null);
   let rise=false,fall=false;
   if(valid.length>=5){
    const first=valid[0],last=valid.at(-1)!,span=last.t-first.t;
    const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
    const edge=Math.min(3,Math.floor(valid.length/2));
    const delta=median(valid.slice(-edge).map(x=>x.altitude!))-median(valid.slice(0,edge).map(x=>x.altitude!));
    rise=span>=10000&&delta>=8;
    fall=span>=15000&&delta<=-20&&-delta/(span/1000)>=.65;
   }
   lift[i]=p.altitude!==null&&q.altitude!==null&&rise&&(!rest.has(i)||q.altitude>p.altitude);
   falling[i]=p.altitude!==null&&q.altitude!==null&&fall;
  }
  extendLiftIntervals(g,lift);
  const gradual=gradualDescent(g,lift);
  let skiAnchor:SkiRun|null=null;
  let connectorStart:number|null=null;
  const addSki=(start:number,end:number)=>{
   a.skiMs+=end-start;
   const previous=a.skiIntervals.at(-1);
   if(previous?.end===start)previous.end=end;
   else a.skiIntervals.push({start,end});
  };
  for(let i=0;i<g.length-1;i++){
   const p=g[i],q=g[i+1],dt=q.t-p.t,mid=(p.t+q.t)/2;
   while(runIndex<runs.length&&runs[runIndex].endMs<=mid)runIndex++;
   const run=runs[runIndex],inRun=!!run&&run.startMs<=mid&&run.endMs>=mid;
   const speed=p.speed!==null&&q.speed!==null?(p.speed+q.speed)/2:null;
   const withinRun=inRun&&p.t>=run.startMs&&q.t<=run.endMs;
   // Classification-only support from moderately accurate GPS. Never put this
   // speed into the performance statistics, and require independent descent.
   const supportingP=p.speed??p.weakSpeed??null,supportingQ=q.speed??q.weakSpeed??null;
   const supported=withinRun&&speed===null&&falling[i]&&supportingP!==null&&supportingQ!==null&&
      (supportingP+supportingQ)/2>=2.5&&Math.min(supportingP,supportingQ)>.5;
   if(!lift[i]&&!rest.has(i)&&(supported||speed!==null&&(speed>=2.5&&(inRun||falling[i])||speed>=1.2&&gradual[i]&&
      p.altitude!==null&&q.altitude!==null&&q.altitude-p.altitude<=2))){
    if(withinRun&&skiAnchor===run&&connectorStart!==null&&p.t-connectorStart<=MAX_SKI_CONNECTOR_MS){
     addSki(connectorStart,p.t);
    }
    addSki(p.t,q.t);
    skiAnchor=withinRun?run:null;
    connectorStart=null;
    continue;
   }
   if(!lift[i]&&!rest.has(i)&&withinRun&&skiAnchor===run&&
      p.speed!==null&&q.speed!==null&&Math.min(p.speed,q.speed)>.5){
    connectorStart??=p.t;
    if(q.t-connectorStart<=MAX_SKI_CONNECTOR_MS)continue;
   }
   skiAnchor=null;
   connectorStart=null;
   if(lift[i]){
    a.liftMs+=dt;
    const previous=a.liftIntervals.at(-1);
    if(previous?.end===p.t)previous.end=q.t;
    else a.liftIntervals.push({start:p.t,end:q.t});
   }else if(speed!==null&&rest.has(i)){
    a.stillMs+=dt;
    const previous=a.stillIntervals.at(-1);
    if(previous?.end===p.t)previous.end=q.t;
    else a.stillIntervals.push({start:p.t,end:q.t});
   }
  }
 }
 a.unknownMs=Math.max(0,total-a.skiMs-a.liftMs-a.stillMs);
 return a;
}
