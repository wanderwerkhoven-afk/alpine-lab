import type {RoutePoint} from '../analytics/session.ts';
export type LiftStationMarker={lat:number;lon:number;start:number;end:number;durationMs:number;kind:'station'};
const M=111195;
const distance=(a:RoutePoint,b:RoutePoint)=>Math.hypot((a.lat-b.lat)*M,(a.lon-b.lon)*M*Math.cos(a.lat*Math.PI/180));
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b),mid=Math.floor(s.length/2);return s.length%2?s[mid]:(s[mid-1]+s[mid])/2};
const time=(p:RoutePoint)=>p.elapsedMs??NaN;
const valid=(p:RoutePoint)=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Number.isFinite(time(p))&&Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!>0&&p.gpsAccuracyM!<=30;
const localEdge=(a:RoutePoint,b:RoutePoint)=>!b.breakBefore&&time(b)>time(a)&&time(b)-time(a)<=(b.estimatedBefore?20000:5000);
const speed=(p:RoutePoint)=>p.reportedSpeedMps;
const slow=(p:RoutePoint)=>speed(p)===null||(Number.isFinite(speed(p))&&speed(p)!>=0&&speed(p)!<=2.5);

/** Confirm lift use from the first sustained moving block, not a single
 * ascent label or a nearby cable. Return two reliable heading anchors. */
function departure(points:readonly RoutePoint[],i:number){
 const reliable:RoutePoint[]=[];
 for(let j=i;j<points.length&&time(points[j])-time(points[i])<=45000;j++){
  const p=points[j];if(p.activity!=='lift'||!localEdge(points[j-1],p))break;
  if(valid(p)&&p.gpsAccuracyM!<=15&&speed(p)!>=1.5&&speed(p)!<=12)reliable.push(p);
 }
 if(reliable.length<6)return null;
 const first=reliable[0],last=reliable.at(-1)!;
 if(distance(first,last)<45)return null;
 const length=reliable.slice(1).reduce((sum,p,j)=>sum+distance(reliable[j],p),0);
 if(length>distance(first,last)*1.5)return null;
 return {first,last};
}

/** Bounded fallback projection onto the initial reliable lift heading.
 * It only moves the map boarding point within its positional uncertainty. */
function boardingPoint(p:RoutePoint,heading:{first:RoutePoint;last:RoutePoint}):RoutePoint{
 const a=heading.first,b=heading.last,scale=M*Math.cos(a.lat*Math.PI/180);
 const x=(p.lon-a.lon)*scale,y=(p.lat-a.lat)*M,dx=(b.lon-a.lon)*scale,dy=(b.lat-a.lat)*M;
 const l2=dx*dx+dy*dy,t=(x*dx+y*dy)/l2;
 const shift=Math.hypot(x-t*dx,y-t*dy);
 if(!l2||t< -80/Math.sqrt(l2)||t>1||shift>Math.min(12,p.gpsAccuracyM!))return p;
 return {...p,lon:a.lon+t*(b.lon-a.lon),lat:a.lat+t*(b.lat-a.lat)};
}

/** Visual-only station stays: ski -> local slow queue -> confirmed lift.
 * Collapse local wandering as two simplified connectors with one marker.
 * Known transport, actual ski approaches, manual pauses and hard recording
 * breaks remain separate. Station elapsed time is estimated, not ski/lift KPI. */
export function collapseLiftStationZones(points:readonly RoutePoint[]):{points:RoutePoint[];markers:LiftStationMarker[]}{
 const display:RoutePoint[]=[],markers:LiftStationMarker[]=[];let cursor=0;
 for(let i=1;i<points.length;i++){
  if(points[i].activity!=='lift'||points[i-1].activity||points[i-1].stationary||!localEdge(points[i-1],points[i]))continue;
  let from=i-1;
  while(from>cursor&&!points[from-1].activity&&!points[from-1].stationary&&localEdge(points[from-1],points[from]))from--;
  if(from<=cursor||points[from-1].activity!=='ski'||!localEdge(points[from-1],points[from]))continue;
  const entry=points[from-1],board=points[i-1],queue=points.slice(from,i);
  const duration=time(board)-time(entry);
  if(duration<15000||duration>360000||queue.length<8||!queue.every(p=>valid(p)&&slow(p))||queue.filter(p=>p.strongMotion).length>queue.length*.55)continue;
  const measured=queue.filter(p=>speed(p)!==null).map(p=>speed(p)!);
  if(measured.length<queue.length*.4||median(measured)>1||measured.filter(v=>v<=1.5).length<measured.length*.8)continue;
  const c={...queue[0],lat:median(queue.map(p=>p.lat)),lon:median(queue.map(p=>p.lon))};
  if(distance(entry,c)>40||queue.some(p=>distance(c,p)>35)||distance(entry,board)>45)continue;
  const heading=departure(points,i);if(!heading||distance(c,heading.first)>85)continue;
  while(cursor<from)display.push(points[cursor++]);
  display.push({...c,stationary:true,stationConnector:true,activity:undefined});
  display.push({...boardingPoint(board,heading),stationConnector:true,stationary:true,activity:undefined,estimatedBefore:true});
  markers.push({lat:c.lat,lon:c.lon,start:time(entry),end:time(board),durationMs:duration,kind:'station'});
  cursor=i;
 }
 while(cursor<points.length)display.push(points[cursor++]);
 return {points:display,markers};
}
