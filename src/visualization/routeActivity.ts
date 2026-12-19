import type {RoutePoint} from '../analytics/session.ts';

export const routeColors={lift:'#63a924',ski:'#2580c3',unknown:'#7d8b99'} as const;

export function activityPaths(points:readonly RoutePoint[]){
 const paths:{kind:keyof typeof routeColors;indices:number[]}[]=[];
 for(let i=0;i<points.length;i++){
  const p=points[i],previous=paths.at(-1);
  const kind=p.activity??'unknown';
  if(i===0||p.breakBefore){paths.push({kind:'unknown',indices:[i]});continue;}
  if(previous?.kind===kind)previous.indices.push(i);
  else paths.push({kind,indices:[i-1,i]});
 }
 return paths;
}
