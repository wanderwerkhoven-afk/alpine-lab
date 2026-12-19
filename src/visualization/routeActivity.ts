import type {RoutePoint} from '../analytics/session.ts';

export const routeColors={lift:'#63a924',ski:'#2580c3',unknown:'#7d8b99'} as const;

function straightLiftGap(points:readonly RoutePoint[],i:number){
 const before=points[i-1],after=points[i+1];
 if(!before||before.activity!=='lift'||after?.activity!=='lift'||after.breakBefore)return false;
 const longitudeScale=Math.cos(before.lat*Math.PI/180);
 const vector=(a:RoutePoint,b:RoutePoint)=>[(b.lon-a.lon)*longitudeScale,b.lat-a.lat];
 const farEnough=(a:RoutePoint,b:RoutePoint)=>Math.hypot(...vector(a,b))>=.00006;
 let left=i-1,right=i+1;
 // A held GPS position can repeat for dozens of fixes before it jumps.
 // Look for actual movement along the same classified lift on either side.
 while(left>Math.max(0,i-120)&&points[left].activity==='lift'&&!points[left].breakBefore&&!farEnough(points[left],before))left--;
 while(right<Math.min(points.length-1,i+120)&&points[right+1].activity==='lift'&&!points[right+1].breakBefore&&!farEnough(points[i],points[right]))right++;
 const [gx,gy]=vector(before,points[i]),gap=Math.hypot(gx,gy);
 if(gap===0)return true;
 const aligned=(a:RoutePoint,b:RoutePoint)=>{
  const [x,y]=vector(a,b),length=Math.hypot(x,y);
  return length>0&&(x*gx+y*gy)/(length*gap)>=.82;
 };
 return aligned(points[left],before)&&aligned(points[i],points[right]);
}

export function activityPaths(points:readonly RoutePoint[]){
 const paths:{kind:keyof typeof routeColors;indices:number[];estimated?:boolean}[]=[];
 for(let i=0;i<points.length;i++){
  const p=points[i],previous=paths.at(-1);
  const liftGap=p.liftGapCandidate&&straightLiftGap(points,i);
  if(i>0&&(p.estimatedBefore||liftGap)){
   const before=points[i-1].activity,after=points[i+1]?.breakBefore?undefined:points[i+1]?.activity;
   paths.push({kind:liftGap?'lift':p.activity??(before&&before===after?before:'unknown'),indices:[i-1,i],estimated:true});
   continue;
  }
  const kind=p.activity??'unknown';
  if(i===0||p.breakBefore){paths.push({kind:'unknown',indices:[i]});continue;}
  if(previous?.kind===kind&&!previous.estimated)previous.indices.push(i);
  else paths.push({kind,indices:[i-1,i]});
 }
 return paths;
}
