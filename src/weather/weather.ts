export type WeatherArea={id:string;name:string;lat:number;lon:number;valley:number;mountain:number;bergfex:string;reportUrl:string};
export const AREAS:WeatherArea[]=[
 {id:'snow-space',name:'Snow Space Salzburg',lat:47.33,lon:13.33,valley:950,mountain:2000,bergfex:'https://www.bergfex.at/flachau/',reportUrl:'https://www.snow-space.com/de/winter/informationen-skigebiet/live/schneehoehen-flachau-wagrain-st.johann'},
 {id:'shuttleberg',name:'Shuttleberg Flachauwinkl–Kleinarl',lat:47.28,lon:13.33,valley:1000,mountain:1980,bergfex:'https://www.bergfex.at/kleinarl-flachauwinkl/',reportUrl:'https://www.wagrain-kleinarl.at/de/winter/skifahren-snowboarden/pistenstatus.html'}
];
export type Series={time:number[];[key:string]:(number|null)[]};
export type WeatherModel={current?:Record<string,number|null>;hourly:Series;daily?:Series};
export type WeatherData={valley:WeatherModel;mountain:WeatherModel};
export type WeatherLevel=keyof WeatherData;
export const WEATHER_LEVEL_LABELS:Record<WeatherLevel,string>={valley:'dal',mountain:'berg'};
export function forecastForLevel(data:WeatherData,level:WeatherLevel){return {model:data[level],label:WEATHER_LEVEL_LABELS[level]}}
export type CachedWeather={fetchedAt:number;data:WeatherData};
export type WeatherRequest={area:WeatherArea;start?:number;end?:number};
const HOUR=3600000, DAY=24*HOUR, PREFIX='alpine-weather-v1:', SCHEMA='snow2:';
export function dateKey(ms:number){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Vienna',year:'numeric',month:'2-digit',day:'2-digit'}).format(ms)}
export function requestKey(r:WeatherRequest){return r.area.id+(r.start===undefined?':forecast':':history:'+dateKey(r.start)+':'+dateKey(r.end??r.start))}
export function cacheKey(r:WeatherRequest){return PREFIX+SCHEMA+requestKey(r)}
export function getSelectedArea():WeatherArea{try{return AREAS.find(a=>a.id===localStorage.getItem(PREFIX+'area'))??AREAS[0]}catch{return AREAS[0]}}
export function saveSelectedArea(id:string){try{localStorage.setItem(PREFIX+'area',id)}catch{/* storage unavailable */}}
export function readWeather(r:WeatherRequest):CachedWeather|null{try{const x=JSON.parse(localStorage.getItem(cacheKey(r))??'null');return x&&Number.isFinite(x.fetchedAt)&&validModel(x.data?.mountain)&&validModel(x.data?.valley)?x:null}catch{return null}}
export function isFresh(r:WeatherRequest,c:CachedWeather,now=Date.now()){return now-c.fetchedAt<(r.start===undefined?30*60000:(r.end??r.start)<now-7*DAY?30*DAY:6*HOUR)}
function storeWeather(r:WeatherRequest,c:CachedWeather){try{localStorage.setItem(cacheKey(r),JSON.stringify(c));const keys=Object.keys(localStorage).filter(k=>k.startsWith(PREFIX)&&k!==PREFIX+'area').map(k=>({k,t:JSON.parse(localStorage.getItem(k)??'null')?.fetchedAt??0})).sort((a,b)=>b.t-a.t);for(const {k} of keys.slice(24))localStorage.removeItem(k)}catch{/* quota or privacy mode */}}
function validModel(x:unknown):x is WeatherModel {return !!x&&typeof x==='object'&&Array.isArray((x as WeatherModel).hourly?.time)&&Array.isArray((x as WeatherModel).hourly?.temperature_2m)}
export function weatherUrl(r:WeatherRequest,now=Date.now()){
 const {area:a,start,end}=r;
 const hourly='temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,snowfall,snow_depth';
 const q=new URLSearchParams({latitude:a.lat+','+a.lat,longitude:a.lon+','+a.lon,elevation:a.valley+','+a.mountain,timezone:'Europe/Vienna',timeformat:'unixtime',wind_speed_unit:'kmh',hourly});
 let endpoint='https://api.open-meteo.com/v1/forecast';
 if(start===undefined){q.set('past_days','1');q.set('current','temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m');q.set('daily','temperature_2m_max,temperature_2m_min,snowfall_sum,sunshine_duration,weather_code');q.set('forecast_days','5')}
 else{
  const until=end??start;
  if(!Number.isFinite(start)||!Number.isFinite(until)||until<start||until-start>7*DAY||start>now)throw Error('Geen geldig weerinterval.');
  q.set('start_date',dateKey(start-DAY));q.set('end_date',dateKey(Math.min(until,now)));
  if(start<now-7*DAY)endpoint='https://historical-forecast-api.open-meteo.com/v1/forecast';
 }
 return endpoint+'?'+q;
}
const pending=new Map<string,Promise<CachedWeather>>();
export function fetchWeather(r:WeatherRequest,force=false):Promise<CachedWeather>{
 const old=readWeather(r);if(!force&&old&&isFresh(r,old))return Promise.resolve(old);
 const key=cacheKey(r),existing=pending.get(key);if(existing)return existing;
 const task=(async()=>{const res=await fetch(weatherUrl(r),{signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('Weerbron tijdelijk niet beschikbaar.');const data:unknown=await res.json();if(!Array.isArray(data)||data.length!==2||!data.every(validModel))throw Error('Onvolledige weerdata.');const c={fetchedAt:Date.now(),data:{valley:data[0],mountain:data[1]}};storeWeather(r,c);return c})().finally(()=>pending.delete(key));
 pending.set(key,task);return task;
}
export function identifyArea(route:{lat:number;lon:number}[]):WeatherArea|undefined{
 const points=route.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon));if(!points.length)return;
 const step=Math.max(1,Math.floor(points.length/100));const sample=points.filter((_,i)=>i%step===0);
 const distances=AREAS.map(a=>({a,d:sample.map(p=>111*Math.hypot(p.lat-a.lat,(p.lon-a.lon)*Math.cos(a.lat*Math.PI/180))).sort((a,b)=>a-b)[Math.floor(sample.length/2)]})).sort((a,b)=>a.d-b.d);
 return distances[0].d<=8?distances[0].a:undefined;
}
export function weatherLabel(code:number|null|undefined):{icon:string;label:string}{
 if(code===null||code===undefined||!Number.isFinite(code))return{icon:'—',label:'Onbekend'};
 if(code===0)return{icon:'☀️',label:'Helder'};if(code<=2)return{icon:'🌤️',label:'Half bewolkt'};if(code===3)return{icon:'☁️',label:'Bewolkt'};if(code<=48)return{icon:'🌫️',label:'Mist'};if((code>=71&&code<=77)||code===85||code===86)return{icon:'❄️',label:'Sneeuw'};if(code>=95)return{icon:'⛈️',label:'Onweer'};return{icon:'🌧️',label:'Neerslag'};
}
export function activeWeatherHours(model:WeatherModel,start:number,end:number,pauses:{start:number;end:number}[]){
 const h=model.hourly, rows:{time:number;temperature:number;gust:number|null;code:number|null}[]=[];
 for(let i=0;i<h.time.length;i++){
  const t=h.time[i]*1000, lo=Math.max(t,start),hi=Math.min(t+HOUR,end);if(hi<=lo)continue;
  const overlaps=pauses.map(p=>[Math.max(lo,start+p.start),Math.min(hi,start+p.end)]).filter(p=>p[1]>p[0]).sort((a,b)=>a[0]-b[0]);let covered=0,last=lo;
  for(const [a,b] of overlaps){covered+=Math.max(0,b-Math.max(a,last));last=Math.max(last,b)}
  const temp=h.temperature_2m?.[i];if(hi-lo<=covered||temp==null||!Number.isFinite(temp))continue;
  rows.push({time:t,temperature:temp,gust:h.wind_gusts_10m?.[i]??null,code:h.weather_code?.[i]??null})
 }
 return rows;
}
