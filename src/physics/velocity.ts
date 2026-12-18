import type {Position} from '../sensors/types.ts';
import {haversine,finite} from './metrics.ts';

export const SPEED_MAX_AGE_MS=5000;
export const SPEED_POSITION_ACCURACY_M=15;
const MAX_SPEED_MPS=60; // generous prototype sanity limit; not a certified physical bound
export type SpeedSource='system'|'position';
export type SpeedReading={mps:number;source:SpeedSource;fixTimestampMs:number;breakBefore:boolean};
type Result={reading:SpeedReading|null;ignored:boolean};
const goodPosition=(p:Position)=>p.quality==='accepted'&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180&&Number.isFinite(p.accuracyM)&&p.accuracyM>=0&&p.accuracyM<=30;
export const speedSourceLabel=(source:SpeedSource)=>source==='system'?'iOS/browser · gefilterd':'Positieverschil · schatting';

// Horizontal speed only. Accuracy of the coordinate is NOT speed accuracy.
// The browser provides no speed-specific accuracy or independent GNSS raw measurements.
export class VelocityEngine{
 private lastFix:number|null=null;
 private anchor:Position|null=null;
 private reading:SpeedReading|null=null;
 private rawWindow:number[]=[];
 private peakWindow:SpeedReading[]=[];
 peakMps:number|null=null;
 reset(){this.lastFix=null;this.anchor=null;this.reading=null;this.rawWindow=[];this.peakWindow=[];}
 current(now:number):SpeedReading|null{
  return this.reading&&now-this.reading.fixTimestampMs>=-1000&&now-this.reading.fixTimestampMs<=SPEED_MAX_AGE_MS?this.reading:null;
 }
 update(p:Position):Result{
  const time=p.fixTimestampMs,age=p.timestampMs-time;
  if(p.quality==='duplicate'||p.quality==='out_of_order'||(this.lastFix!==null&&time<=this.lastFix))return {reading:null,ignored:true};
  if(!Number.isFinite(age)||age> SPEED_MAX_AGE_MS||age< -1000||p.quality==='stale'){
   this.reset();return {reading:null,ignored:false};
  }
  // Conservative quality gate: position accuracy is not speed accuracy, but
  // the real ski recording showed a sustained false speed during a poor fix.
  if(p.quality!=='accepted'||!Number.isFinite(p.accuracyM)||p.accuracyM<0||p.accuracyM>SPEED_POSITION_ACCURACY_M){this.reset();return {reading:null,ignored:false};}
  if(this.lastFix!==null&&time-this.lastFix>SPEED_MAX_AGE_MS)this.reset();
  this.lastFix=time;
  let source:SpeedSource='system',raw=finite(p.speedMps);
  if(raw===null||raw<0||raw>MAX_SPEED_MPS){
   source='position';raw=null;
   let awaitingPosition=false;
   if(goodPosition(p)){
    if(this.anchor){
     const dt=(time-this.anchor.fixTimestampMs)/1000;
     if(dt>=2&&dt<=6){
      const d=haversine(this.anchor,p);
      // Do not turn position jitter into a fabricated nonzero speed (or zero).
      if(d>Math.max(3,Math.hypot(this.anchor.accuracyM,p.accuracyM))&&d/dt<=MAX_SPEED_MPS)raw=d/dt;
      if(raw!==null||dt>=6)this.anchor=p;else awaitingPosition=true;
     }else if(dt>6)this.anchor=p;else awaitingPosition=true;
    }else {this.anchor=p;awaitingPosition=true;}
   }else this.anchor=null;
   if(raw===null&&awaitingPosition&&this.reading?.source==='position'&&this.current(p.timestampMs))return {reading:null,ignored:true};
  }else if(goodPosition(p))this.anchor=p;
  else this.anchor=null;
  if(raw===null){this.reading=null;this.rawWindow=[];this.peakWindow=[];return {reading:null,ignored:false};}
  const prev=this.reading;
  const fresh=!prev||prev.source!==source||time-prev.fixTimestampMs>SPEED_MAX_AGE_MS;
  if(fresh){this.rawWindow=[];this.peakWindow=[];}
  // Causal median of up to three system observations. Fallback already averages across time.
  this.rawWindow.push(raw);if(this.rawWindow.length>3)this.rawWindow.shift();
  const values=[...this.rawWindow].sort((a,b)=>a-b);
  const mps=source==='system'&&values.length===3?values[1]:raw;
  const reading={mps,source,fixTimestampMs:time,breakBefore:fresh};
  this.reading=reading;
  // A record needs at least two consecutive observations spanning 1 s;
  // the minimum over that interval avoids counting a solitary spike.
  this.peakWindow.push(reading);
  this.peakWindow=this.peakWindow.filter(x=>time-x.fixTimestampMs<=3000);
  for(let i=this.peakWindow.length-2;i>=0;i--){
   if(time-this.peakWindow[i].fixTimestampMs>=1000){
    const candidate=Math.min(...this.peakWindow.slice(i).map(x=>x.mps));
    this.peakMps=Math.max(this.peakMps??candidate,candidate);break;
   }
  }
  return {reading,ignored:false};
 }
}
