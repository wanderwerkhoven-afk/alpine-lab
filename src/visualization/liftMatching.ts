import type {RoutePoint} from '../analytics/session.ts';
import {activityPaths,smoothLiftPath,type routeColors} from './routeActivity.ts';

export type Coordinate=Pick<RoutePoint,'lat'|'lon'>;
export type LiftWay={id:number;points:Coordinate[]};
type Projection={distance:number;along:number;point:Coordinate};
type DisplayPath={kind:keyof typeof routeColors;points:readonly Coordinate[];matched?:boolean;estimated?:boolean};
const METERS=111195, CORRIDOR=120, ANCHOR_RADIUS=65;
const valid=(p:Coordinate)=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;

function geometry(way:LiftWay){
 const coords=way.points;
 if(coords.length<2||!coords.every(valid))return null;
 const origin=coords[0],scale=Math.max(1,METERS*Math.abs(Math.cos(origin.lat*Math.PI/180)));
 const xy=coords.map(p=>({x:(p.lon-origin.lon)*scale,y:(p.lat-origin.lat)*METERS}));
 const lengths=[0];for(let i=1;i<xy.length;i++)lengths.push(lengths[i-1]+Math.hypot(xy[i].x-xy[i-1].x,xy[i].y-xy[i-1].y));
 if(lengths.at(-1)!<80)return null;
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
type Match={start:number;end:number;way:number;path:Coordinate[];error:number;span:number};

function matchesForWay(points:readonly RoutePoint[],way:LiftWay):Match[]{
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
    if(next-prev<=180&&(t0===undefined||t1===undefined||t1-t0<=150000))continue;
   }
   const first=anchors[group]-1,last=prev,n=last-first+1;
   if(k-group>=3){
    const a=projected[first]!,b=projected[last]!,net=b.along-a.along,span=Math.abs(net);
    let backwards=0,close=0,error=0,largestReverse=0,observed=0;let previous:Projection|null=null;
    for(let i=first;i<=last;i++){
     const p=projected[i];if(!p)continue;observed++;error+=p.distance;if(p.distance<=50)close++;
     if(previous){const reverse=Math.max(0,(previous.along-p.along)*Math.sign(net));backwards+=reverse;largestReverse=Math.max(largestReverse,reverse);}
     previous=p;
    }
    error/=observed;
    if(span>=80&&observed/n>=.85&&close/n>=.7&&error<=50&&backwards<=Math.max(45,span*.3)&&largestReverse<=75){
     // Snap to endpoints only when the observed station fix supports the
     // actual OSM terminal and the direction agrees with the matched ride.
     let start=first,end=last,from=a,to=b;
     const atTerminal=(p:Projection|null,terminal:Projection)=>!!p&&p.distance<=55&&Math.abs(p.along-terminal.along)<=65;
     const startTerminal=g.terminal(net<0),endTerminal=g.terminal(net>0);
     if(first>0&&points[first].mapLiftContinuation&&atTerminal(projected[first-1],startTerminal)&&Math.abs(a.along-startTerminal.along)<=650){start=first-1;from=startTerminal;}
     else if(atTerminal(a,startTerminal))from=startTerminal;
     if(last+1<points.length&&points[last+1].mapLiftContinuation&&atTerminal(projected[last+1],endTerminal)&&Math.abs(b.along-endTerminal.along)<=650){end=last+1;to=endTerminal;}
     else if(atTerminal(b,endTerminal))to=endTerminal;
     matches.push({start,end,way:way.id,path:g.slice(from,to),error,span:Math.abs(to.along-from.along)});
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
  const boundary=i>0&&(p.activity==='ski'||(!observedCableGap&&((p.breakBefore&&!p.estimatedBefore&&!p.liftGapCandidate)||dt>20000))||dt<0);
  // A few outlying fixes inside an already classified lift are not a
  // reason to split its geometry. A bounded gap still needs anchors on
  // both sides; a ski edge or hard break always remains a boundary.
  const outlier=!projected[i]&&p.activity==='lift'&&previous?.activity==='lift'&&i+1<points.length&&points[i+1].activity==='lift'&&dt>0&&dt<=5000;
  if(boundary||(!projected[i]&&!outlier)){if(i>start)consider(start,i-1);start=projected[i]?i:i+1;}
 }
 if(start<points.length)consider(start,points.length-1);
 return matches;
}

/** Map-only reconstruction. Never changes input points, time or classification
 * used by analytics. Unmatched/ambiguous segments retain their original display. */
export function liftDisplayPaths(points:readonly RoutePoint[],ways:readonly LiftWay[]):DisplayPath[]{
 const candidates=ways.flatMap(way=>matchesForWay(points,way));
 const overlap=(a:Match,b:Match)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
 const ambiguous=(a:Match)=>candidates.some(b=>a.way!==b.way&&overlap(a,b)>=.65*(a.end-a.start)&&overlap(a,b)>=.65*(b.end-b.start)&&Math.abs(a.error-b.error)<7);
 const selected:Match[]=[];
 for(const a of candidates.sort((a,b)=>b.span-a.span||a.error-b.error)){
  if(ambiguous(a)||selected.some(b=>overlap(a,b)>0))continue;
  selected.push(a);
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
 for(const m of selected)result.push({kind:'lift',points:m.path,matched:true});
 return result;
}
