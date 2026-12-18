import {smoothCurve,type CurvePoint} from './smoothCurve.ts';
import {curveValue,nearestObservation} from './chartSelection.ts';

export const ALTITUDE_GRAPH_MAX_GAP_MS=15000;

/** Visual-only monotone cubic interpolation through actual altitude observations.
 * Retain the gap boundaries separately, never create elevations outside the
 * measured range or replace the raw samples used for analytics/export. */
export function altitudeProfile(input:readonly CurvePoint[]){
 const observations:CurvePoint[]=[];
 for(const point of input){
  if(!Number.isFinite(point.t)||!Number.isFinite(point.y)||point.t<0)continue;
  const previous=observations.at(-1);
  if(previous&&point.t<previous.t)continue;
  if(previous&&point.t===previous.t){observations[observations.length-1]={...point,breakBefore:previous.breakBefore||point.breakBefore};continue;}
  observations.push({...point});
 }
 const gaps:{start:number;end:number}[]=[];
 for(let i=1;i<observations.length;i++){
  const a=observations[i-1],b=observations[i];
  if(b.breakBefore||b.t-a.t>ALTITUDE_GRAPH_MAX_GAP_MS)gaps.push({start:a.t,end:b.t});
 }
 const points=observations.map(({t,y})=>({t,y}));
 return {points,runs:smoothCurve(points),gaps};
}

export function altitudeReading(profile:ReturnType<typeof altitudeProfile>,t:number){
 const value=curveValue(profile.runs,t);
 const measured=nearestObservation(profile.points,t)?.t===t;
 const gap=profile.gaps.some(g=>t>g.start&&t<g.end);
 return {value,measured,gap};
}
