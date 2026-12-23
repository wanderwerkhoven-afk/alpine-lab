import {confirmedLiftJoins} from './liftContinuity.ts';
import {collapseLiftStationZones} from './liftStations.ts';
import type {RoutePoint} from '../analytics/session.ts';
import type {LiftInterval} from '../analytics/activity.ts';
export type StopMarker={lat:number;lon:number;start:number;end:number;durationMs?:number;kind?:'pause'|'station'};
const MIN_STOP_MS=5000,MAX_RADIUS_M=30,MAX_EDGE_GAP_MS=5000;
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b),mid=Math.floor(s.length/2);return s.length%2?s[mid]:(s[mid-1]+s[mid])/2};
const distance=(a:Pick<RoutePoint,'lat'|'lon'>,b:Pick<RoutePoint,'lat'|'lon'>)=>Math.hypot((a.lat-b.lat)*111195,(a.lon-b.lon)*111195*Math.cos(a.lat*Math.PI/180));
const center=(p:readonly RoutePoint[])=>({lat:median(p.map(p=>p.lat)),lon:median(p.map(p=>p.lon))});
const connected=(a:RoutePoint,b:RoutePoint)=>!b.breakBefore&&!b.estimatedBefore&&!b.liftGapCandidate&&Number.isFinite(a.elapsedMs)&&Number.isFinite(b.elapsedMs)&&b.elapsedMs!>a.elapsedMs!&&b.elapsedMs!-a.elapsedMs!<=MAX_EDGE_GAP_MS;
const accuracy=(p:RoutePoint)=>Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!>0&&p.gpsAccuracyM!<=15;
const slow=(p:RoutePoint,limit:number)=>p.reportedSpeedMps===null||(Number.isFinite(p.reportedSpeedMps)&&p.reportedSpeedMps!>=0&&p.reportedSpeedMps!<=limit);

/** Remove local loops in uncertain GPS geometry only. Do not infer a stop,
 * change activity durations or bridge interruptions. Edge activity belongs
 * to its ending point, so include the incoming ski endpoint in the cluster. */
function collapseUncertainLoops(points:readonly RoutePoint[]):RoutePoint[]{
 const out:RoutePoint[]=[];
 for(let i=0;i<points.length;){
  const first=points[i];
  if(first.activity!=='ski'||first.stationary||i+1>=points.length||points[i+1].activity){out.push(first);i++;continue;}
  let end=i+1;
  while(end<points.length&&!points[end].activity&&!points[end].stationary&&connected(points[end-1],points[end])&&points[end].elapsedMs!-first.elapsedMs!<=45000)end++;
  const next=points[end],cluster=points.slice(i,end);
  if(!next||next.activity!=='ski'||next.stationary||!connected(cluster.at(-1)!,next)||cluster.length<5||cluster.at(-1)!.elapsedMs!-first.elapsedMs!<MIN_STOP_MS||
   cluster.some(p=>!accuracy(p))||cluster.slice(1).some(p=>!slow(p,1.5))||
   cluster.slice(1).filter(p=>p.strongMotion).length>=(cluster.length-1)*.3){
   out.push(first);i++;continue;
  }
  const uncertainty=median(cluster.map(p=>p.gpsAccuracyM!)),c=center(cluster);
  const net=distance(first,cluster.at(-1)!);
  const path=cluster.slice(1).reduce((sum,p,j)=>sum+distance(cluster[j],p),0);
  // A compact detour must be smaller than the uncertainty envelope and
  // substantially longer than net progress. A slow but purposeful traverse
  // remains intact; repeated real runs are never matched spatially.
  if(cluster.some(p=>distance(c,p)>Math.min(10,uncertainty*1.25))||net>uncertainty*1.25||path<Math.max(4,net*1.5)){
   out.push(first);i++;continue;
  }
  out.push({...first,...c});
  i=end;
 }
 return out;
}

type ManualPause=LiftInterval&{open?:boolean};
/** A manual pause is a single place visit, not a series of independent
 * stationary samples. Compress only the local arrival/departure zone;
 * keep the recording discontinuity at the pause and all real approaches. */
function pauseZones(points:readonly RoutePoint[],pauses:readonly ManualPause[]){
 const display:RoutePoint[]=[],markers:StopMarker[]=[];let cursor=0;
 for(const pause of pauses){
  if(pause.open||pause.end-pause.start<60000)continue;
  let before=-1;
  for(let i=cursor;i<points.length&&points[i].elapsedMs!==undefined&&points[i].elapsedMs!<=pause.start;i++)before=i;
  const after=points.findIndex(p=>p.elapsedMs!==undefined&&p.elapsedMs>=pause.end);
  if(before<cursor||after<=before||pause.start-points[before].elapsedMs!>15000||points[after].elapsedMs!-pause.end>15000)continue;
  const a=points[before],b=points[after];
  const reliable=(p:RoutePoint)=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!>0&&p.gpsAccuracyM!<=30;
  if(!reliable(a)||!reliable(b)||distance(a,b)>35||a.activity==='lift'||b.activity==='lift'||!slow(a,2.2)||!slow(b,2.2))continue;
  // Use the last recorded position before pausing as the anchor; a resumed
  // indoor GPS fix may be much less reliable. Do not locate a hut by guess.
  const c={lat:a.lat,lon:a.lon};
  const nearby=(p:RoutePoint)=>reliable(p)&&distance(c,p)<=35&&p.activity!=='lift'&&slow(p,2.2);
  if(points.slice(before+1,after).some(p=>!nearby(p)||p.activity==='ski'))continue;
  let first=before,last=after;
  while(first>cursor&&pause.start-points[first-1].elapsedMs!<=90000&&connected(points[first-1],points[first])&&nearby(points[first-1])&&
    (points[first-1].activity!=='ski'||slow(points[first-1],1.5)))first--;
  // The first resumed fix is often poor; subsequent accepted fixes may
  // arrive only milliseconds apart. Keep true post-resume gaps separate.
  while(last+1<points.length&&points[last+1].elapsedMs!-pause.end<=180000&&connected(points[last],points[last+1])&&nearby(points[last+1])&&points[last+1].activity!=='ski')last++;
  // Only merge at the actual pause. Incoming and outgoing anchors share
  // a location but are explicitly separated; no line spans the pause.
  while(cursor<first)display.push(points[cursor++]);
  display.push({...points[first],...c,stationary:true});
  display.push({...points[last],...c,stationary:true,breakBefore:true,estimatedBefore:undefined,liftGapCandidate:undefined,activity:undefined});
  markers.push({...c,start:pause.start,end:pause.end,durationMs:pause.end-pause.start,kind:'pause'});
  cursor=last+1;
 }
 while(cursor<points.length)display.push(points[cursor++]);
 return {points:display,markers};
}

type StopGroup={first:number;last:number;start:number;end:number;durationMs:number;confirmed:RoutePoint[]};
/** Group temporally adjacent confirmed stops BEFORE simplifying the geometry.
 * The between-stop time is not included in the measured stop duration. */
function stopGroups(points:readonly RoutePoint[],intervals:readonly LiftInterval[]):StopGroup[]{
 const byTime=new Map(points.map((p,i)=>[p.elapsedMs,i]));
 const groups:StopGroup[]=[];
 for(const {start,end} of intervals){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<MIN_STOP_MS)continue;
  const first=byTime.get(start),last=byTime.get(end);
  if(first===undefined||last===undefined||last-first<2)continue;
  const confirmed=points.slice(first,last+1),c=center(confirmed);
  if(confirmed.some((p,i)=>p.stationary||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||(i>0&&!connected(confirmed[i-1],p))||distance(c,p)>MAX_RADIUS_M))continue;
  const prev=groups.at(-1);
  if(prev&&first>prev.last&&start-prev.end<=30000){
   const joined=[...prev.confirmed,...confirmed],anchor=center(joined);
   const bridge=points.slice(prev.last+1,first+1);
   // No chaining across distant locations, actual skiing/lift travel or
   // missing records. The whole cluster must stay inside one local zone.
   if(distance(center(prev.confirmed),c)<=10&&joined.every(p=>distance(anchor,p)<=12)&&
     bridge.every((p,i)=>connected(points[prev.last+i],p)&&p.activity!=='lift'&&accuracy(p)&&slow(p,1.5)&&distance(anchor,p)<=12)&&
     bridge.filter(p=>p.strongMotion).length<Math.max(1,bridge.length*.3)){
    prev.last=last;prev.end=end;prev.durationMs+=end-start;prev.confirmed=joined;continue;
   }
  }
  groups.push({first,last,start,end,durationMs:end-start,confirmed});
 }
 return groups;
}

/** Display only: one anchor for one local stop zone, including low-speed
 * approach/departure jitter. Never bridge recording gaps or lift travel. */
export function collapseStationaryRoute(rawPoints:readonly RoutePoint[],intervals:readonly LiftInterval[]=[],pauses:readonly ManualPause[]=[]):{points:RoutePoint[];markers:StopMarker[]}{
 const paused=pauseZones(rawPoints,pauses);
 const stations=collapseLiftStationZones(paused.points);
 const points=stations.points,markers:StopMarker[]=[...paused.markers,...stations.markers];
 const display:RoutePoint[]=[];let cursor=0;
 const groups=stopGroups(points,intervals);
 for(let k=0;k<groups.length;k++){
  const group=groups[k],c=center(group.confirmed);
  if(group.first<cursor)continue;
  while(cursor<group.first)display.push(points[cursor++]);
  let first=group.first,last=group.last;
  const nextStop=groups[k+1]?.first??points.length;
  const local=(p:RoutePoint,approach:boolean)=>{
   if(p.stationary||p.activity==='lift'||!accuracy(p))return false;
   const d=distance(c,p),r=Math.min(16,3.5*p.gpsAccuracyM!);
   // The final few fixes of a ski approach can already be within positional
   // uncertainty even while the delayed GNSS speed is still nonzero.
   return d<=r&&(slow(p,2.2)&&(!p.strongMotion||slow(p,1.5))||
     approach&&d<=p.gpsAccuracyM!&&slow(p,3.5)&&!p.strongMotion);
  };
  // Broader cleanup only in a ski context, never in the lift queue or
  // at an arbitrary unclassified stop. Keep the whole raw interval intact.
  let lo=first,hi=last;
  while(lo>0&&group.start-points[lo-1].elapsedMs!<=15000&&connected(points[lo-1],points[lo])&&local(points[lo-1],true))lo--;
  while(hi+1<points.length-1&&hi+1<nextStop&&points[hi+1].elapsedMs!-group.end<=45000&&connected(points[hi],points[hi+1])&&local(points[hi+1],false))hi++;
  const skiContext=lo>0&&points[lo-1].activity==='ski'&&points[hi+1]?.activity==='ski'&&connected(points[hi],points[hi+1]);
  // Where no ski context exists, only absorb nearby unclassified drift.
  const eligible=(p:RoutePoint)=>!p.stationary&&!p.activity&&accuracy(p)&&slow(p,1)&&!p.strongMotion&&distance(c,p)<=Math.min(10,p.gpsAccuracyM!*1.15);
  while(display.length&&first>0){
   const p=display.at(-1)!;
   if(p.stationary||p.elapsedMs!==points[first-1].elapsedMs||!connected(p,points[first])||
     !(skiContext?first>lo:group.start-p.elapsedMs!<=10000&&eligible(p)))break;
   display.pop();first--;
  }
  while(last+1<nextStop&&last+1<points.length&&connected(points[last],points[last+1])&&
    (skiContext?last<hi:points[last+1].elapsedMs!-group.end<=30000&&eligible(points[last+1])))last++;
  const anchor={...points[first],...c,stationary:true};
  // This is a geometric connection, not extra classified ski time.
  if(skiContext&&display.at(-1)?.activity==='ski'&&points[last+1]?.activity==='ski')anchor.activity='ski';
  display.push(anchor);
  markers.push({...c,start:group.start,end:group.end,durationMs:group.durationMs});
  cursor=last+1;
 }
 while(cursor<points.length)display.push(points[cursor++]);
 // Background reconstruction needs the original observed positions on both
 // sides of the break, even if a station or stop cluster absorbed them.
 const simplified=collapseUncertainLoops(display);
 const anchors=new Map<number,RoutePoint>();
 const joinTimes=new Set(confirmedLiftJoins(rawPoints).flatMap(j=>[j.start,j.end]));
 for(const p of rawPoints)if(p.elapsedMs!==undefined&&joinTimes.has(p.elapsedMs))anchors.set(p.elapsedMs,p);
 for(let i=1;i<rawPoints.length;i++){
  const p=rawPoints[i],prev=rawPoints[i-1];
  const from=p.backgroundLiftFromMs??p.mapLiftGapFromMs;
  if(from!==undefined&&from===prev.elapsedMs&&p.elapsedMs!==undefined){
   anchors.set(from,prev);anchors.set(p.elapsedMs,p);
  }
 }
 if(anchors.size){
  const keep=simplified.filter(p=>p.elapsedMs===undefined||!anchors.has(p.elapsedMs));
  keep.push(...anchors.values());keep.sort((a,b)=>(a.elapsedMs??0)-(b.elapsedMs??0));
  return {points:keep,markers:withoutInLiftStops(markers.sort((a,b)=>a.start-b.start),rawPoints)};
 }
 return {points:simplified,markers:withoutInLiftStops(markers.sort((a,b)=>a.start-b.start),rawPoints)};
}
/** A stillness interval during the same confirmed cable ride is not a
 * skier's stop. Require lift motion on both sides and local aligned
 * progress; never suppress a manual pause, station or a nearby ski stop. */
export function withoutInLiftStops(markers:readonly StopMarker[],points:readonly RoutePoint[],rides:readonly {rideStart?:number;rideEnd?:number}[]=[]):StopMarker[]{
 const time=(p:RoutePoint)=>p.elapsedMs??NaN;
 const confirmed=(p:RoutePoint)=>p.activity==='lift'&&!p.breakBefore;
 const joins=confirmedLiftJoins(points);
 const spans=rides.flatMap(r=>r.rideStart!==undefined&&r.rideEnd!==undefined?[{start:r.rideStart,end:r.rideEnd}]:[]).sort((a,b)=>a.start-b.start);
 const continuous:{start:number;end:number}[]=[];
 for(const span of spans){const previous=continuous.at(-1);if(previous&&span.start<=previous.end)previous.end=Math.max(previous.end,span.end);else continuous.push({...span});}
 return markers.filter(marker=>{
  if(marker.kind)return true;
  if(joins.some(j=>marker.start>=j.start&&marker.end<=j.end))return false;
  if(continuous.some(r=>marker.start>r.start&&marker.end<r.end))return false;
  const before=points.filter(p=>time(p)>=marker.start-60000&&time(p)<=marker.start&&confirmed(p));
  const after=points.filter(p=>time(p)>=marker.end&&time(p)<=marker.end+60000&&confirmed(p));
  if(before.length<3||after.length<3||marker.end-marker.start>180000)return true;
  const a=before[0],b=before.at(-1)!,c=after[0],d=after.at(-1)!;
  if(marker.start-time(b)>20000||time(c)-marker.end>20000||
     points.some(p=>time(p)>time(a)&&time(p)<=time(d)&&(p.activity==='ski'||p.breakBefore)))return true;
  const scale=111195*Math.cos(a.lat*Math.PI/180);
  const v=(p:{lat:number;lon:number},q:{lat:number;lon:number})=>[(q.lon-p.lon)*scale,(q.lat-p.lat)*111195];
  const [dx,dy]=v(a,d),len=Math.hypot(dx,dy);
  if(len<50)return true;
  const [ax,ay]=v(a,b),[bx,by]=v(c,d);
  const aligned=(x:number,y:number)=>Math.hypot(x,y)>=15&&(x*dx+y*dy)/(Math.hypot(x,y)*len)>=.85;
  if(!aligned(ax,ay)||!aligned(bx,by))return true;
  const [mx,my]=v(a,marker),along=(mx*dx+my*dy)/len;
  return along<10||along>len-10||Math.abs(mx*dy-my*dx)/len>35||
    points.some(p=>time(p)>=time(a)&&time(p)<=time(d)&&Math.abs(v(a,p)[0]*dy-v(a,p)[1]*dx)/len>65);
 });
}

export function stopDuration(ms:number){
 const s=Math.floor(Math.max(0,ms)/1000),h=Math.floor(s/3600),m=Math.floor(s/60)%60;
 return (h?h+'u ':'')+(m||h?m+'m ':'')+s%60+'s';
}
