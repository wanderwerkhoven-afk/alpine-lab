import type {Position} from '../sensors/types.ts';
import type {ImuPoint} from './imuTurns.ts';
import type {ActivityDuration,LiftInterval} from './activity.ts';

export type CableFix={position:Position;breakBefore:boolean};
const overlap=(a:LiftInterval,b:LiftInterval)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
const median=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const rms=(xs:number[])=>Math.sqrt(xs.reduce((n,x)=>n+x*x,0)/xs.length);
const reliable=(p:Position)=>Number.isFinite(p.accuracyM)&&p.accuracyM>=0&&p.accuracyM<=60&&p.altitudeAccuracyM!==null&&Number.isFinite(p.altitudeAccuracyM)&&p.altitudeAccuracyM>=0&&p.altitudeAccuracyM<=20&&p.altitudeM!==null&&Number.isFinite(p.altitudeM);
const WIDTH=10000;
// Fresh but inaccurate GPS contributes only cruise-speed evidence, not position
// or altitude. The quiet IMU must be continuously observed throughout.
export function detectValleyCables(fixes:readonly CableFix[],imu:readonly ImuPoint[],elapsedMs:number,ascentAnchors:readonly LiftInterval[]=[]):LiftInterval[]{
 const out:LiftInterval[]=[];let gi=0,mi=0;let group:CableFix[][]=[];
 const finish=()=>{
  const g=group.flat();group=[];if(g.length<45)return;
  const start=g[0].position.elapsedMs,end=g.at(-1)!.position.elapsedMs;
  if(end-start<45000||g.some((p,i)=>i>0&&(p.breakBefore||p.position.elapsedMs-g[i-1].position.elapsedMs>2500)))return;
  const ps=g.map(x=>x.position);
  const anchors=ps.filter(reliable);
  if(anchors.length<20)return;
  const early=anchors.filter(p=>p.elapsedMs-start<=45000),late=anchors.filter(p=>end-p.elapsedMs<=60000);
  if(early.length<5||late.length<5)return;
  const center=(p:Position[])=>({lat:median(p.map(x=>x.latitude)),lon:median(p.map(x=>x.longitude)),z:median(p.map(x=>x.altitudeM!)),t:median(p.map(x=>x.elapsedMs))});
  const a=center(early.slice(0,7)),b=center(late.slice(-7)),scale=111195*Math.cos(a.lat*Math.PI/180);
  const dx=(b.lon-a.lon)*scale,dy=(b.lat-a.lat)*111195,span=Math.hypot(dx,dy);
  if(span<150||span/((b.t-a.t)/1000)<1.2||span/((b.t-a.t)/1000)>15)return;
  // Check coarse spatial alignment and progress only on quality-limited anchors.
  const projected=anchors.map(p=>{const x=(p.longitude-a.lon)*scale,y=(p.latitude-a.lat)*111195;return {along:(x*dx+y*dy)/span,cross:Math.abs(x*dy-y*dx)/span};});
  const sortedCross=projected.map(p=>p.cross).sort((a,b)=>a-b);
  if(sortedCross[Math.floor(sortedCross.length*.8)]>65)return;
  // Median block anchors suppress GPS jitter, while big reversals veto skiing/roads.
  let previous=-Infinity;
  for(let i=0;i<projected.length;i+=10){const along=median(projected.slice(i,i+10).map(p=>p.along));if(along<previous-65)return;previous=Math.max(previous,along);}
  // A cable across a valley has a substantial descent and a subsequent rise.
  // Never infer that a straight downhill ski traverse is a lift.
  const altitude=anchors.map(p=>p.altitudeM!);
  let min=Infinity,at=-1;
  for(let i=3;i<altitude.length-3;i++){const z=median(altitude.slice(i-3,i+4));if(z<min){min=z;at=i;}}
  const valley=end-start>=90000&&span>=500&&span/((b.t-a.t)/1000)>=2&&at>=7&&anchors.length-at>=8&&a.z-min>=35&&b.z-min>=35;
  // Extend an ordinary uphill transport only from independently classified
  // ascent anchors; a quiet straight downhill traverse alone cannot qualify.
  const ascent=b.z-a.z>=35&&ascentAnchors.reduce((n,x)=>n+overlap(x,{start,end}),0)>=Math.max(15000,(end-start)*.35);
  if(!valley&&!ascent)return;
  out.push({start,end});
 };
 for(let start=0;start+WIDTH<=elapsedMs;start+=WIDTH){
  const end=start+WIDTH;
  while(gi<fixes.length&&fixes[gi].position.elapsedMs<start)gi++;
  while(mi<imu.length&&imu[mi].t<start)mi++;
  let gj=gi,mj=mi;
  while(gj<fixes.length&&fixes[gj].position.elapsedMs<end)gj++;
  while(mj<imu.length&&imu[mj].t<end)mj++;
  const g=fixes.slice(gi,gj),m=imu.slice(mi,mj),v=g.map(p=>p.position.speedMps).filter((x):x is number=>x!==null&&Number.isFinite(x));
  const usable=g.length>=8&&v.length>=8&&g[0].position.elapsedMs-start<=1800&&end-g.at(-1)!.position.elapsedMs<=1800&&
   !g.some((p,i)=>i>0&&(p.breakBefore||p.position.elapsedMs-g[i-1].position.elapsedMs>2500))&&
   m.length>=140&&m[0].t-start<=500&&end-m.at(-1)!.t<=500&&
   !m.some((p,i)=>i>0&&(p.t-m[i-1].t>500||p.t<=m[i-1].t))&&m.every(p=>[p.yaw,p.horizontal,p.meanG??p.g].every(Number.isFinite));
  if(!usable){finish();continue;}
  const nearAscent=ascentAnchors.some(a=>a.start<=end+20000&&a.end>=start-20000);
  const speed=median(v),mad=median(v.map(x=>Math.abs(x-speed))),dev=m.map(p=>Math.abs((p.meanG??p.g)-1)).sort((a,b)=>a-b);
  if(speed<(nearAscent?1.5:2.5)||speed>14||mad>1.8||v.filter(x=>x>=(nearAscent?1.2:2)&&x<=16).length<v.length*.85||
    rms(m.map(p=>p.yaw))>15||rms(m.map(p=>p.horizontal))>1.1||dev[Math.floor(dev.length*.9)]>.12){finish();continue;}
  const previous=group.at(-1)?.at(-1);
  if(previous&&(g[0].breakBefore||g[0].position.elapsedMs-previous.position.elapsedMs>2500))finish();
  group.push(g);
 }
 finish();return out;
}
const merge=(ranges:LiftInterval[])=>{const out:LiftInterval[]=[];for(const x of ranges.sort((a,b)=>a.start-b.start)){const p=out.at(-1);if(p&&x.start<=p.end)p.end=Math.max(p.end,x.end);else out.push({...x});}return out;};
function subtract(ranges:LiftInterval[],cuts:LiftInterval[]){
 return ranges.flatMap(r=>{let xs=[r];for(const c of cuts)xs=xs.flatMap(x=>!overlap(x,c)?[x]:[...(x.start<c.start?[{start:x.start,end:c.start}]:[]),...(x.end>c.end?[{start:c.end,end:x.end}]:[])]);return xs;});
}
export function applyValleyCables(a:ActivityDuration,cables:LiftInterval[],elapsedMs:number):ActivityDuration{
 if(!cables.length)return a;
 const liftIntervals=merge([...a.liftIntervals,...cables]),skiIntervals=subtract(a.skiIntervals,cables),stillIntervals=subtract(a.stillIntervals,cables);
 const duration=(xs:LiftInterval[])=>xs.reduce((n,x)=>n+x.end-x.start,0);
 const liftMs=duration(liftIntervals),skiMs=duration(skiIntervals),stillMs=duration(stillIntervals);
 return {liftIntervals,skiIntervals,stillIntervals,liftMs,skiMs,stillMs,unknownMs:Math.max(0,elapsedMs-liftMs-skiMs-stillMs)};
}
