import type {RoutePoint} from '../analytics/session.ts';
import type {Position} from '../sensors/types.ts';
export type LiveGapEvent={label:string;t:number};
// Preserve original accepted fixes and lifecycle evidence. These fields
// authorize map matching only, not extra GPS measurements or ski time.
export function liveGpsPoint(s:Position,previous:RoutePoint|undefined,broken:boolean,events:readonly LiveGapEvent[]):RoutePoint{
 const p:RoutePoint={lat:s.latitude,lon:s.longitude,elapsedMs:s.elapsedMs,breakBefore:broken,gpsAccuracyM:s.accuracyM,gpsAltitudeM:s.altitudeM??undefined,reportedSpeedMps:s.speedMps};
 const start=previous?.elapsedMs,end=s.elapsedMs;
 if(start===undefined||!broken||end<=start)return p;
 const relevant=events.filter(e=>e.t>=start&&e.t<=end);
 if(relevant.some(e=>['start','stop','pause','resume','recording_recovered'].includes(e.label)))return p;
 const hide=relevant.find(e=>e.label==='page_hidden'),show=relevant.find(e=>e.label==='page_visible'&&hide&&e.t>hide.t);
 if(hide&&show&&end-start>=5000&&end-start<=1200000&&hide.t-start<=20000&&end-show.t<=30000)p.backgroundLiftFromMs=start;
 else if(!relevant.some(e=>e.label==='page_hidden'||e.label==='page_visible')&&end-start<=180000)p.mapLiftGapFromMs=start;
 return p;
}
