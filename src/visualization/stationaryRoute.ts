import type {RoutePoint} from '../analytics/session.ts';
import type {LiftInterval} from '../analytics/activity.ts';
export type StopMarker={lat:number;lon:number;start:number;end:number};
const MIN_STOP_MS=5000,MAX_RADIUS_M=30,MAX_EDGE_GAP_MS=5000;
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b),mid=Math.floor(s.length/2);return s.length%2?s[mid]:(s[mid-1]+s[mid])/2};
/** Display only: collapse a confirmed, geographically compact stop. Never
 * join a recording break, a long missing GPS edge, or an unconfirmed interval. */
export function collapseStationaryRoute(points:readonly RoutePoint[],intervals:readonly LiftInterval[]=[]):{points:RoutePoint[];markers:StopMarker[]}{
 const display:RoutePoint[]=[],markers:StopMarker[]=[];let cursor=0;
 for(const {start,end} of intervals){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<MIN_STOP_MS)continue;
  while(cursor<points.length&&(points[cursor].elapsedMs??-Infinity)<start)display.push(points[cursor++]);
  if(points[cursor]?.elapsedMs!==start)continue;
  let last=cursor;
  while(last+1<points.length&&(points[last+1].elapsedMs??Infinity)<=end)last++;
  if(points[last]?.elapsedMs!==end||last-cursor<2)continue;
  const cluster=points.slice(cursor,last+1);
  if(cluster.some((p,i)=>!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||(i>0&&(p.breakBefore||p.estimatedBefore||p.liftGapCandidate||p.elapsedMs!<=cluster[i-1].elapsedMs!||p.elapsedMs!-cluster[i-1].elapsedMs!>MAX_EDGE_GAP_MS))))continue;
  const lat=median(cluster.map(p=>p.lat)),lon=median(cluster.map(p=>p.lon)),lonScale=111195*Math.cos(lat*Math.PI/180);
  if(cluster.some(p=>Math.hypot((p.lat-lat)*111195,(p.lon-lon)*lonScale)>MAX_RADIUS_M))continue;
  // Preserve the actual incoming edge label and the outgoing edge on the
  // next measured point. The marker contains the full duration separately.
  display.push({...cluster[0],lat,lon,stationary:true});
  markers.push({lat,lon,start,end});
  cursor=last+1;
 }
 while(cursor<points.length)display.push(points[cursor++]);
 return {points:display,markers};
}
export function stopDuration(ms:number){
 const s=Math.floor(Math.max(0,ms)/1000),h=Math.floor(s/3600),m=Math.floor(s/60)%60;
 return (h?h+'u ':'')+(m||h?m+'m ':'')+s%60+'s';
}
