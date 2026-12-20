import {dateKey,type CachedWeather,type WeatherArea,type WeatherModel} from './weather.ts';
const HOUR=3600000;
export type SnowLevel={depthCm:number|null;fresh24hCm:number|null;depthTime:number|null};
export type SnowModelSnapshot={source:'open-meteo';fetchedAt:number;referenceTime:number;valley:SnowLevel;mountain:SnowLevel};
export type ResortReport={source:'manual';date:string;enteredAt:number;valleyCm:number|null;mountainCm:number|null;freshCm:number|null;quality:string;openLifts:number|null;totalLifts:number|null;openPisteKm:number|null};
export type SnowSnapshot={areaId:string;sessionDate:string;model?:SnowModelSnapshot;report?:ResortReport};
const number=(n:unknown):number|null=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:null;
// Snow depth is metres; hourly snowfall is centimetres during the preceding hour.
export function snowLevel(model:WeatherModel,at:number):SnowLevel{
 const h=model.hourly, hour=Math.floor(at/HOUR)*HOUR;let depthCm:number|null=null,depthTime:number|null=null;
 for(let i=0;i<h.time.length;i++){
  const t=h.time[i]*1000,v=number(h.snow_depth?.[i]);if(t<=at&&t>=at-2*HOUR&&v!==null&&(depthTime===null||t>depthTime)){depthTime=t;depthCm=v*100}
 }
 const values=new Map<number,number>();for(let i=0;i<h.time.length;i++){const t=h.time[i]*1000,v=number(h.snowfall?.[i]);if(t>hour-24*HOUR&&t<=hour&&v!==null)values.set(t,v)}
 let fresh24hCm:number|null=0;for(let i=0;i<24;i++){const v=values.get(hour-i*HOUR);if(v===undefined){fresh24hCm=null;break}fresh24hCm+=v}
 return {depthCm,fresh24hCm,depthTime};
}
export function makeSnowModel(c:CachedWeather,at:number):SnowModelSnapshot|undefined{
 const valley=snowLevel(c.data.valley,at),mountain=snowLevel(c.data.mountain,at);
 if([valley.depthCm,valley.fresh24hCm,mountain.depthCm,mountain.fresh24hCm].every(x=>x===null))return;
 return {source:'open-meteo',fetchedAt:c.fetchedAt,referenceTime:at,valley,mountain};
}
export function forecastSnow24h(model:WeatherModel,at:number):number|null{
 const hour=Math.floor(at/HOUR)*HOUR;const h=model.hourly,values=new Map<number,number>();
 for(let i=0;i<h.time.length;i++){const t=h.time[i]*1000,v=number(h.snowfall?.[i]);if(t>hour&&t<=hour+24*HOUR&&v!==null)values.set(t,v)}
 let sum=0;for(let i=1;i<=24;i++){const v=values.get(hour+i*HOUR);if(v===undefined)return null;sum+=v}return sum;
}
const key=(areaId:string,date:string)=>'alpine-resort-report-v1:'+areaId+':'+date;
export function readResortReport(area:WeatherArea,date:string):ResortReport|undefined{try{const r=JSON.parse(localStorage.getItem(key(area.id,date))??'null');return r?.source==='manual'&&r.date===date?r:undefined}catch{return undefined}}
export function saveResortReport(area:WeatherArea,r:ResortReport){localStorage.setItem(key(area.id,r.date),JSON.stringify(r))}
export function parseReport(date:string,fields:Record<string,string>,now=Date.now()):ResortReport{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>dateKey(now))throw Error('Kies een geldige rapportdatum.');
 const get=(k:string)=>{const s=fields[k]?.trim();if(!s)return null;const n=Number(s.replace(',','.'));if(!Number.isFinite(n)||n<0)throw Error('Gebruik positieve waarden of laat onbekend leeg.');return n};
 const result:ResortReport={source:'manual',date,enteredAt:now,valleyCm:get('valleyCm'),mountainCm:get('mountainCm'),freshCm:get('freshCm'),quality:(fields.quality??'').trim().slice(0,100),openLifts:get('openLifts'),totalLifts:get('totalLifts'),openPisteKm:get('openPisteKm')};
 if([result.openLifts,result.totalLifts].some(x=>x!==null&&!Number.isInteger(x))||result.openLifts!==null&&result.totalLifts!==null&&result.openLifts>result.totalLifts)throw Error('Controleer het aantal liften.');
 if([result.valleyCm,result.mountainCm,result.freshCm,result.openLifts,result.totalLifts,result.openPisteKm].every(x=>x===null)&&!result.quality)throw Error('Vul minimaal één gegeven in.');
 return result;
}
export function snapshotFor(area:WeatherArea,at:number,model?:SnowModelSnapshot,report?:ResortReport):SnowSnapshot|undefined{
 const sessionDate=dateKey(at),validReport=report?.date===sessionDate?report:undefined;if(!model&&!validReport)return;
 return{areaId:area.id,sessionDate,...(model?{model}:{}),...(validReport?{report:validReport}:{})};
}
// Keep the first recorded model estimate; a later explicitly entered piste report can be corrected.
export function mergeSnowSnapshot(old:SnowSnapshot|undefined,next:SnowSnapshot):SnowSnapshot{
 if(!old||old.areaId!==next.areaId||old.sessionDate!==next.sessionDate)return next;
 return {...old,model:old.model??next.model,report:next.report&&(!old.report||next.report.enteredAt>=old.report.enteredAt)?next.report:old.report};
}
