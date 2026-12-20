import type {RoutePoint} from '../analytics/session.ts';
import type {LiftInterval} from '../analytics/activity.ts';
export type StopMarker={lat:number;lon:number;start:number;end:number};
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

/** Display only: collapse a confirmed, geographically compact stop. Extend
 * its visual anchor over nearby slow/missing-speed fixes, but retain the
 * original confirmed marker duration. Never join a recording break. */
export function collapseStationaryRoute(points:readonly RoutePoint[],intervals:readonly LiftInterval[]=[]):{points:RoutePoint[];markers:StopMarker[]}{
 const display:RoutePoint[]=[],markers:StopMarker[]=[];let cursor=0;
 for(let k=0;k<intervals.length;k++){
  const {start,end}=intervals[k];
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<MIN_STOP_MS)continue;
  while(cursor<points.length&&(points[cursor].elapsedMs??-Infinity)<start)display.push(points[cursor++]);
  if(points[cursor]?.elapsedMs!==start)continue;
  let last=cursor;
  while(last+1<points.length&&(points[last+1].elapsedMs??Infinity)<=end)last++;
  if(points[last]?.elapsedMs!==end||last-cursor<2)continue;
  const cluster=points.slice(cursor,last+1);
  if(cluster.some((p,i)=>!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||(i>0&&!connected(cluster[i-1],p))))continue;
  const c=center(cluster);
  if(cluster.some(p=>distance(c,p)>MAX_RADIUS_M))continue;
  const eligible=(p:RoutePoint)=>!p.activity&&accuracy(p)&&slow(p,1)&&!p.strongMotion&&distance(c,p)<=Math.min(10,p.gpsAccuracyM!*1.15);
  // Keep the marker at the robust measured stop center. Do not absorb real
  // relocation, a subsequent confirmed stop, or an adjacent ski/lift edge.
  let first=cluster[0];
  while(display.length){
   const p=display.at(-1)!;
   if(p.stationary||start-p.elapsedMs!>10000||!connected(p,first)||!eligible(p))break;
   first=display.pop()!;
  }
  while(last+1<points.length){
   const p=points[last+1];
   if(p.elapsedMs!>= (intervals[k+1]?.start??Infinity)||p.elapsedMs!-end>30000||!connected(points[last],p)||!eligible(p))break;
   last++;
  }
  display.push({...first,...c,stationary:true});
  markers.push({...c,start,end});
  cursor=last+1;
 }
 while(cursor<points.length)display.push(points[cursor++]);
 return {points:collapseUncertainLoops(display),markers};
}
export function stopDuration(ms:number){
 const s=Math.floor(Math.max(0,ms)/1000),h=Math.floor(s/3600),m=Math.floor(s/60)%60;
 return (h?h+'u ':'')+(m||h?m+'m ':'')+s%60+'s';
}
