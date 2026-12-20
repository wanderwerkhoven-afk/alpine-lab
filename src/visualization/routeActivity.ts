import type {RoutePoint} from '../analytics/session.ts';

export const routeColors={lift:'#63a924',ski:'#2580c3',unknown:'#7d8b99'} as const;

function straightLiftGap(points:readonly RoutePoint[],i:number,end=i){
 const before=points[i-1],after=points[end+1];
 if(!before||before.activity!=='lift'||after?.activity!=='lift'||after.breakBefore)return false;
 const longitudeScale=Math.cos(before.lat*Math.PI/180);
 const vector=(a:RoutePoint,b:RoutePoint)=>[(b.lon-a.lon)*longitudeScale,b.lat-a.lat];
 const farEnough=(a:RoutePoint,b:RoutePoint)=>Math.hypot(...vector(a,b))>=.00006;
 let left=i-1,right=end+1;
 // A held GPS position can repeat for dozens of fixes before it jumps.
 // Look for actual movement along the same classified lift on either side.
 while(left>Math.max(0,i-120)&&points[left].activity!=='ski'&&!points[left].breakBefore&&!farEnough(points[left],before))left--;
 while(right<Math.min(points.length-1,end+120)&&points[right+1].activity==='lift'&&!points[right+1].breakBefore&&!farEnough(points[end],points[right]))right++;
 const [gx,gy]=vector(before,points[end]),gap=Math.hypot(gx,gy);
 if(gap===0)return i===end;
 const aligned=(a:RoutePoint,b:RoutePoint)=>{
  const [x,y]=vector(a,b),length=Math.hypot(x,y);
  return length>0&&(x*gx+y*gy)/(length*gap)>=.82;
 };
 if(!aligned(points[left],before)||!aligned(points[end],points[right]))return false;
 // Recorded grey points must stay near the cable, not take a detour.
 for(let j=i;j<end;j++){
  const [x,y]=vector(before,points[j]);
  const along=(x*gx+y*gy)/gap;
  if(Math.abs(x*gy-y*gx)/gap>.00014||along<-.00014||along>gap+.00014)return false;
 }
 return true;
}

function liftStationJoin(points:readonly RoutePoint[],start:number,end:number){
 const entry=points[start-1],exit=points[end-1],next=points[end];
 if(next?.activity!=='lift'||next.breakBefore||entry.elapsedMs===undefined||exit.elapsedMs===undefined)return false;
 const duration=exit.elapsedMs-entry.elapsedMs;
 if(duration<8000||duration>150000||end-start<3)return false;
 const lonScale=111195*Math.cos(entry.lat*Math.PI/180);
 const offset=(point:RoutePoint)=>[(point.lon-entry.lon)*lonScale,(point.lat-entry.lat)*111195];
 const localEnd=exit.liftGapCandidate?end-1:end;
 if(localEnd-start<3)return false;
 for(let i=start;i<localEnd;i++){
  if(Math.hypot(...offset(points[i]))>65)return false;
 }
 // Compare the approaches over several fixes, allowing a bend inside the station.
 let approach=start-1,departure=end;
 while(approach>0&&start-approach<30&&points[approach].activity==='lift'&&!points[approach].breakBefore&&Math.hypot(...offset(points[approach]))<20)approach--;
 while(departure+1<points.length&&departure-end<30&&points[departure+1].activity==='lift'&&!points[departure+1].breakBefore&&
  Math.hypot((points[departure].lon-exit.lon)*lonScale,(points[departure].lat-exit.lat)*111195)<20)departure++;
 const [ax,ay]=offset(points[approach]),[dx,dy]=offset(points[departure]),[ex,ey]=offset(exit);
 const outbound=exit.liftGapCandidate?[ex,ey]:[dx-ex,dy-ey];
 const [ox,oy]=outbound;
 const inboundLength=Math.hypot(ax,ay),outboundLength=Math.hypot(ox,oy);
 return inboundLength>=8&&outboundLength>=8&&(-ax*ox-ay*oy)/(inboundLength*outboundLength)>=.35;
}

export function activityPaths(points:readonly RoutePoint[]){
 const liftJoins=new Set<number>();
 for(let i=1;i<points.length-1;i++){
  if(points[i-1].activity!=='lift'||points[i].activity)continue;
  let end=i;
  while(end<points.length&&!points[end].activity&&(!points[end].breakBefore||points[end].estimatedBefore||points[end].liftGapCandidate))end++;
  if(end>i&&(straightLiftGap(points,i,end-1)||liftStationJoin(points,i,end))){
   for(let j=i;j<end;j++)liftJoins.add(j);
  }
  i=Math.max(i,end-1);
 }
 const paths:{kind:keyof typeof routeColors;indices:number[];estimated?:boolean}[]=[];
 for(let i=0;i<points.length;i++){
  const p=points[i],previous=paths.at(-1);
  const liftGap=p.liftGapCandidate&&straightLiftGap(points,i);
  if(i>0&&p.stationConnector&&!p.breakBefore){paths.push({kind:'unknown',indices:[i-1,i],estimated:true});continue;}
  if(i>0&&(p.estimatedBefore||liftGap||(p.breakBefore&&liftJoins.has(i)))){
   const before=points[i-1].activity,after=points[i+1]?.breakBefore?undefined:points[i+1]?.activity;
   paths.push({kind:liftGap||liftJoins.has(i)?'lift':p.activity??(before&&before===after?before:'unknown'),indices:[i-1,i],estimated:true});
   continue;
  }
  const kind=liftJoins.has(i)?'lift':p.activity??'unknown';
  if(i===0||p.breakBefore){paths.push({kind:'unknown',indices:[i]});continue;}
  if(previous?.kind===kind&&!previous.estimated)previous.indices.push(i);
  else paths.push({kind,indices:[i-1,i]});
 }
 return paths;
}

/** Suppress brief GPS deviations on the displayed cable line. Endpoints remain
 * fixed so adjoining segments still meet. Preserve bends with sustained offset. */
export function smoothLiftPath(points:readonly RoutePoint[]):readonly RoutePoint[]{
 if(points.length<3)return points;
 const origin=points[0],metersPerDegree=111195;
 const lonScale=Math.max(1,metersPerDegree*Math.abs(Math.cos(origin.lat*Math.PI/180)));
 const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
 const filtered=points.map((point,i)=>{
  const radius=Math.min(3,i,points.length-1-i);
  if(!radius)return point;
  const nearby=points.slice(i-radius,i+radius+1);
  return {lat:median(nearby.map(p=>p.lat)),lon:median(nearby.map(p=>p.lon))};
 });
 const xy=filtered.map(p=>({x:(p.lon-origin.lon)*lonScale,y:(p.lat-origin.lat)*metersPerDegree}));
 const keep=new Set([0,points.length-1]);
 const spans:[number,number][]=[[0,points.length-1]];
 while(spans.length){
  const [start,end]=spans.pop()!,a=xy[start],b=xy[end];
  const dx=b.x-a.x,dy=b.y-a.y,length2=dx*dx+dy*dy;
  let maxError=7*7,split=-1;
  for(let i=start+1;i<end;i++){
   const x=xy[i].x-a.x,y=xy[i].y-a.y;
   const t=length2?Math.max(0,Math.min(1,(x*dx+y*dy)/length2)):0;
   const error=(x-t*dx)**2+(y-t*dy)**2;
   if(error>maxError){maxError=error;split=i;}
  }
  if(split!==-1){keep.add(split);spans.push([start,split],[split,end]);}
 }
 return filtered.filter((_,i)=>keep.has(i));
}

/** Round each visible ski-route corner within its two observed edges. */
export function smoothSkiPath(points:readonly RoutePoint[]):readonly RoutePoint[]{
 if(points.length<3)return points;
 const result:RoutePoint[]=[points[0]];
 const metersPerDegree=111195;
 const lonScale=metersPerDegree*Math.cos(points[0].lat*Math.PI/180);
 const blend=(a:RoutePoint,b:RoutePoint,t:number):RoutePoint=>({
  lat:a.lat+(b.lat-a.lat)*t,lon:a.lon+(b.lon-a.lon)*t,
 });
 for(let i=1;i<points.length-1;i++){
  const a=points[i-1],b=points[i],c=points[i+1];
  const ax=(b.lon-a.lon)*lonScale,ay=(b.lat-a.lat)*metersPerDegree;
  const bx=(c.lon-b.lon)*lonScale,by=(c.lat-b.lat)*metersPerDegree;
  const incoming=Math.hypot(ax,ay),outgoing=Math.hypot(bx,by);
  if(b.stationary||incoming<.5||outgoing<.5||(ax*bx+ay*by)/(incoming*outgoing)>.995){
   result.push(b);continue;
  }
  const trim=Math.min(6,incoming*.35,outgoing*.35);
  const from=blend(b,a,trim/incoming),to=blend(b,c,trim/outgoing);
  result.push(from);
  for(let step=1;step<5;step++){
   const t=step/5;
   result.push(blend(blend(from,b,t),blend(b,to,t),t));
  }
  result.push(to);
 }
 result.push(points[points.length-1]);
 return result;
}
