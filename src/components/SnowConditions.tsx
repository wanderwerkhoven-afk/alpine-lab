import React,{useEffect,useState} from 'react';
import {dateKey,type CachedWeather,type WeatherArea,type WeatherModel} from '../weather/weather.ts';
import {forecastSnow24h,makeSnowModel,parseReport,readResortReport,saveResortReport,type ResortReport,type SnowModelSnapshot,type SnowSnapshot} from '../weather/snow.ts';
import {captureSessionSnow,getSessionSnow,saveSessionResortReport} from '../storage/db.ts';
import type {Session} from '../sensors/types.ts';
import type {Analysis} from '../analytics/session.ts';
const format=(v:number|null|undefined,unit=' cm')=>v==null||!Number.isFinite(v)?'—':Math.round(v*10)/10+unit;
const localDate=(ms:number)=>new Date(ms).toLocaleString('nl-NL',{timeZone:'Europe/Vienna',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function SnowBars({valley,mountain}:{valley:number|null|undefined;mountain:number|null|undefined}){
 const max=Math.max(valley??0,mountain??0,1);
 return <div className="snow-bars">{[{name:'Dal',value:valley},{name:'Berg',value:mountain}].map(({name,value})=><div key={name}><span>{name}</span><div className="snow-bar"><i style={{width:((value??0)/max*100)+'%'}}/></div><b>{format(value)}</b></div>)}</div>;
}
function ModelSnow({model,forecast,session=false}:{model?:SnowModelSnapshot;forecast?:WeatherModel;session?:boolean}){
 if(!model&&!forecast)return <p className="hint">Geen modelgegevens over sneeuw beschikbaar.</p>;
 const upcoming=forecast?forecastSnow24h(forecast,Date.now()):null;
 return <div className="snow-block"><h3>{session?'Sneeuwdek bij sessiestart':'Sneeuwdek · model'}</h3><SnowBars valley={model?.valley.depthCm} mountain={model?.mountain.depthCm}/><div className="snow-stats"><div><span>Nieuwe sneeuw berg · vorige 24 u</span><strong>{format(model?.mountain.fresh24hCm)}</strong></div>{!session&&<div><span>Verwacht berg · komende 24 u</span><strong>{format(upcoming)}</strong></div>}</div><p className="hint">Open-Meteo · geschat natuurlijk sneeuwdek, geen piste- of kunstsneeuwmeting.{model?' Referentie '+localDate(model.referenceTime)+'.':''}</p></div>;
}
const fields=[['valleyCm','Sneeuw dal (cm)'],['mountainCm','Sneeuw berg (cm)'],['freshCm','Verse sneeuw (cm)'],['openLifts','Open liften'],['totalLifts','Liftentotaal'],['openPisteKm','Open pistes (km)'],['quality','Sneeuwkwaliteit']] as const;
function Report({area,date,report,onSave,editable=true}:{area:WeatherArea;date:string;report?:ResortReport;onSave:(r:ResortReport)=>Promise<void>;editable?:boolean}){
 const [edit,setEdit]=useState(false),[values,setValues]=useState<Record<string,string>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const startEdit=()=>{setValues(Object.fromEntries(fields.map(([k])=>[k,String(report?.[k]??'')])));setError('');setEdit(true)};
 const save=async()=>{setBusy(true);setError('');try{await onSave(parseReport(date,values));setEdit(false)}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}};
 return <div className="snow-block"><div className="section-title"><h3>Pistebericht</h3>{editable&&!edit&&<button className="text-button" onClick={startEdit}>{report?'Aanpassen':'Toevoegen'}</button>}</div>{report?<><SnowBars valley={report.valleyCm} mountain={report.mountainCm}/><div className="snow-stats"><div><span>Verse sneeuw</span><strong>{format(report.freshCm)}</strong></div><div><span>Open liften</span><strong>{format(report.openLifts,'')}{report.totalLifts!=null?' / '+report.totalLifts:''}</strong></div><div><span>Open pistes</span><strong>{format(report.openPisteKm,' km')}</strong></div>{report.quality&&<div><span>Conditie</span><strong>{report.quality}</strong></div>}</div><p className="hint">Handmatig vastgelegd · rapportdatum {report.date}</p></>:<p className="hint">Geen lokaal pistebericht voor {date}. Open het officiële bericht om de condities te bekijken.</p>}<a className="snow-report-link" href={area.reportUrl} target="_blank" rel="noopener noreferrer">Officieel sneeuwbericht & liftstatus ↗</a>{edit&&<form className="snow-form" onSubmit={e=>{e.preventDefault();void save()}}>{fields.map(([k,label])=><label key={k}>{label}<input type={k==='quality'?'text':'number'} min={k==='quality'?undefined:0} step={k==='openLifts'||k==='totalLifts'?1:'any'} inputMode={k==='quality'?'text':'decimal'} value={values[k]??''} onChange={e=>setValues(v=>({...v,[k]:e.target.value}))} placeholder="Onbekend"/></label>)}{error&&<p role="alert">{error}</p>}<div className="actions"><button type="button" disabled={busy} onClick={()=>setEdit(false)}>Annuleren</button><button type="submit" className="primary" disabled={busy}>Opslaan</button></div></form>}</div>;
}
export function DashboardSnow({area,cached,compact,enabled}:{area:WeatherArea;cached:CachedWeather|null;compact:boolean;enabled:boolean}){
 const date=dateKey(Date.now());const [report,setReport]=useState(()=>readResortReport(area,date));
 useEffect(()=>{setReport(readResortReport(area,date))},[area.id,date]);
 const model=cached?makeSnowModel(cached,Date.now()):undefined;
 if(compact)return <div className="snow-block"><h3>Sneeuwdek · {report?'pistebericht':'model'}</h3><SnowBars valley={report?report.valleyCm:model?.valley.depthCm} mountain={report?report.mountainCm:model?.mountain.depthCm}/><p className="hint">{report?'Handmatig vastgelegd · '+report.date:'Open-Meteo · geen pistehoogte'}</p></div>;
 return <><ModelSnow model={model} forecast={cached?.data.mountain}/><Report key={area.id+date} area={area} date={date} report={report} editable={enabled} onSave={async r=>{saveResortReport(area,r);setReport(r)}}/></>;
}
export function SessionSnow({session,analysis,area,cached,enabled}:{session:Session;analysis:Analysis;area:WeatherArea;cached:CachedWeather|null;enabled:boolean}){
 const date=dateKey(session.startedAt),[snapshot,setSnapshot]=useState<SnowSnapshot|undefined>(),[error,setError]=useState(false);
 useEffect(()=>{let alive=true;setError(false);getSessionSnow(session.id,area.id).then(existing=>{if(alive)setSnapshot(existing);if(existing?.model||!enabled)return existing;return captureSessionSnow(session,analysis,area,cached??undefined,false)}).then(next=>{if(alive&&next)setSnapshot(next)}).catch(()=>{if(alive)setError(true)});return()=>{alive=false}},[session.id,area.id,cached,enabled]);
 return <div className="session-snow"><div className="section-title"><h3>Sneeuwcondities</h3>{snapshot&&<span className="hint">Lokaal opgeslagen</span>}</div><ModelSnow model={snapshot?.model} session/><Report area={area} date={date} report={snapshot?.report} editable={enabled} onSave={async report=>{const next=await saveSessionResortReport(session,area,report);if(!next)throw Error('Sessie niet beschikbaar.');setSnapshot(next)}}/>{error&&<p className="hint">Sneeuwgegevens konden niet lokaal worden opgeslagen.</p>}</div>;
}
