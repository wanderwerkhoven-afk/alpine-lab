import type {RoutePoint} from '../analytics/session.ts';
import type {ImuTurn} from '../analytics/imuTurns.ts';

type Coordinate=Pick<RoutePoint,'lat'|'lon'>;
export type TurnFocus={number:number;direction:ImuTurn['direction'];center:Coordinate;path:Coordinate[];context:RoutePoint[]};
const time=(p:RoutePoint)=>p.elapsedMs??NaN;
const valid=(p:RoutePoint)=>Number.isFinite(time(p))&&Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180&&Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!>=0&&p.gpsAccuracyM!<=30&&p.activity!=='lift'&&!p.stationary;
const edge=(a:RoutePoint,b:RoutePoint)=>valid(a)&&valid(b)&&!b.breakBefore&&!b.estimatedBefore&&!b.liftGapCandidate&&time(b)>time(a)&&time(b)-time(a)<=2500;
const at=(a:RoutePoint,b:RoutePoint,t:number):Coordinate=>{
 const f=(t-time(a))/(time(b)-time(a));
 return {lat:a.lat+(b.lat-a.lat)*f,lon:a.lon+(b.lon-a.lon)*f};
};
/** Locate an IMU turn using the local GPS time axis, never a remote nearest
 * point, a lift, or a segment across a recording discontinuity. */
export function turnMapFocus(route:readonly RoutePoint[],turn:Pick<ImuTurn,'startMs'|'endMs'|'direction'>,number:number):TurnFocus|null{
 const start=turn.startMs,end=turn.endMs,mid=(start+end)/2;
 if(!Number.isFinite(mid)||end<=start)return null;
 let index=-1,center:Coordinate|undefined,best=Infinity;
 for(let i=0;i<route.length;i++){
  const p=route[i],t=time(p);
  if(!valid(p)||t<start-2500||t>end+2500)continue;
  const next=route[i+1];
  if(next&&edge(p,next)&&t<=mid&&time(next)>=mid){center=at(p,next,mid);index=i;break;}
  if(t>=start&&t<=end&&Math.abs(t-mid)<=1500&&Math.abs(t-mid)<best){
   center={lat:p.lat,lon:p.lon};index=i;best=Math.abs(t-mid);
  }
 }
 if(!center||index<0)return null;
 // Only one continuous local GPS fragment is eligible for highlighting.
 let first=index,last=index;
 while(first>0&&time(route[first-1])>=start-10000&&edge(route[first-1],route[first]))first--;
 while(last+1<route.length&&time(route[last+1])<=end+10000&&edge(route[last],route[last+1]))last++;
 const context=route.slice(first,last+1);
 const path:Coordinate[]=[];
 for(let i=first;i<last;i++){
  const a=route[i],b=route[i+1],lo=Math.max(start,time(a)),hi=Math.min(end,time(b));
  if(hi<=lo)continue;
  if(!path.length)path.push(at(a,b,lo));
  path.push(at(a,b,hi));
 }
 return {number,direction:turn.direction,center,path,context};
}
