import type {CurvePoint} from './smoothCurve.ts';
import {smoothCurve} from './smoothCurve.ts';

export type InterpolatedGap={start:number;end:number};
export const SPEED_GRAPH_MAX_GAP_MS=5000;

/** Presentation only: interpolate on the real time axis, then Gaussian-smooth
 * the resulting profile. The original measurements, peak and exports stay
 * intact; no extrapolation outside the first/last valid speed observation. */
export function speedProfile(input:readonly CurvePoint[]){
 const observations:CurvePoint[]=[];
 for(const point of input){
  if(!Number.isFinite(point.t)||!Number.isFinite(point.y)||point.t<0||point.y<0)continue;
  const previous=observations.at(-1);
  if(previous&&point.t<previous.t)continue;
  if(previous&&point.t===previous.t){observations[observations.length-1]={...point,breakBefore:previous.breakBefore||point.breakBefore};continue;}
  observations.push({...point});
 }
 const gaps:InterpolatedGap[]=[];
 for(let i=1;i<observations.length;i++){
  const a=observations[i-1],b=observations[i];
  if(b.breakBefore||b.t-a.t>SPEED_GRAPH_MAX_GAP_MS)gaps.push({start:a.t,end:b.t});
 }
 if(observations.length<2)return {points:observations,runs:smoothCurve(observations),gaps};
 const first=observations[0],last=observations.at(-1)!,span=last.t-first.t;
 const steps=Math.max(16,Math.min(720,Math.ceil(span/100)));
 const dt=span/steps;
 // Smooth over a small fraction of a short plot, limiting the temporal
 // smoothing on longer recordings; ensure sufficient samples for the kernel.
 const sigma=Math.max(dt*1.5,Math.min(4000,Math.max(300,span*.035)));
 const radius=Math.min(steps,Math.ceil(3*sigma/dt));
 const weights=Array.from({length:radius+1},(_,i)=>Math.exp(-.5*(i*dt/sigma)**2));
 const grid:number[]=[];
 let cursor=0;
 for(let k=0;k<=steps;k++){
  const t=k===steps?last.t:first.t+k*dt;
  while(cursor+1<observations.length-1&&observations[cursor+1].t<t)cursor++;
  const a=observations[cursor],b=observations[cursor+1];
  const w=Math.min(1,Math.max(0,(t-a.t)/(b.t-a.t)));
  grid.push(a.y+(b.y-a.y)*w);
 }
 const points=grid.map((_,k)=>{
  let sum=0,total=0;
  // Extend the edge values only for the smoothing kernel, never the displayed timeline.
  for(let j=-radius;j<=radius;j++){
   const weight=weights[Math.abs(j)];sum+=grid[Math.min(steps,Math.max(0,k+j))]*weight;total+=weight;
  }
  return {t:k===steps?last.t:first.t+k*dt,y:Math.max(0,sum/total)};
 });
 return {points,runs:smoothCurve(points),gaps};
}
