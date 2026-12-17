import type {CurvePoint,CurveRun} from './smoothCurve.ts';

/** Map a pointer onto the same horizontal axis used to render the chart. */
export function timeAtPosition(x:number,width:number,left:number,right:number,start:number,end:number){
 const fraction=Math.max(0,Math.min(1,(x-left)/Math.max(1,width-left-right)));
 return start+fraction*Math.max(0,end-start);
}

function lowerBound<T>(points:readonly T[],t:number,time:(p:T)=>number){
 let lo=0,hi=points.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(time(points[mid])<t)lo=mid+1;else hi=mid;}
 return lo;
}

/** Snap to a genuine observation, never across an unobserved interval. */
export function nearestObservation(points:readonly CurvePoint[],t:number,tolerance=0,maxGap=Infinity):CurvePoint|null{
 if(!points.length)return null;
 const i=lowerBound(points,t,p=>p.t),a=points[i-1],b=points[i];
 if(b?.t===t)return b;
 if(!a||!b){const p=a??b;return p&&Math.abs(t-p.t)<=tolerance?p:null;}
 const nearest=t-a.t<=b.t-t?a:b;
 if((b.breakBefore||b.t-a.t>maxGap)&&Math.abs(t-nearest.t)>tolerance)return null;
 return nearest;
}

/** Evaluate the exact monotone Bezier used for rendering. Control point times
 * are spaced at thirds, so the normalized time is the Bezier parameter. */
export function curveValue(runs:readonly CurveRun[],t:number):number|null{
 for(const run of runs){
  const last=run.segments.at(-1)?.to??run.first;
  if(t<run.first.t||t>last.t)continue;
  if(t===run.first.t)return run.first.y;
  const i=lowerBound(run.segments,t,s=>s.to.t),s=run.segments[i];
  if(!s)continue;
  const u=(t-s.from.t)/(s.to.t-s.from.t),v=1-u;
  return v*v*v*s.from.y+3*v*v*u*s.c1.y+3*v*u*u*s.c2.y+u*u*u*s.to.y;
 }
 return null;
}
