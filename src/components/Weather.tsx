import {DashboardSnow,SessionSnow} from './SnowConditions.tsx';
import React,{useEffect,useMemo,useState} from 'react';
import {AREAS,dateKey,activeWeatherHours,fetchWeather,forecastForLevel,identifyArea,readWeather,requestKey,weatherLabel,type CachedWeather,type WeatherArea,type WeatherLevel,type WeatherModel,type WeatherRequest} from '../weather/weather.ts';
import type {Session} from '../sensors/types.ts';
import type {Analysis} from '../analytics/session.ts';

const fmt=(n:number|null|undefined,unit='')=>n!=null&&Number.isFinite(n)?Math.round(n)+unit:'—';
const localTime=(ms:number)=>new Date(ms).toLocaleTimeString('nl-NL',{timeZone:'Europe/Vienna',hour:'2-digit',minute:'2-digit'});
const weekday=(s:number)=>new Date(s*1000).toLocaleDateString('nl-NL',{timeZone:'Europe/Vienna',weekday:'short',day:'numeric'});
function useWeather(request:WeatherRequest|null,enabled:boolean){
 const key=request?requestKey(request):'';
 const [state,setState]=useState<{key:string;value:CachedWeather|null;loading:boolean;error:boolean}>({key:'',value:null,loading:false,error:false});
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let alive=true;
  const cached=request?readWeather(request):null;
  setState({key,value:cached,loading:!!request&&enabled&&!cached,error:false});
  if(request&&enabled)fetchWeather(request,refresh>0).then(value=>{if(alive)setState({key,value,loading:false,error:false})}).catch(()=>{if(alive)setState({key,value:cached,loading:false,error:true})});
  return()=>{alive=false};
 },[key,enabled,refresh]);
 useEffect(()=>{if(!enabled||!request||request.start!==undefined)return;const timer=window.setInterval(()=>{if(!document.hidden)setRefresh(v=>v+1)},2*3600000);return()=>window.clearInterval(timer)},[key,enabled]);
 const result=state.key===key?state:{value:request?readWeather(request):null,loading:!!request&&enabled,error:false};
 return {...result,refresh:()=>setRefresh(v=>v+1)};
}
function AreaSelect({value,onChange,placeholder=false}:{value:string;onChange:(id:string)=>void;placeholder?:boolean}){
 return <select className="weather-select" aria-label="Skigebied" value={value} onChange={e=>onChange(e.target.value)}>{placeholder&&<option value="">Kies skigebied</option>}{AREAS.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>;
}
function Current({model,title,height,selected,onSelect}:{model:WeatherModel;title:string;height:number;selected:boolean;onSelect:()=>void}){
 const c=model.current, w=weatherLabel(c?.weather_code);
 return <button type="button" className={'weather-level '+(title==='Berg'?'weather-level-summit':'weather-level-valley')} aria-pressed={selected} aria-label={'Weersverwachting '+title.toLowerCase()} onClick={onSelect}>
  <span className="weather-level-top"><strong>{title}</strong><span>{height.toLocaleString('nl-NL')} m</span></span>
  <span className="weather-reading">
   <strong className="weather-temp">{fmt(c?.temperature_2m,'°')}</strong>
   <span className="weather-current-icon" aria-hidden="true">{w.icon}</span>
  </span>
  <span className="weather-description">{w.label}</span>
  <span className="weather-metrics">
   <span>Gevoel <b>{fmt(c?.apparent_temperature,'°')}</b></span>
   <span>Wind <b>{fmt(c?.wind_speed_10m,' km/u')}</b></span>
   <span>Vlagen <b>{fmt(c?.wind_gusts_10m,' km/u')}</b></span>
  </span>
 </button>;
}
function ForecastDays({model}:{model:WeatherModel}){
 const d=model.daily;if(!d)return null;
 return <div className="weather-days">{d.time.map((t,i)=>{if(dateKey(t*1000)<dateKey(Date.now()))return null;const w=weatherLabel(d.weather_code?.[i]);return <div className="weather-day" key={t}><span>{weekday(t)}</span><span className="weather-day-icon" title={w.label}>{w.icon}</span><strong>{fmt(d.temperature_2m_min?.[i],'°')} / {fmt(d.temperature_2m_max?.[i],'°')}</strong><span>❄ {fmt(d.snowfall_sum?.[i],' cm')}</span><span>☀ {d.sunshine_duration?.[i]!=null?fmt(d.sunshine_duration[i]!/3600,' u'):'—'}</span></div>})}</div>;
}
function Hourly({model,label,compact=false}:{model:WeatherModel;label:string;compact?:boolean}){
 const now=Date.now(),h=model.hourly,c=model.current;
 const upcoming=h.time.flatMap((time,i)=>time*1000>now?[{
  key:time,label:localTime(time*1000),code:h.weather_code?.[i],temp:h.temperature_2m?.[i],gust:h.wind_gusts_10m?.[i],
 }]:[]).slice(0,12);
 const current=c?[{
  key:'current',label:c.time!=null&&now-c.time*1000>3600000?'Laatst':'Nu',
  code:c.weather_code,temp:c.temperature_2m,gust:c.wind_gusts_10m,
 }]:[];
 const readings=[...current,...upcoming];
 if(!readings.length)return <p className="hint">Geen uurlijkse weersverwachting beschikbaar.</p>;
 return <ul className={'weather-hour-strip'+(compact?' compact':'')} aria-label={"Uurlijkse weersverwachting · "+label}>
  {readings.map(({key,label,code,temp,gust})=>{
   const weather=weatherLabel(code);
   return <li key={key} className={key==='current'?'weather-hour-current':undefined}>
    <span>{label}</span>
    <span className="weather-hour-icon" role="img" aria-label={weather.label} title={weather.label}>{weather.icon}</span>
    <strong>{fmt(temp,'°')}</strong>
    {!compact&&<small>{fmt(gust,' km/u')}</small>}
   </li>;
  })}
 </ul>;
}
function Sources({area,cached}:{area:WeatherArea;cached?:CachedWeather|null}){
 return <div className="weather-source"><a href={area.bergfex} target="_blank" rel="noopener noreferrer">Bergfex · sneeuwbericht, liften & webcams ↗</a><p className="hint">Modelgegevens: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · representatieve hoogtes{cached?' · opgehaald '+new Date(cached.fetchedAt).toLocaleString('nl-NL',{timeZone:'Europe/Vienna',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''}</p></div>;
}
export function WeatherDashboard({area,onAreaChange,level,onLevelChange,compact=false,enabled,onOpen,onBack}:{area:WeatherArea;onAreaChange:(area:WeatherArea)=>void;level:WeatherLevel;onLevelChange:(level:WeatherLevel)=>void;compact?:boolean;enabled:boolean;onOpen?:()=>void;onBack?:()=>void}){
 const r=useWeather({area},enabled);const c=r.value;
 const forecast=c?forecastForLevel(c.data,level):null;
 const change=(id:string)=>{const next=AREAS.find(a=>a.id===id);if(next)onAreaChange(next);};
 return <>{!compact&&<div className="section-title"><h2 className="page-title">Bergweer</h2><button onClick={onBack}>Terug</button></div>}<section className="panel weather-panel weather-dashboard"><div className="section-title weather-heading"><h2>{compact?'Bergweer':'Vandaag'}</h2>{compact?<button className="weather-forecast-link" onClick={onOpen}>Verwachting <span aria-hidden="true">↗</span></button>:<button className="text-button" disabled={!enabled||r.loading} onClick={r.refresh}>Vernieuwen</button>}</div><AreaSelect value={area.id} onChange={change}/>{c?<div className="weather-levels"><Current model={c.data.valley} title="Dal" height={area.valley} selected={level==='valley'} onSelect={()=>onLevelChange('valley')}/><Current model={c.data.mountain} title="Berg" height={area.mountain} selected={level==='mountain'} onSelect={()=>onLevelChange('mountain')}/></div>:<p className="hint">{r.loading?'Weer ophalen…':!enabled?'Weer ophalen gepauzeerd tijdens de opname.':'Weer momenteel niet beschikbaar.'}</p>}{r.error&&c&&<p className="hint">Offline of bron niet bereikbaar · laatst opgeslagen weer.</p>}{r.error&&!c&&<button disabled={!enabled} onClick={r.refresh}>Probeer opnieuw</button>}{forecast&&<div className="weather-hour-panel"><h3 aria-live="polite">Komende uren · {forecast.label}</h3><Hourly key={level} model={forecast.model} label={forecast.label} compact={compact}/></div>}{!compact&&forecast&&<><h3>5 dagen · {forecast.label}</h3><ForecastDays key={level} model={forecast.model}/></>}<DashboardSnow key={area.id} area={area} cached={c} compact={compact} enabled={enabled}/><Sources area={area} cached={c}/></section></>;
}
export function SessionWeather({session,analysis,enabled}:{session:Session;analysis:Analysis;enabled:boolean}){
 const matched=useMemo(()=>identifyArea(analysis.route),[analysis.route]);
 const [choice,setChoice]=useState<string|undefined>();
 const area=AREAS.find(a=>a.id===(choice??matched?.id));const end=session.startedAt+analysis.elapsedMs;
 const request=area&&analysis.elapsedMs>0?{area,start:session.startedAt,end}:null;
 const r=useWeather(request,enabled);
 const c=r.value;const rows=c?activeWeatherHours(c.data.mountain,session.startedAt,end,analysis.pauseIntervals):[];
 const valley=c?activeWeatherHours(c.data.valley,session.startedAt,end,analysis.pauseIntervals):[];
 const mean=(values:typeof rows)=>values.length?values.reduce((sum,v)=>sum+v.temperature,0)/values.length:null;
 const gusts=rows.flatMap(v=>v.gust==null||!Number.isFinite(v.gust)?[]:[v.gust]);
 return <section className="panel weather-panel"><div className="section-title"><h2>Weer tijdens je sessie</h2>{area&&<button className="text-button" onClick={r.refresh} disabled={!enabled||r.loading}>Vernieuwen</button>}</div><AreaSelect value={area?.id??''} onChange={setChoice} placeholder/>{!area?<p className="hint">Kies je skigebied om historisch bergweer te bekijken.</p>:rows.length?<><div className="weather-session-metrics"><div><span>Gem. dal</span><strong>{fmt(mean(valley),'°')}</strong></div><div><span>Gem. berg</span><strong>{fmt(mean(rows),'°')}</strong></div><div><span>Max. windvlaag</span><strong>{fmt(gusts.length?Math.max(...gusts):null,' km/u')}</strong></div></div><div className="weather-hours">{rows.map(v=><div key={v.time}><span>{localTime(v.time)}</span><span title={weatherLabel(v.code).label}>{weatherLabel(v.code).icon}</span><b>{fmt(v.temperature,'°')}</b></div>)}</div><p className="hint">Uurlijkse modelschattingen · volledig gepauzeerde uren uitgesloten · geen meting op je exacte route.</p></>:<p className="hint">{r.loading?'Historisch weer ophalen…':!enabled?'Weer ophalen gepauzeerd tijdens de opname.':'Geen historische weerdata beschikbaar.'}</p>}{r.error&&c&&<p className="hint">Laatst opgeslagen weer · bron niet bereikbaar.</p>}{area&&<SessionSnow key={session.id+area.id} session={session} analysis={analysis} area={area} cached={c} enabled={enabled}/>}{area&&<Sources area={area} cached={c}/>}</section>;
}
