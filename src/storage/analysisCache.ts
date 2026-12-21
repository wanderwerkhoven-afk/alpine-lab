import {collapseStationaryRoute} from '../visualization/stationaryRoute.ts';
import type {Analysis,RoutePoint} from '../analytics/session.ts';
import type {Session} from '../sensors/types.ts';

// Bump whenever analytics semantics or the cached data shape change.
export const ANALYSIS_CACHE_VERSION=27;
export type SessionSummary=Pick<Analysis,'distanceM'|'descentM'|'speedMax'|'gMax'|'elapsedMs'|'activity'>&{route:RoutePoint[];runCount:number|null;turnCount:number|null};
export type CacheRecord<T>={id:string;version:number;signature:string;sampleCount:number;value:T};
export function cacheable(session:Session){return session.status==='stopped'||session.status==='interrupted';}
export function cacheSignature(s:Session){return JSON.stringify([s.id,s.startedAt,s.endedAt,s.status,!!s.pocket,s.gpsEnabled,s.motionEnabled]);}
export function matchesCache<T>(record:CacheRecord<T>|undefined,session:Session):record is CacheRecord<T>{
 return !!record&&cacheable(session)&&record.id===session.id&&record.version===ANALYSIS_CACHE_VERSION&&record.signature===cacheSignature(session);
}
export function cacheRecord<T>(session:Session,sampleCount:number,value:T):CacheRecord<T>{
 return {id:session.id,version:ANALYSIS_CACHE_VERSION,signature:cacheSignature(session),sampleCount,value};
}
// Keep the endpoints, significant extrema, and each interruption in a thumbnail.
// No invented points; detail analysis retains the full route.
export function thumbnailRoute(points:readonly RoutePoint[],limit=600):RoutePoint[]{
 if(points.length<=limit)return points.map(p=>({...p}));
 const step=Math.max(1,Math.ceil(points.length/Math.max(1,limit/6)));
 const output:RoutePoint[]=[];
 let start=0;
 while(start<points.length){
  let end=start+1;
  while(end<points.length&&end-start<step&&!points[end].breakBefore)end++;
  let minLat=start,maxLat=start,minLon=start,maxLon=start;
  for(let i=start+1;i<end;i++){
   if(points[i].lat<points[minLat].lat)minLat=i;
   if(points[i].lat>points[maxLat].lat)maxLat=i;
   if(points[i].lon<points[minLon].lon)minLon=i;
   if(points[i].lon>points[maxLon].lon)maxLon=i;
  }
  for(const i of [...new Set([start,end-1,minLat,maxLat,minLon,maxLon])].sort((a,b)=>a-b))output.push({...points[i]});
  start=end;
 }
 return output;
}
export function summarizeAnalysis(a:Analysis):SessionSummary{
 return {distanceM:a.distanceM,descentM:a.descentM,speedMax:a.speedMax,gMax:a.gMax,elapsedMs:a.elapsedMs,activity:{...a.activity},route:thumbnailRoute(collapseStationaryRoute(a.route,a.activity.stillIntervals,a.pauseIntervals).points),runCount:a.runAnalysis.count,turnCount:a.imuTurns.available?a.imuTurns.turns.length:null};
}
