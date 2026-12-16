import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {Recorder} from './sensors/recorder.ts';
import {sessions,samplesFor,removeSession} from './storage/db.ts';
import {saveDownload} from './storage/export.ts';
import type {Session,SensorStatus} from './sensors/types.ts';
import {Trace} from './components/Trace.tsx';
import './style.css';
const recorder=new Recorder();
const fmt=(n:number|null|undefined,d=2)=>n==null?'—':n.toFixed(d);
const labels:Record<SensorStatus,string>={idle:'Uit',waiting:'Wacht op data',active:'Actief',denied:'Geweigerd',unavailable:'Niet beschikbaar',error:'Fout'};
const time=(ms:number)=>{const s=Math.floor(ms/1000);return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')};
function Metric({name,value,unit,detail}:{name:string;value:string;unit?:string;detail?:string}){return <div className="metric"><span>{name}</span><div className="value">{value}<small>{unit}</small></div>{detail&&<small className="detail">{detail}</small>}</div>}
function App(){
 const s=useSyncExternalStore(recorder.subscribe,recorder.getSnapshot);const [motion,setMotion]=useState(true),[gps,setGps]=useState(false),[page,setPage]=useState<'live'|'history'>('live'),[history,setHistory]=useState<Session[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const active=s.session?.status==='recording',paused=s.session?.status==='paused',inSession=active||paused;
 const refresh=async()=>{try{setHistory(await sessions())}catch(e){setError('Sessies lezen mislukt: '+String(e));}};
 useEffect(()=>{void refresh()},[]);
 const perform=async(fn:()=>Promise<unknown>|undefined)=>{setBusy(true);setError('');try{await fn();await refresh()}catch(e){setError(String(e))}finally{setBusy(false);}};
 const exportSession=(item:Session,format:'csv'|'json')=>perform(async()=>{if(item.id===s.session?.id)await recorder.flush();saveDownload(item,await samplesFor(item.id),format);});
 const remove=(item:Session)=>{if(window.confirm('Deze lokaal opgeslagen meetsessie definitief verwijderen?'))void perform(()=>removeSession(item.id));};
 return <main className="shell">
  <header><div className="brand"><img src="./icon-192.png" alt=""/><div><h1>Alpine Lab</h1><p>Sensor Lab</p></div></div><div className={'state '+(active?'on':'')}><i/>{active?'Opname':paused?'Gepauzeerd':'Gereed'}</div></header>
  <nav aria-label="Navigatie"><button className={page==='live'?'chosen':''} onClick={()=>setPage('live')}>Live meting</button><button className={page==='history'?'chosen':''} onClick={()=>{setPage('history');void refresh()}}>Sessies</button></nav>
  {(error||s.error)&&<div className="notice err" role="alert">{error||s.error}{s.pending>0&&<button onClick={()=>void perform(()=>recorder.flush())}>Opslag opnieuw proberen</button>}</div>}
  {page==='live'?<>
   <section className="panel intro"><div><h2>Sensorregistratie</h2><p>Lokale meting · geen cloudopslag</p></div><span className="timer">{time(s.elapsedMs)}</span>
    <div className="switches"><label><input type="checkbox" checked={motion} disabled={!!inSession||busy} onChange={e=>setMotion(e.target.checked)}/>Beweging & oriëntatie</label><label><input type="checkbox" checked={gps} disabled={!!inSession||busy} onChange={e=>setGps(e.target.checked)}/>GPS</label></div>
    <div className="actions">{active?<><button className="primary" disabled={busy} onClick={()=>void perform(()=>recorder.pause())}>Pauze</button><button disabled={busy} onClick={()=>void perform(()=>recorder.stop())}>Stop & opslaan</button></>:paused?<><button className="primary" disabled={busy} onClick={()=>void perform(()=>recorder.resume())}>Hervatten</button><button disabled={busy} onClick={()=>void perform(()=>recorder.stop())}>Stop & opslaan</button></>:<button className="primary full" disabled={busy||(!motion&&!gps)} onClick={()=>void perform(()=>recorder.start(motion,gps))}>{busy?'Even wachten…':'Start meting'}</button>}</div>
    <p className="hint">Houd het scherm actief. De browser kan metingen onderbreken bij vergrendeling of wisselen van app. GPS is opt-in.</p>
   </section>
   <div className="metrics"><Metric name="G-belasting" value={fmt(s.motion?.gLoad)} unit="g" detail="Totale specifieke kracht"/><Metric name="Piekbelasting" value={fmt(s.gMax)} unit="g" detail="Ongefilterde piek"/><Metric name="GPS-snelheid" value={fmt(s.gps?.speedMps==null?null:s.gps.speedMps*3.6,1)} unit="km/h"/><Metric name="Meetfrequentie" value={fmt(s.rate,1)} unit="Hz" detail="Recente motion-events"/><Metric name="Afstand (schatting)" value={s.distanceSegments?fmt(s.distanceM/1000,3):'—'} unit="km"/><Metric name="Daling (schatting)" value={s.descentSegments?fmt(s.descentM,0):'—'} unit="m"/></div>
   <section className="panel"><div className="section-title"><h2>G-belasting</h2><span className="muted">Laatste 30 s · g</span></div><Trace points={s.gHistory}/><div className="foot"><span>Meetpunten: {s.count.toLocaleString('nl-NL')}</span><span>Motion-gaten: {s.gaps}</span><span>Wachtrij: {s.pending}</span></div></section>
   <section className="panel"><h2>Sensorstatus</h2><div className="sensor-list">
    <article><div><h3>Accelerometer</h3><span className={'pill '+(s.statuses.motion==='active'?'green':'')}>{labels[s.statuses.motion]}</span></div><p>Inclusief zwaartekracht · m/s²</p><div className="axes">{['x','y','z'].map(k=><div key={k}><span>{k.toUpperCase()}</span><strong>{fmt(s.motion?.gravity[k as 'x'|'y'|'z'])}</strong></div>)}</div><p>Lineair · m/s²</p><div className="axes">{['x','y','z'].map(k=><div key={k}><span>{k.toUpperCase()}</span><strong>{fmt(s.motion?.linear[k as 'x'|'y'|'z'])}</strong></div>)}</div></article>
    <article><div><h3>Gyroscoop</h3><span className={'pill '+(s.statuses.motion==='active'&&[s.motion?.rotation.alpha,s.motion?.rotation.beta,s.motion?.rotation.gamma].some(n=>n!=null)?'green':'')}>{[s.motion?.rotation.alpha,s.motion?.rotation.beta,s.motion?.rotation.gamma].some(n=>n!=null)?'Data ontvangen':labels[s.statuses.motion]==='Actief'?'Geen data':labels[s.statuses.motion]}</span></div><p>Hoeksnelheid · °/s</p><div className="axes">{(['alpha','beta','gamma'] as const).map(k=><div key={k}><span>{k}</span><strong>{fmt(s.motion?.rotation[k])}</strong></div>)}</div></article>
    <article><div><h3>Oriëntatie</h3><span className={'pill '+(s.statuses.orientation==='active'?'green':'')}>{labels[s.statuses.orientation]}</span></div><p>Telefoonoriëntatie · ° (geen ski-kanthoek)</p><div className="axes">{(['alpha','beta','gamma'] as const).map(k=><div key={k}><span>{k}</span><strong>{fmt(s.orientation?.[k],1)}</strong></div>)}</div></article>
    <article><div><h3>GPS</h3><span className={'pill '+(s.statuses.gps==='active'?'green':'')}>{labels[s.statuses.gps]}</span></div><div className="axes"><div><span>Nauwkeurigheid</span><strong>{fmt(s.gps?.accuracyM,1)} m</strong></div><div><span>Hoogte</span><strong>{fmt(s.gps?.altitudeM,1)} m</strong></div></div><p>Afstand en daling zijn ruwe GPS-schattingen; meetpunten met slechte nauwkeurigheid of grote gaten worden uitgesloten.</p></article>
   </div></section>
   {s.session?.status==='stopped'&&<section className="panel"><h2>{s.error||s.pending>0?'Sessie afgesloten · controleer opslag':'Sessie opgeslagen'}</h2><div className="actions"><button disabled={busy} onClick={()=>void exportSession(s.session!,'csv')}>CSV exporteren</button><button disabled={busy} onClick={()=>void exportSession(s.session!,'json')}>JSON exporteren</button></div></section>}
  </>:<section className="panel"><div className="section-title"><h2>Lokale sessies</h2><button disabled={busy} onClick={()=>void refresh()}>Vernieuwen</button></div>
   {!history.length&&<p className="empty">Nog geen sessies. Start je eerste meting.</p>}
   {history.map(item=><article className="history" key={item.id}><div><h3>{new Date(item.startedAt).toLocaleString('nl-NL')}</h3><p>{item.id===s.session?.id&&inSession?'Actieve sessie':item.status==='stopped'?'Afgerond':'Niet afgerond / onderbroken'} · {item.motionEnabled?'Motion ':''}{item.gpsEnabled?'GPS':''}</p></div><div className="actions"><button disabled={busy} onClick={()=>void exportSession(item,'csv')}>CSV</button><button disabled={busy} onClick={()=>void exportSession(item,'json')}>JSON</button><button className="danger" disabled={busy||(item.id===s.session?.id&&!!inSession)} onClick={()=>remove(item)}>Verwijder</button></div></article>)}
  </section>}
  <footer>Alpine Lab v0.1 · Alleen lokale opslag · Voeg toe aan beginscherm via Safari</footer>
 </main>
}
createRoot(document.getElementById('root')!).render(<App/>);
if(import.meta.env.PROD&&'serviceWorker' in navigator){window.addEventListener('load',()=>{navigator.serviceWorker.register('./sw.js').catch(e=>console.warn('Offline cache niet beschikbaar',e));});}
