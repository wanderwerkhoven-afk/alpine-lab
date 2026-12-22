import {haversine} from '../physics/metrics.ts';
import {AREAS} from './weather.ts';

const anchors = [
 // Preunegg Jet valley station is an access point for Reiteralm.
 {name:'Reiteralm',latitude:47.374722,longitude:13.613561,radiusM:4000},
 ...AREAS.map(({name,lat,lon})=>({name,latitude:lat,longitude:lon,radiusM:3000})),
 // The two Flachauwinkl valley entrances serve different ski areas.
 {name:'Shuttleberg Flachauwinkl–Kleinarl',latitude:47.29691,longitude:13.39209,radiusM:2400},
 {name:'Zauchensee-Flachauwinkl',latitude:47.29443,longitude:13.39909,radiusM:2500},
 {name:'Zauchensee-Flachauwinkl',latitude:47.28681,longitude:13.44176,radiusM:3500},
];

export function liveSkiArea(latitude:number,longitude:number,accuracyM:number):string|undefined {
 if(!Number.isFinite(accuracyM)||accuracyM<0||accuracyM>300)return;
 const candidates=anchors
  .map(anchor=>({...anchor,distance:haversine({latitude,longitude},anchor)}))
  .sort((a,b)=>a.distance-b.distance);
 const closest=candidates[0];
 if(!Number.isFinite(closest.distance)||closest.distance+accuracyM>closest.radiusM)return;
 const other=candidates.find(candidate=>candidate.name!==closest.name);
 if(other&&other.distance-closest.distance<=Math.max(100,accuracyM*2))return;
 return closest.name;
}
