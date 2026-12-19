import type {RoutePoint} from '../analytics/session.ts';

export const routeColors={lift:'#63a924',ski:'#2580c3',unknown:'#7d8b99'} as const;

export function activityPaths(points:readonly RoutePoint[]){
 const paths:{kind:keyof typeof routeColors;indices:number[];estimated?:boolean}[]=[];
 for(let i=0;i<points.length;i++){
  const p=points[i],previous=paths.at(-1);
  if(i>0&&p.estimatedBefore){
   const before=points[i-1].activity,after=points[i+1]?.breakBefore?undefined:points[i+1]?.activity;
   paths.push({kind:before&&before===after?before:'unknown',indices:[i-1,i],estimated:true});
   continue;
  }
  const kind=p.activity??'unknown';
  if(i===0||p.breakBefore){paths.push({kind:'unknown',indices:[i]});continue;}
  if(previous?.kind===kind&&!previous.estimated)previous.indices.push(i);
  else paths.push({kind,indices:[i-1,i]});
 }
 return paths;
}
