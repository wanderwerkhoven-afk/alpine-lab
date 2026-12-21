import {runSegments,type SkiRun} from './runs.ts';
import type {PlotPoint} from './session.ts';

/** Use only measured/qualified speed points, never a visual reconstruction. */
export function runSpeedDetails(run:SkiRun,points:readonly PlotPoint[]){
 const values=runSegments(run).flatMap((s,segmentIndex)=>points.filter(p=>p.t>=s.startMs&&p.t<=s.endMs).map((p,i)=>i===0&&segmentIndex>0?{...p,breakBefore:true}:p));
 let observedMs=0,integral=0,top:number|null=null,window:PlotPoint[]=[];
 const fixTime=(p:PlotPoint)=>p.fixTimestampMs??p.t;
 for(let i=0;i<values.length;i++){
  const p=values[i],prev=values[i-1];
  if(!prev||p.breakBefore||p.t-prev.t>5000||p.t<=prev.t)window=[];
  else{const dt=p.t-prev.t;observedMs+=dt;integral+=(p.y+prev.y)/2*dt;}
  window.push(p);window=window.filter(x=>fixTime(p)-fixTime(x)<=3000);
  for(let j=window.length-2;j>=0;j--)if(fixTime(p)-fixTime(window[j])>=1000){
   const candidate=Math.min(...window.slice(j).map(x=>x.y));top=Math.max(top??candidate,candidate);break;
  }
 }
 return {top,average:observedMs>0?integral/observedMs:null,observedMs,values};
}
