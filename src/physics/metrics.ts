import type {Vec,Position} from '../sensors/types.ts';
export const G0=9.80665;
export function finite(value:unknown):number|null{return typeof value==='number' && Number.isFinite(value)?value:null;}
export function gLoad(v:Vec):number|null {
 const {x,y,z}=v;
 return x===null||y===null||z===null||![x,y,z].every(Number.isFinite)?null:Math.hypot(x,y,z)/G0;
}
export function haversine(a:Pick<Position,'latitude'|'longitude'>,b:Pick<Position,'latitude'|'longitude'>):number {
 const rad=Math.PI/180, dLat=(b.latitude-a.latitude)*rad,dLon=(b.longitude-a.longitude)*rad;
 const h=Math.sin(dLat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dLon/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
export function segmentDistance(a:Position|null,b:Position):number|null {
 if(!a || a.accuracyM<0 || b.accuracyM<0 || a.accuracyM>30 || b.accuracyM>30) return null;
 const dt=(b.fixTimestampMs-a.fixTimestampMs)/1000;
 if(dt<=0 || dt>15) return null;
 const d=haversine(a,b);
 if(d/dt>60) return null;
 return d;
}
export function sampleRate(intervals:number[]):number|null {
 const valid=intervals.filter(x=>Number.isFinite(x)&&x>0&&x<=1000);
 return valid.length?1000/(valid.reduce((a,b)=>a+b,0)/valid.length):null;
}
