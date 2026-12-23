import type {RoutePoint} from '../analytics/session.ts';
import {confirmedLiftJoins} from './liftContinuity.ts';
import {activityPaths,smoothLiftPath,type routeColors} from './routeActivity.ts';

export type Coordinate=Pick<RoutePoint,'lat'|'lon'>;
export type LiftWay={id:number;points:Coordinate[];kind?:string};
type Projection={distance:number;along:number;point:Coordinate};
export type EstimatedLiftPoint=Coordinate&{elapsedMs:number;estimated:true};
type DisplayPath={kind:keyof typeof routeColors;points:readonly Coordinate[];matched?:boolean;estimated?:boolean;inferredMs?:number;interpolated?:EstimatedLiftPoint[];rideStart?:number;rideEnd?:number};
const METERS=111195, CORRIDOR=120, ANCHOR_RADIUS=65;
const valid=(p:Coordinate)=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;

function geometry(way:LiftWay,minLength=80){
 const coords=way.points;
 if(coords.length<2||!coords.every(valid))return null;
 const origin=coords[0],scale=Math.max(1,METERS*Math.abs(Math.cos(origin.lat*Math.PI/180)));
 const xy=coords.map(p=>({x:(p.lon-origin.lon)*scale,y:(p.lat-origin.lat)*METERS}));
 const lengths=[0];for(let i=1;i<xy.length;i++)lengths.push(lengths[i-1]+Math.hypot(xy[i].x-xy[i-1].x,xy[i].y-xy[i-1].y));
 if(lengths.at(-1)!<minLength)return null;
 const bounds=xy.reduce((b,p)=>({minX:Math.min(b.minX,p.x),maxX:Math.max(b.maxX,p.x),minY:Math.min(b.minY,p.y),maxY:Math.max(b.maxY,p.y)}),{minX:0,maxX:0,minY:0,maxY:0});
 function project(p:Coordinate):Projection|null{
  const x=(p.lon-origin.lon)*scale,y=(p.lat-origin.lat)*METERS;
  if(x<bounds.minX-CORRIDOR||x>bounds.maxX+CORRIDOR||y<bounds.minY-CORRIDOR||y>bounds.maxY+CORRIDOR)return null;
  let best:Projection|null=null;
  for(let i=1;i<xy.length;i++){
   const a=xy[i-1],b=xy[i],dx=b.x-a.x,dy=b.y-a.y,len=lengths[i]-lengths[i-1];
   if(!len)continue;
   const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(len*len)));
   const distance=Math.hypot(x-a.x-t*dx,y-a.y-t*dy);
   if(distance<=CORRIDOR&&(!best||distance<best.distance))best={distance,along:lengths[i-1]+t*len,point:{lat:coords[i-1].lat+t*(coords[i].lat-coords[i-1].lat),lon:coords[i-1].lon+t*(coords[i].lon-coords[i-1].lon)}};
  }
  return best;
 }
 function slice(a:Projection,b:Projection):Coordinate[]{
  const reverse=a.along>b.along,[lo,hi]=reverse?[b,a]:[a,b];
  const result=[lo.point,...coords.filter((_,i)=>lengths[i]>lo.along&&lengths[i]<hi.along),hi.point];
  return reverse?result.reverse():result;
 }
 return {project,slice,length:lengths.at(-1)!,terminal:(end:boolean):Projection=>({distance:0,along:end?lengths.at(-1)!:0,point:end?coords.at(-1)!:coords[0]})};
}
type Match={start:number;end:number;way:number;path:Coordinate[];error:number;span:number;inferredMs?:number;interpolated?:EstimatedLiftPoint[]};

function matchesForWay(points:readonly RoutePoint[],way:LiftWay,joins:readonly {start:number;end:number}[]=[]):Match[]{
 const candidateGeometry=geometry(way);if(!candidateGeometry)return [];const g=candidateGeometry;
 const projected=points.map(p=>valid(p)?g.project(p):null),matches:Match[]=[];
 let start=0;
 function consider(from:number,to:number){
  // Require classified lift edges, including strong anchors at both ends.
  const anchors:number[]=[];
  for(let i=from+1;i<=to;i++)if(points[i].activity==='lift'&&projected[i-1]&&projected[i]&&projected[i-1]!.distance<=ANCHOR_RADIUS&&projected[i]!.distance<=ANCHOR_RADIUS)anchors.push(i);
  if(anchors.length<3)return;
  // Do not fill an arbitrarily long ambiguous stretch between lift anchors.
  let group=0;
  for(let k=1;k<=anchors.length;k++){
   const prev=anchors[k-1],next=anchors[k];
   if(next!==undefined){
    const t0=points[prev].elapsedMs,t1=points[next].elapsedMs;
    if(next-prev<=600&&(t0===undefined||t1===undefined||t1-t0<=180000))continue;
   }
   const first=anchors[group]-1,last=prev,n=last-first+1;
   if(k-group>=3){
    const a=projected[first]!,b=projected[last]!,net=b.along-a.along,span=Math.abs(net);
    let backwards=0,close=0,error=0,largestReverse=0,observed=0,highWater=0,maxRetreat=0;let previous:Projection|null=null;
    for(let i=first;i<=last;i++){
     const p=projected[i];if(!p)continue;observed++;error+=p.distance;if(p.distance<=50)close++;
     if(previous){const reverse=Math.max(0,(previous.along-p.along)*Math.sign(net));backwards+=reverse;largestReverse=Math.max(largestReverse,reverse);}
     const progress=(p.along-a.along)*Math.sign(net);highWater=Math.max(highWater,progress);maxRetreat=Math.max(maxRetreat,highWater-progress);
     previous=p;
    }
    error/=observed;
    const reliableRide=points.slice(first,last+1).filter(p=>Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!<=30).length>=n*.7;
    // GPS drift during a stopped gondola oscillates along the cable. A
    // maximum sustained retreat is more meaningful than cumulative jitter.
    const directionOk=backwards<=Math.max(45,span*.3)&&largestReverse<=75||
      reliableRide&&k-group>=6&&span>=150&&maxRetreat<=Math.min(90,span*.35);
    const heldMs=joins.filter(j=>j.start>=first&&j.end<=last&&points.slice(j.start+1,j.end+1).some(p=>p.breakBefore)).reduce((sum,j)=>sum+points[j.end].elapsedMs!-points[j.start].elapsedMs!,0);
    const recoveredGap=heldMs+points.slice(first+1,last+1).reduce((sum,p,j)=>{
      const prev=points[first+j];return sum+(p.mapLiftGapFromMs===prev.elapsedMs&&p.mapLiftGapFromMs!==undefined&&p.breakBefore&&!joins.some(k=>k.start>=first&&k.end<=last&&first+j+1>k.start&&first+j+1<=k.end)?Math.max(0,p.elapsedMs!-prev.elapsedMs!):0);
    },0);
    if(span>=80&&observed/n>=.85&&close/n>=.7&&error<=50&&directionOk&&(!recoveredGap||reliableRide&&k-group>=6)){
     // Snap to endpoints only when the observed station fix supports the
     // actual OSM terminal and the direction agrees with the matched ride.
     let start=first,end=last,from=a,to=b;
     const atTerminal=(p:Projection|null,terminal:Projection)=>!!p&&p.distance<=55&&Math.abs(p.along-terminal.along)<=65;
     const startTerminal=g.terminal(net<0),endTerminal=g.terminal(net>0);
     if(first>0&&points[first].mapLiftContinuation&&atTerminal(projected[first-1],startTerminal)&&Math.abs(a.along-startTerminal.along)<=650){start=first-1;from=startTerminal;}
     else if(atTerminal(a,startTerminal))from=startTerminal;
     if(last+1<points.length&&points[last+1].mapLiftContinuation&&atTerminal(projected[last+1],endTerminal)&&Math.abs(b.along-endTerminal.along)<=650){end=last+1;to=endTerminal;}
     else if(atTerminal(b,endTerminal))to=endTerminal;
     const path=g.slice(from,to);
     matches.push({start,end,way:way.id,path,error,span:Math.abs(to.along-from.along),...(recoveredGap?{inferredMs:recoveredGap}:{})});
    }
   }
   group=k;
  }
 }
 for(let i=0;i<points.length;i++){
  const p=points[i],previous=points[i-1];
  const dt=p.elapsedMs!==undefined&&previous?.elapsedMs!==undefined?p.elapsedMs-previous.elapsedMs:0;
  // A hard recording break, ski edge or large elapsed gap may never be snapped.
  // A confirmed valley cable has continuous speed/IMU observations even
  // if its position fixes were rejected. Only this specific evidence may
  // extend a map match over a longer positional gap; never general outages.
  const observedCableGap=p.cableTransit&&p.activity==='lift'&&previous?.activity==='lift'&&dt>0&&dt<=150000;
  const here=projected[i],before=projected[i-1];
  const gpsGap=i>0&&p.mapLiftGapFromMs!==undefined&&p.mapLiftGapFromMs===previous?.elapsedMs&&p.breakBefore&&dt>0&&dt<=180000&&
    here&&before&&here.distance<=45&&before.distance<=45&&Math.abs(here.along-before.along)<=Math.max(25,dt/1000*15);
  const heldJoin=i>0&&joins.some(j=>i>j.start&&i<=j.end)&&here&&before&&here.distance<=65&&before.distance<=65;
  const boundary=i>0&&(p.activity==='ski'||(!observedCableGap&&!gpsGap&&!heldJoin&&((p.breakBefore&&!p.estimatedBefore&&!p.liftGapCandidate)||dt>20000))||dt<0);
  // A few outlying fixes inside an already classified lift are not a
  // reason to split its geometry. A bounded gap still needs anchors on
  // both sides; a ski edge or hard break always remains a boundary.
  const outlier=!projected[i]&&previous?.activity==='lift'&&i+1<points.length&&points[i+1].activity==='lift'&&dt>0&&dt<=5000;
  if(boundary||(!projected[i]&&!outlier)){if(i>start)consider(start,i-1);start=projected[i]?i:i+1;}
 }
 if(start<points.length)consider(start,points.length-1);
 return matches;
}

// Linear time interpolation over the *polyline length*, including its
// vertices. These are explicit estimated map points, never sensor samples.
export function interpolateLiftPath(path:readonly Coordinate[],start:number,end:number):EstimatedLiftPoint[]{
 const length=[0],dist=(a:Coordinate,b:Coordinate)=>Math.hypot((a.lat-b.lat)*METERS,(a.lon-b.lon)*METERS*Math.cos(a.lat*Math.PI/180));
 for(let i=1;i<path.length;i++)length.push(length[i-1]+dist(path[i-1],path[i]));
 const total=length.at(-1)??0;if(!total||end<=start)return [];
 const steps=Math.max(1,Math.ceil((end-start)/5000));
 const progress=[...new Set([...length,...Array.from({length:steps+1},(_,i)=>total*i/steps)])].sort((a,b)=>a-b);
 let j=1;return progress.map(d=>{
  while(j<path.length-1&&length[j]<d)j++;
  const a=path[j-1],b=path[j],span=length[j]-length[j-1],f=span?(d-length[j-1])/span:0;
  return {lat:a.lat+(b.lat-a.lat)*f,lon:a.lon+(b.lon-a.lon)*f,elapsedMs:start+(end-start)*d/total,estimated:true};
 });
}
function interruptedLiftMatches(points:readonly RoutePoint[],way:LiftWay):Match[]{
 const g=geometry(way);if(!g)return [];
 const results:Match[]=[];
 const closeTo=(p:Projection,terminal:Projection)=>p.distance<=45&&Math.abs(p.along-terminal.along)<=50;
 for(let i=1;i<points.length;i++){
  const before=points[i-1],after=points[i],start=before.elapsedMs,end=after.elapsedMs;
  if(start===undefined||end===undefined||!after.breakBefore||after.activity==='ski')continue;
  const gpsGap=after.mapLiftGapFromMs===start;
  const background=after.backgroundLiftFromMs===start;
  if((!gpsGap&&!background)||end<=start||end-start>(gpsGap?180000:1200000)||
     (!gpsGap&&end-start<20000)||
     !Number.isFinite(before.gpsAccuracyM)||before.gpsAccuracyM!>30||
     !Number.isFinite(after.gpsAccuracyM)||after.gpsAccuracyM!>30)continue;
  const a=g.project(before),b=g.project(after);if(!a||!b||a.distance>45||b.distance>45)continue;
  const net=b.along-a.along,sign=Math.sign(net),span=Math.abs(net);
  const fromTerminal=g.terminal(net<0),toTerminal=g.terminal(net>0);
  const starts=closeTo(a,fromTerminal),ends=closeTo(b,toTerminal);
  // A measured moving lift block before or after the background gap
  // supports partial trips and phone use multiple times during one ride.
  const anchor=(back:boolean)=>{
   const edge=back?i-1:i+1;let count=0,progress=0;
   for(let j=edge;j>=1&&j<points.length;j+=back?-1:1){
    const p=points[j],q=points[j-1];if(p.activity!=='lift'||p.breakBefore||p.elapsedMs===undefined||Math.abs(p.elapsedMs-(back?start:end))>60000)break;
    const x=g.project(q),y=g.project(p);if(!x||!y||x.distance>50||y.distance>50)break;
    const delta=sign*(y.along-x.along);if(delta< -15)break;
    count++;progress+=Math.max(0,delta);
   }
   return count>=3&&progress>=15;
  };
  const entry=anchor(true),exit=anchor(false);
  if(gpsGap?!(entry&&exit):!(starts||entry)||!(ends||exit))continue;
  if(!entry&&!exit){
   // Without any measured lift edge, only opposite terminal anchors on
   // passenger lifts with plausible timing can support an estimated ride.
   // A clearly descending trip is ambiguous with a ski descent.
   const drop=(after.gpsAltitudeM??NaN)-(before.gpsAltitudeM??NaN);
   const passenger=['gondola','cable_car','mixed_lift','chair_lift'].includes(way.kind??'');
   if(!starts||!ends||!passenger||!Number.isFinite(drop)||drop< -35||((way.kind==='chair_lift'||way.kind==='mixed_lift')&&drop<35))continue;
  }
  const from=!gpsGap&&starts?fromTerminal:a,to=!gpsGap&&ends?toTerminal:b,meters=Math.abs(to.along-from.along),seconds=(end-start)/1000;
  if(span<(gpsGap?15:80)||meters>Math.max(25,seconds*15)||seconds>Math.min(1200,meters/.8+180))continue;
  const path=g.slice(from,to);
  results.push({start:i-1,end:i,way:way.id,path,error:(a.distance+b.distance)/2,span:meters,inferredMs:end-start,interpolated:interpolateLiftPath(path,start,end)});
 }
 return results;
}

// A background break can cover a middle station, followed by slow GNSS
// reacquisition. Join two independently matched moving lift sections, not
// arbitrary nearby positions. This also handles OSM splitting a gondola
// into separate ways at the intermediate station.
function bridgeBackgroundRides(points:readonly RoutePoint[],ways:readonly LiftWay[],rides:readonly Match[]):Match[]{
 const result:Match[]=[];
 const geometries=new Map(ways.map(w=>[w.id,geometry(w)]));
 const byId=new Map(ways.map(w=>[w.id,w]));
 const measured=rides.filter(r=>!r.interpolated).sort((a,b)=>a.start-b.start);
 const distance=(a:Coordinate,b:Coordinate)=>Math.hypot((a.lat-b.lat)*METERS,(a.lon-b.lon)*METERS*Math.cos(a.lat*Math.PI/180));
 const accurate=(p:RoutePoint)=>Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!>=0&&p.gpsAccuracyM!<=30;
 const passenger=(id:number)=>['gondola','cable_car','mixed_lift'].includes(byId.get(id)?.kind??'');
 for(let n=1;n<measured.length;n++){
  const before=measured[n-1],after=measured[n];
  if(before.end>=after.start)continue;
  const start=points[before.end].elapsedMs,end=points[after.start].elapsedMs;
  if(start===undefined||end===undefined||!accurate(points[before.end])||!accurate(points[after.start]))continue;
  const between=points.slice(before.end+1,after.start+1);
  // A separate, independently verified match on each side is sufficient
  // for a GPS-only interruption on the same cable. A one-second GPS jump
  // is evaluated over the entire interval, including the preceding hold.
  const background=between.some((q,j)=>q.breakBefore&&q.backgroundLiftFromMs!==undefined&&q.backgroundLiftFromMs===points[before.end+j].elapsedMs);
  if(!background&&before.way!==after.way)continue;
  if(end-start<(background&&before.way!==after.way?20000:5000)||end-start>(background?1200000:180000))continue;
  if(between.some((q,j)=>{
   const prev=points[before.end+j];
   return q.activity==='ski'||(q.breakBefore&&(q.backgroundLiftFromMs===undefined||q.backgroundLiftFromMs!==prev.elapsedMs)&&(q.mapLiftGapFromMs===undefined||q.mapLiftGapFromMs!==prev.elapsedMs));
  }))continue;
  const g=geometries.get(before.way),h=geometries.get(after.way);if(!g||!h)continue;
  const a=g.project(before.path.at(-1)!),b=h.project(after.path[0]);
  const a0=g.project(before.path[0]),b1=h.project(after.path.at(-1)!);
  if(!a||!b||!a0||!b1)continue;
  const sign=Math.sign(a.along-a0.along),sign2=Math.sign(b1.along-b.along);
  if(!sign||!sign2)continue;
  let path:Coordinate[];
  if(before.way===after.way){
   if(sign!==sign2||sign*(b.along-a.along)<15)continue;
   path=g.slice(a,b);
  }else{
   if(!passenger(before.way)||!passenger(after.way))continue;
   const terminal=g.terminal(sign>0),nextTerminal=h.terminal(sign2<0);
   // Both mapped cable ends must meet at the same station. They may have
   // distinct OSM nodes (e.g. opposite sides of a station building).
   if(distance(terminal.point,nextTerminal.point)>45||
      sign*(terminal.along-a.along)<-1||sign2*(b.along-nextTerminal.along)<-1)continue;
   const av={x:(terminal.point.lon-a0.point.lon)*Math.cos(terminal.point.lat*Math.PI/180),y:terminal.point.lat-a0.point.lat};
   const bv={x:(b1.point.lon-nextTerminal.point.lon)*Math.cos(terminal.point.lat*Math.PI/180),y:b1.point.lat-nextTerminal.point.lat};
   const alignment=(av.x*bv.x+av.y*bv.y)/(Math.hypot(av.x,av.y)*Math.hypot(bv.x,bv.y));
   if(!Number.isFinite(alignment)||alignment<.5)continue;
   path=[...g.slice(a,terminal),...h.slice(nextTerminal,b)];
  }
  // Existing measured fixes, including delayed/held fixes, must remain
  // in the same corridor. Never use a bridge to hide a real detour.
  const pathGeometry=geometry({id:0,points:path},15);
  if(!pathGeometry||points.slice(before.end+1,after.start).some(q=>{
   const projected=pathGeometry.project(q);return !projected||projected.distance>75;
  }))continue;
  const seconds=(end-start)/1000,meters=pathGeometry.length;
  if(meters>seconds*15||seconds>meters/.8+180)continue;
  result.push({start:before.end,end:after.start,way:before.way,path,error:0,span:meters,inferredMs:end-start,interpolated:interpolateLiftPath(path,start,end)});
 }
 return result;
}

/** Map-only reconstruction. Never changes input points, time or classification
 * used by analytics. Unmatched/ambiguous segments retain their original display. */
export function liftDisplayPaths(points:readonly RoutePoint[],ways:readonly LiftWay[],rawPoints:readonly RoutePoint[]=points):DisplayPath[]{
 const index=new Map(points.map((p,i)=>[p.elapsedMs,i]));
 const joins=confirmedLiftJoins(rawPoints).flatMap(j=>{
  const start=index.get(j.start),end=index.get(j.end);
  return start!==undefined&&end!==undefined&&end>start?[{start,end}]:[];
 });
 const candidates=ways.flatMap(way=>[...matchesForWay(points,way,joins),...interruptedLiftMatches(points,way)]);
 const overlap=(a:Match,b:Match)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
 const ambiguous=(a:Match)=>candidates.some(b=>a.way!==b.way&&overlap(a,b)>=.65*(a.end-a.start)&&overlap(a,b)>=.65*(b.end-b.start)&&(a.inferredMs||b.inferredMs?Math.abs(a.error-b.error)<20:Math.abs(a.error-b.error)<7));
 const selected:Match[]=[];
 for(const a of candidates.sort((a,b)=>b.span-a.span||a.error-b.error)){
  if(ambiguous(a)||selected.some(b=>overlap(a,b)>0))continue;
  selected.push(a);
 }
 // Prefer the full bridge over a partial estimate, but never overwrite
 // an independently measured matched section.
 for(const bridge of bridgeBackgroundRides(points,ways,selected)){
  if(selected.some(r=>!r.interpolated&&overlap(r,bridge)>0))continue;
  for(let i=selected.length-1;i>=0;i--)if(selected[i].interpolated&&overlap(selected[i],bridge)>0)selected.splice(i,1);
  selected.push(bridge);
 }
 const covered=new Uint8Array(points.length);
 for(const m of selected)for(let i=m.start+1;i<=m.end;i++)covered[i]=1;
 // Connect only a confirmed station approach to the matched cable start.
 // The raw route and the station pin stay unchanged; ambiguous or distant
 // cables do not move the boarding point.
 const snappedBoarding=new Map<number,Coordinate>();
 for(const m of selected){
  const boarding=points[m.start],target=m.path[0];
  if(boarding.stationConnector&&points[m.start+1]?.activity==='lift'&&
    Math.hypot((boarding.lat-target.lat)*METERS,(boarding.lon-target.lon)*METERS*Math.cos(boarding.lat*Math.PI/180))<=35)
   snappedBoarding.set(m.start,target);
 }
 const result:DisplayPath[]=[];
 // If OSM is temporarily unavailable or a ride is only partially matched,
 // keep the verified held-position join continuous using local GPS anchors.
 // Do not claim a match to a particular cable without OSM evidence.
 const snapped=new Map<number,Coordinate>();
 for(const m of selected){snapped.set(m.start,m.path[0]);snapped.set(m.end,m.path.at(-1)!);}
 for(const j of joins){
  let i=j.start+1;
  while(i<=j.end){
   if(covered[i]){i++;continue;}
   const first=i-1;while(i<=j.end&&!covered[i]){covered[i]=1;i++;}
   const last=i-1,a=snapped.get(first)??points[first],b=snapped.get(last)??points[last];
   const start=points[first].elapsedMs!,end=points[last].elapsedMs!;
   const interpolated=interpolateLiftPath([a,b],start,end);
   result.push({kind:'lift',points:interpolated.length?interpolated:[a,b],rideStart:start,rideEnd:end,inferredMs:end-start,interpolated});
  }
 }
 for(const path of activityPaths(points)){
  let pending:number[]=[];
  const flush=()=>{if(pending.length){const estimated=!!path.estimated&&path.indices.slice(1).some(i=>points[i].stationConnector);const line=pending.map(i=>estimated?(snappedBoarding.get(i)??points[i]):points[i]);result.push({kind:path.kind,points:path.kind==='lift'?smoothLiftPath(line):line,...(estimated?{estimated:true}:{})});pending=[];}};
  if(path.indices.length===1){const i=path.indices[0];if(!covered[i]&&!covered[i+1])result.push({kind:path.kind,points:[points[i]]});continue;}
  for(let j=1;j<path.indices.length;j++){
   const i=path.indices[j];
   if(covered[i]){flush();continue;}
   if(!pending.length)pending.push(path.indices[j-1]);pending.push(i);
  }
  flush();
 }
 for(const m of selected)result.push({kind:'lift',points:m.interpolated??m.path,matched:true,rideStart:points[m.start].elapsedMs,rideEnd:points[m.end].elapsedMs,...(m.inferredMs?{inferredMs:m.inferredMs,interpolated:m.interpolated}: {})});
 return result;
}
