import {SessionRouteMap} from './components/SessionRouteMap.tsx';
import {speedSourceLabel} from './physics/velocity.ts';
import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {Recorder} from './sensors/recorder.ts';
import {sessions,removeSession,renameSession,closeInterrupted,cachedSessionSummaries,getSessionSummary} from './storage/db.ts';
import {recoverable} from './sensors/recovery.ts';
import {SessionExport} from './components/SessionExport.tsx';
import type {Session,SensorStatus} from './sensors/types.ts';
import {WeatherDashboard} from './components/Weather.tsx';
import {LiveAreaTile} from './components/LiveAreaTile.tsx';
import {getSelectedArea,saveSelectedArea,type WeatherArea,type WeatherLevel} from './weather/weather.ts';
import {Route,SessionAnalysis} from './components/SessionAnalysis.tsx';
import {HoldButton} from './components/HoldButton.tsx';
import {POCKET_UNLOCK_MS,POCKET_CONFIRM_MS,POCKET_CONFIRM_WINDOW_MS,POCKET_RELOCK_MS} from './interaction/holdGesture.ts';
import {AppErrorBoundary} from './components/AppErrorBoundary.tsx';
import {activateAppUpdate,registerAppUpdate,subscribeAppUpdate} from './storage/appUpdate.ts';
import {NavIcon} from './components/NavIcon.tsx';
import {SessionCard} from './components/SessionCard.tsx';
import {cacheable,type SessionSummary} from './storage/analysisCache.ts';
import {Trace} from './components/Trace.tsx';
import {useTheme} from './theme/useTheme.ts';
import {parseTheme} from './theme/preferences.ts';
import './style.css';
const recorder=new Recorder();
const noLiveStops:[]=[];
const fmt=(n:number|null|undefined,d=2)=>n==null?'—':n.toFixed(d);
const labels:Record<SensorStatus,string>={idle:'Uit',waiting:'Wacht op data',active:'Actief',denied:'Geweigerd',unavailable:'Niet beschikbaar',error:'Fout'};
const time=(ms:number)=>{const s=Math.floor(ms/1000);return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')};
function Metric({name,value,unit,detail}:{name:string;value:string;unit?:string;detail?:string}){return <div className="metric"><span>{name}</span><div className="value">{value}<small>{unit}</small></div>{detail&&<small className="detail">{detail}</small>}</div>}
const PAUSE_REASONS=['Lunchpauze','Bierpauze','Koffiepauze','Route plannen','Rustpauze','Telefoongesprek'];
function PauseReason({session,busy,onSave}:{session:Session;busy:boolean;onSave:(reason:string)=>void}){
 const saved=session.pauseReason??'', [choice,setChoice]=useState(PAUSE_REASONS.includes(saved)?saved:saved?'Anders':'');
 const [custom,setCustom]=useState(saved&&!PAUSE_REASONS.includes(saved)?saved:'');
 const value=choice==='Anders'?custom:choice;
 return <div className="pause-reason"><label>Reden van pauze (optioneel)<select aria-label="Reden van pauze" value={choice} onChange={e=>setChoice(e.target.value)}><option value="">Geen reden</option>{PAUSE_REASONS.map(reason=><option key={reason}>{reason}</option>)}<option>Anders</option></select></label>{choice==='Anders'&&<label>Eigen reden<input type="text" maxLength={200} value={custom} placeholder="Typ je pauzereden" onChange={e=>setCustom(e.target.value)}/></label>}<button className="secondary full" disabled={busy||value.trim()===saved||(choice==='Anders'&&!custom.trim())} onClick={()=>onSave(value)}>Reden opslaan</button>{saved&&<p className="hint">Opgeslagen: {saved}</p>}</div>
}
function App(){
 const [skiArea,setSkiArea]=useState(getSelectedArea);
 const [weatherLevel,setWeatherLevel]=useState<WeatherLevel>('mountain');
 const changeSkiArea=(area:WeatherArea)=>{setSkiArea(area);saveSelectedArea(area.id);};
 const theme=useTheme();
 const s=useSyncExternalStore(recorder.subscribe,recorder.getSnapshot);const [motion,setMotion]=useState(true),[gps,setGps]=useState(false),[page,setPage]=useState<'home'|'tracker'|'live'|'history'|'routes'|'weather'>('home'),[history,setHistory]=useState<Session[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [updateReady,setUpdateReady]=useState(false);
 const [summaries,setSummaries]=useState<Record<string,SessionSummary>>({}),[summaryErrors,setSummaryErrors]=useState<Record<string,boolean>>({});
 const [exporting,setExporting]=useState<{session:Session;format:'csv'|'json'}|null>(null);
 const [loaded,setLoaded]=useState(false);const [selected,setSelected]=useState<Session|null>(null);
 const [shield,setShield]=useState(false),[armed,setArmed]=useState(false);const pocket=page==='tracker';
 const active=s.session?.status==='recording',paused=s.session?.status==='paused',inSession=active||paused;
 const selectedLive=!!selected&&active&&selected.id===s.session?.id;
 const interrupted=history.find(item=>recoverable(item)&&item.id!==s.session?.id);
 const phaseText=s.pocketPhase==='placement'?'Plaats je telefoon rechtop in je rechterbroekzak, scherm naar je been.':s.pocketPhase==='waiting'?(s.calibrationReason??'Wacht op stabiele plaatsing. Sta stil.') :s.pocketPhase==='calibration'?'Blijf stil en ontspannen rechtop staan.':s.pocketPhase==='tracking'?'Rustreferentie vastgelegd. Automatische herkalibratie '+(s.session?.gpsEnabled?'bij gedetecteerde stilstand.':'vereist GPS.'):s.pocketPhase==='failed'?(s.calibrationReason??'Ruwe opname actief; rustreferentie ontbreekt.'):'';
 const wakeText=s.wake==='active'?'Scherm actief gehouden':s.wake==='unavailable'?'Scherm kan automatisch vergrendelen':s.wake==='released'?'Schermbeveiliging onderbroken':'Scherm actief houden niet bevestigd';
 const issues:Record<string,string>={stale:'Verouderde GPS-fix',duplicate:'Dubbele GPS-fix',out_of_order:'GPS-fix buiten volgorde',poor_accuracy:'GPS-nauwkeurigheid onvoldoende'};
 const refresh=async()=>{try{const items=await sessions();const cached=await cachedSessionSummaries(items).catch(()=>({}));setSummaries(cached);setSummaryErrors({});setHistory(items);setLoaded(true)}catch(e){setError('Sessies lezen mislukt: '+String(e));}};
 useEffect(()=>{void refresh()},[]);
 // Old recordings are migrated one at a time when no recording is active.
 // Cached cards are already populated before warming starts.
 useEffect(()=>{
  if(!loaded||inSession)return;
  let cancelled=false;
  async function warm(){
   const cached=await cachedSessionSummaries(history).catch(()=>({} as Record<string,SessionSummary>));
   for(const item of history){
    if(cancelled)return;
    if(!cacheable(item)||cached[item.id])continue;
    try{const summary=await getSessionSummary(item);if(!cancelled&&summary)setSummaries(prev=>({...prev,[item.id]:summary}));}
    catch{if(!cancelled)setSummaryErrors(prev=>({...prev,[item.id]:true}));}
   }
  }
  // Yield first so the already-cached cards can paint.
  const timer=window.setTimeout(()=>void warm(),100);
  return()=>{cancelled=true;window.clearTimeout(timer)};
 },[history,loaded,inSession]);
 useEffect(()=>subscribeAppUpdate(setUpdateReady),[]);
 useEffect(()=>{if(!active){setShield(false);setArmed(false)}},[active]);
 useEffect(()=>{if(!armed)return;const timeout=window.setTimeout(()=>setArmed(false),POCKET_CONFIRM_WINDOW_MS);return()=>window.clearTimeout(timeout)},[armed]);
 useEffect(()=>{if(!active||!s.session?.pocket)return;
  const relock=()=>{setArmed(false);setShield(true);};
  const onVisibility=()=>{if(document.hidden)relock();};
  document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',relock);
  const timeout=shield||selectedLive&&page==='history'?undefined:window.setTimeout(relock,POCKET_RELOCK_MS);
  return()=>{document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',relock);if(timeout!==undefined)window.clearTimeout(timeout);};
 },[active,s.session?.pocket,shield,selectedLive,page]);
 useEffect(()=>{if(!shield||!active)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous};},[shield,active]);
 const perform=async(fn:()=>Promise<unknown>|undefined)=>{setBusy(true);setError('');try{await fn();await refresh();return true}catch(e){setError(String(e));return false}finally{setBusy(false);}};
 const exportSession=(item:Session,format:'csv'|'json')=>perform(async()=>{
  const current=recorder.getSnapshot().session;
  if(current?.id===item.id){
   if(current.status==='recording')throw Error('Pauzeer de opname voordat je exporteert.');
   await recorder.flush();
   item=recorder.getSnapshot().session??item;
  }
  setExporting({session:item,format});setSelected(null);setPage('history');window.scrollTo(0,0);
 });
 const openSession=(item:Session)=>{
  if(busy)return;
  const show=()=>{setExporting(null);setSelected(item);setPage('history');window.scrollTo(0,0)};
  if(item.id===s.session?.id&&!active&&(paused||s.pending>0)){void perform(async()=>{await recorder.flush();show()});return;}
  show();
 };
 const navigate=(next:typeof page)=>{setExporting(null);setSelected(null);setPage(next);if(next==='tracker')setMotion(true);if(next==='history'||next==='routes'||next==='home')void refresh();window.scrollTo(0,0)};
 const startPocket=()=>{
  if(busy||!loaded)return;
  navigate('tracker');
  if(active){setArmed(false);setShield(!!s.session?.pocket);return;}
  if(paused)return;
  if(interrupted)return; // explicitly choose recovery or close before a new recording
  setArmed(false);setShield(true);
  void perform(async()=>{await recorder.start(true,true,true);if(recorder.getSnapshot().session?.status!=='recording')setShield(false);});
 };
 const resumeInterrupted=()=>{if(!interrupted||busy)return;navigate(interrupted.pocket?'tracker':'live');setArmed(false);setShield(!!interrupted.pocket);void perform(async()=>{await recorder.recover(interrupted);if(recorder.getSnapshot().session?.status!=='recording')setShield(false);});};
 const resumePaused=()=>{if(!paused||busy)return;navigate(s.session?.pocket?'tracker':'live');if(s.session?.pocket)setShield(true);void perform(()=>recorder.resume());};
 const selectedCurrentPause=!!selected&&paused&&selected.id===s.session?.id;
 const selectedRecoveredPause=!!selected&&!inSession&&selected.status==='paused'&&selected.id===interrupted?.id;
 const finished=history.filter(item=>item.status==='stopped');const latest=finished[0];
 const remove=(item:Session)=>{if(window.confirm('Deze lokaal opgeslagen meetsessie definitief verwijderen?'))void perform(()=>removeSession(item.id));};
 return <main className="shell">
  <div inert={!!(shield&&active)}>
  <header><div className="brand"><div className="brand-mark" aria-hidden="true"/><div><h1>ALPINE<span>LAB</span></h1><p>{page==='tracker'?'Pocket Mode':page==='live'?'Sensor Lab':'Ski performance'}</p></div></div><div className="header-actions"><div className={'state '+(active?'on':'')}><i/>{active?'Opname':paused?'Gepauzeerd':'Gereed'}</div><label className="theme-control"><span>Thema</span><select aria-label="Thema" value={theme.preference} onChange={e=>theme.choose(parseTheme(e.target.value))}><option value="dark">Donker</option><option value="light">Licht</option><option value="system">Systeem</option></select></label></div></header>
  <nav className="bottom-nav" aria-label="Navigatie">{([['home','Home'],['history','Analyse'],['tracker','Opnemen'],['routes','Routes'],['live','Lab']] as const).map(([key,label])=><button key={key} className={(page===key?'chosen ':'')+(key==='tracker'?'record-nav':'')} aria-current={page===key?'page':undefined} onClick={()=>key==='tracker'?startPocket():navigate(key)} disabled={key==='tracker'&&(!loaded||busy)} aria-label={key==='tracker'?'Opnemen: beweging en GPS':undefined}><NavIcon name={key} recording={!!active}/>{label}</button>)}</nav>
  {updateReady&&!inSession&&<section className="panel"><p>Nieuwe appversie beschikbaar. Je lokale sessies blijven bewaard.</p><button className="primary full" disabled={busy} onClick={()=>void perform(async()=>{if(!await activateAppUpdate())throw Error('Bijwerken is niet gelukt. Sluit de app en open deze opnieuw.');})}>App bijwerken</button></section>}
  {s.preparingAnalysis&&<p className="panel hint" role="status">Sessie en analyse lokaal opslaan…</p>}
  {(error||s.error)&&<div className="notice err" role="alert">{error||s.error}{s.pending>0&&<button onClick={()=>void perform(()=>recorder.flush())}>Opslag opnieuw proberen</button>}</div>}
  {!inSession&&interrupted&&selected?.id!==interrupted.id&&<section className="panel recovery-card"><h2>{interrupted.status==='paused'?'Gepauzeerde sessie':'Opname herstellen'}</h2><p>{interrupted.status==='paused'?'Je meting is nog gepauzeerd. Bekijk de tussenstand of hervat dezelfde sessie.':'De vorige sessie is onderbroken. Lokaal opgeslagen data blijft behouden. Hervat dezelfde sessie of sluit haar af.'}</p><div className="actions"><button className="primary" disabled={busy} onClick={resumeInterrupted}>Hervat opname</button>{interrupted.status==='paused'&&<><button disabled={busy} onClick={()=>openSession(interrupted)}>Bekijk tussenstand</button><button disabled={busy} onClick={()=>void exportSession(interrupted,'csv')}>CSV exporteren</button></>}<button disabled={busy} onClick={()=>void perform(()=>closeInterrupted(interrupted))}>Bewaar als onderbroken</button></div></section>}
  {exporting?<SessionExport key={exporting.session.id+exporting.format} session={exporting.session} format={exporting.format} close={()=>{if(exporting.session.status==='paused'&&paused&&exporting.session.id===s.session?.id)navigate(s.session?.pocket?'tracker':'live');else setExporting(null);}}/>:page==='home'?<><section className="intro-home"><p className="eyebrow">Jouw ski performance</p><h2 className="page-title">Klaar voor de berg?</h2><p>Meet, ontdek en analyseer je eigen ski-data.</p></section>{paused&&s.session&&<section className="panel pause-preview-card"><h2>Opname gepauzeerd</h2>{s.session.pauseElapsedMs!==undefined&&<PauseReason key={s.session.pauseElapsedMs} session={s.session} busy={busy} onSave={reason=>void perform(()=>recorder.setPauseReason(reason))}/>}<button className="primary full" disabled={busy} onClick={()=>openSession(s.session!)}>Bekijk tussenstand ↗</button><button className="secondary full" disabled={busy} onClick={()=>void exportSession(s.session!,'csv')}>CSV exporteren</button></section>}<div className="home-grid"><section className="panel hero-home start-area-tile">
    <LiveAreaTile area={skiArea} allowLocation={!inSession} recordingFix={inSession?(s.gpsAgeMs!==null&&s.gpsAgeMs<=15000?s.gps:null):undefined}/>
    {active&&s.session&&<button className="secondary full" disabled={busy} onClick={()=>openSession(s.session!)}>Bekijk live tussenstand ↗</button>}
    <button className="primary full" onClick={startPocket} disabled={!loaded||busy||(!inSession&&!!interrupted)}>{inSession?'◉ Naar actieve opname':'◉ Start opname'}</button>
    <p className="hint">Start stilstaand en steek je telefoon daarna in je rechterbroekzak.</p>
   </section><section className="panel season-card"><div className="section-title"><h2>Jouw sessies</h2><button className="text-button" onClick={()=>navigate('history')}>Analyse ↗</button></div><div className="hero-value">{finished.length} <small>afgerond</small></div><p>{history.length} lokaal opgeslagen sessies · inclusief onderbroken opnames</p></section></div><section className="panel"><div className="section-title"><h2>Laatste meetsessie</h2></div>{latest?<SessionCard key={latest.id} session={latest} summary={summaries[latest.id]} failed={summaryErrors[latest.id]} busy={busy} current={false} recording={false} onOpen={()=>openSession(latest)} onRename={name=>perform(()=>renameSession(latest.id,name))} onExport={format=>void exportSession(latest,format)} onRemove={()=>remove(latest)}/>:<p className="empty">Nog geen afgeronde sessie. Start een meting om je eigen data te zien.</p>}</section><WeatherDashboard compact area={skiArea} onAreaChange={changeSkiArea} level={weatherLevel} onLevelChange={setWeatherLevel} enabled={!inSession} onOpen={()=>navigate('weather')}/><section className="panel shortcut"><div><h2>Sensor Lab</h2><p>Live signalen, meetfrequentie en ruwe meetgegevens.</p></div><button onClick={()=>navigate('live')}>Open ↗</button></section></>:page==='weather'?<WeatherDashboard area={skiArea} onAreaChange={changeSkiArea} level={weatherLevel} onLevelChange={setWeatherLevel} enabled={!inSession} onBack={()=>navigate('home')}/>:page==='routes'?<><h2 className="page-title">Jouw routes</h2><p>Bekijk de lokale GPS-routes uit je eigen opnames. Er is nog geen pistekaart of gebiedsdatabase gekoppeld.</p><div className="panel route-list">{history.filter(i=>i.gpsEnabled&&i.status==='stopped').length===0?<p className="empty">Nog geen afgeronde opnames met GPS. Schakel GPS in bij je volgende meting.</p>:history.filter(i=>i.gpsEnabled&&i.status==='stopped').map(item=><article className="history" key={item.id}><h3>{item.name||new Date(item.startedAt).toLocaleString('nl-NL')}</h3><button onClick={()=>openSession(item)}>Bekijk route en analyse ↗</button></article>)}</div></>:page!=='history'?<>
   <section className="panel intro"><div><h2>{pocket?'Ski-tracker':'Sensor Lab'}</h2><p>Lokale meting · geen cloudopslag</p></div><span className="timer">{time(s.elapsedMs)}</span>
    <div className="pocket-info">{pocket&&<><strong>Rechterbroekzak</strong><p>Rechtop · scherm naar je been · bovenkant omhoog</p></>}</div>
    <div className="switches" style={pocket?{display:"none"}:undefined}><label><input type="checkbox" checked={inSession?!!s.session?.motionEnabled:motion} disabled={pocket||!!inSession||busy} onChange={e=>setMotion(e.target.checked)}/>Beweging & oriëntatie</label><label><input type="checkbox" checked={inSession?!!s.session?.gpsEnabled:gps} disabled={!!inSession||busy} onChange={e=>setGps(e.target.checked)}/>GPS</label></div>
    <div className="actions">{active?<><button className="primary" disabled={busy} onClick={()=>{if(!s.session?.pocket||window.confirm('Opname pauzeren?'))void perform(()=>recorder.pause())}}>Pauze</button><button disabled={busy} onClick={()=>{if(!s.session?.pocket||window.confirm('Opname beëindigen en opslaan?'))void perform(()=>recorder.stop())}}>Stop & opslaan</button></>:paused?<><button className="primary" disabled={busy} onClick={()=>{if(s.session?.pocket)setShield(true);void perform(()=>recorder.resume())}}>Hervatten</button><button disabled={busy} onClick={()=>{if(!s.session?.pocket||window.confirm('Opname beëindigen en opslaan?'))void perform(()=>recorder.stop())}}>Stop & opslaan</button></>:<button className="primary full" disabled={busy||!loaded||!!interrupted||(!pocket&&!motion&&!gps)} onClick={()=>pocket?startPocket():void perform(()=>recorder.start(motion,gps,false))}>{busy?'Even wachten…':pocket?'Start opname · GPS + beweging':'Start meting'}</button>}</div>
    {paused&&s.session&&<div className="pause-preview-card">{s.session.pauseElapsedMs!==undefined&&<PauseReason key={s.session.pauseElapsedMs} session={s.session} busy={busy} onSave={reason=>void perform(()=>recorder.setPauseReason(reason))}/>}<button className="secondary full" disabled={busy} onClick={()=>openSession(s.session!)}>Bekijk tussenstand ↗</button><button className="secondary full" disabled={busy} onClick={()=>void exportSession(s.session!,'csv')}>CSV exporteren</button><p className="hint">Bekijk of exporteer je meetgegevens tot de pauze, zonder de sessie te stoppen.</p></div>}
    {s.session?.pocket&&inSession&&<div className="calibration"><strong>{phaseText}</strong>{(s.pocketPhase==='placement'||s.pocketPhase==='calibration')&&<span className="countdown">{s.phaseRemaining} s</span>}{s.session.calibration?.state==='failed'&&s.pocketPhase==='failed'&&<p>{s.session.calibration.reason}</p>}{active&&(s.pocketPhase==='failed'||s.pocketPhase==='tracking')&&<button onClick={()=>{recorder.retryCalibration();setArmed(false);setShield(true)}}>Opnieuw kalibreren</button>}{active&&<button onClick={()=>{setArmed(false);setShield(true)}}>Bediening afschermen</button>}{s.pocketPhase==='tracking'&&<p>Automatische rustreferenties: {s.dynamicCalibrationCount}</p>}<p>{wakeText}</p></div>}
    <p className="hint">{pocket?'Pocket Mode houdt het scherm zo mogelijk actief; vergrendel de iPhone niet. Beweging en GPS worden lokaal opgenomen.':'Vergrendeling of wisselen van app kan de browseropname onderbreken.'}</p>{s.recovered&&inSession&&<p className="hint">Live waarden sinds hervatten; de sessieanalyse bevat alle bewaarde meetpunten.</p>}
   </section>
   <div className="metrics"><Metric name="G-belasting" value={fmt(s.motion?.filteredG)} unit="g" detail="2 Hz laagdoorlaat · totale specifieke kracht"/><Metric name="Piekbelasting" value={fmt(s.session?.pocket?s.trackingMax:s.gMax)} unit="g" detail={s.session?.pocket?"Ruwe piek tijdens gekalibreerde opname":"Ongefilterde piek"}/><Metric name="Snelheid · horizontaal" value={fmt(s.velocity?s.velocity.mps*3.6:null,1)} unit="km/h" detail={s.velocity?speedSourceLabel(s.velocity.source):"Geen actuele snelheidsmeting"}/><Metric name="Meetfrequentie" value={fmt(s.rate,1)} unit="Hz" detail="Recente motion-events"/><Metric name="Afstand (schatting)" value={s.distanceSegments?fmt(s.distanceM/1000,3):'—'} unit="km"/><Metric name="Afdalingen · schatting" value={fmt(s.runCount,0)} detail="Afgeronde afdalingen"/></div>
   {pocket&&<section className="panel"><h2>Beweging ten opzichte van zwaartekracht</h2><div className="axes pocket-axes"><div><span>Verticaal (getekend) · m/s²</span><strong>{fmt(s.motion?.verticalMps2)}</strong></div><div><span>Horizontaal · m/s²</span><strong>{fmt(s.motion?.horizontalMps2)}</strong></div></div><p>Geschat via de telefoonsensoren; verticaal volgt het teken van de OS-rustvector. Horizontaal is niet hetzelfde als dwars op de ski; geen ski-kanthoek.</p></section>}
   <section className="panel"><div className="section-title"><h2>G-belasting (gefilterd)</h2><span className="muted">Laatste 30 s · g</span></div><Trace points={s.gHistory}/><div className="foot"><span>Meetpunten: {s.count.toLocaleString('nl-NL')}</span><span>Motion-gaten: {s.gaps}</span><span>Wachtrij: {s.pending}</span></div></section>
   <section className="panel"><h2>Sensorstatus</h2><div className="sensor-list">
    <article><div><h3>Accelerometer</h3><span className={'pill '+(s.statuses.motion==='active'?'green':'')}>{labels[s.statuses.motion]}</span></div><p>Inclusief zwaartekracht · m/s²</p><div className="axes">{['x','y','z'].map(k=><div key={k}><span>{k.toUpperCase()}</span><strong>{fmt(s.motion?.gravity[k as 'x'|'y'|'z'])}</strong></div>)}</div><p>Interval: {fmt(s.motion?.intervalMs,2)} ms · bron: {s.motion?.reportedIntervalUnit??"onbekend"}</p><p>Lineair · m/s²</p><div className="axes">{['x','y','z'].map(k=><div key={k}><span>{k.toUpperCase()}</span><strong>{fmt(s.motion?.linear[k as 'x'|'y'|'z'])}</strong></div>)}</div></article>
    <article><div><h3>Gyroscoop</h3><span className={'pill '+(s.statuses.motion==='active'&&[s.motion?.rotation.alpha,s.motion?.rotation.beta,s.motion?.rotation.gamma].some(n=>n!=null)?'green':'')}>{[s.motion?.rotation.alpha,s.motion?.rotation.beta,s.motion?.rotation.gamma].some(n=>n!=null)?'Data ontvangen':labels[s.statuses.motion]==='Actief'?'Geen data':labels[s.statuses.motion]}</span></div><p>Hoeksnelheid · °/s</p><div className="axes">{(['alpha','beta','gamma'] as const).map(k=><div key={k}><span>{k}</span><strong>{fmt(s.motion?.rotation[k])}</strong></div>)}</div></article>
    <article><div><h3>Oriëntatie</h3><span className={'pill '+(s.statuses.orientation==='active'?'green':'')}>{labels[s.statuses.orientation]}</span></div><p>Telefoonoriëntatie · ° (geen ski-kanthoek)</p><div className="axes">{(['alpha','beta','gamma'] as const).map(k=><div key={k}><span>{k}</span><strong>{fmt(s.orientation?.[k],1)}</strong></div>)}</div></article>
    <article><div><h3>GPS</h3><span className={'pill '+(s.statuses.gps==='active'?'green':'')}>{labels[s.statuses.gps]}</span></div><div className="axes"><div><span>Nauwkeurigheid</span><strong>{fmt(s.gps?.accuracyM,1)} m</strong></div><div><span>Hoogte</span><strong>{fmt(s.gps?.altitudeM,1)} m</strong></div></div><p>Fixes: {s.gpsSeen} · uitgesloten: {s.gpsRejected} · laatste geldige fix: {fmt(s.gpsAgeMs==null?null:Math.max(0,s.gpsAgeMs)/1000,1)} s geleden</p>{s.gpsLastIssue&&<p>{issues[s.gpsLastIssue]??s.gpsLastIssue}</p>}<p>Afstand en daling zijn ruwe GPS-schattingen; meetpunten met slechte nauwkeurigheid of grote gaten worden uitgesloten.</p></article>
   </div></section>
   {s.session?.status==='stopped'&&<section className="panel"><h2>{s.error||s.pending>0?'Sessie afgesloten · controleer opslag':'Sessie opgeslagen'}</h2><div className="actions"><button disabled={busy} onClick={()=>void exportSession(s.session!,'csv')}>CSV exporteren</button><button disabled={busy} onClick={()=>void exportSession(s.session!,'json')}>JSON exporteren</button></div></section>}
  </>:selectedLive?<section className="session-analysis">
   <button className="text-button" onClick={()=>setSelected(null)}>← Alle sessies</button>
   <h2 className="page-title">Live tussenstand</h2>
   <section className="panel preview-banner">
    <div className="section-title"><h2>Opname actief</h2><strong>{time(s.elapsedMs)}</strong></div>
    {s.liveHistory!=='ready'&&<p className="hint" role="status">{s.liveHistory==='loading'?'Eerdere meetpunten ophalen…':'Eerdere meetpunten konden niet worden geladen. De cijfers tonen het gedeelte sinds herstel.'}</p>}
    <div className="metrics">
     <Metric name="Snelheid" value={fmt(s.velocity?s.velocity.mps*3.6:null,1)} unit="km/h"/>
     <Metric name="Topsnelheid" value={fmt(s.speedMax,1)} unit="km/h"/>
     <Metric name="Afstand" value={fmt(s.distanceSegments?s.distanceM/1000:null,2)} unit="km"/>
     <Metric name="Daling" value={fmt(s.descentSegments?s.descentM:null,0)} unit="m"/>
     <Metric name="Afdalingen" value={fmt(s.runCount,0)}/>
     <Metric name="G-belasting" value={fmt(s.motion?.filteredG)} unit="g"/>
    </div>
   </section>
   <section className="panel"><h2>GPS-route tot nu toe</h2><SessionRouteMap live points={s.liveRoute} stillIntervals={noLiveStops} fallback={<Route points={s.liveRoute} showActivity/>}/></section>
  </section>:selected?<SessionAnalysis key={selected.id+selected.status} session={selected} close={()=>selectedCurrentPause?navigate(s.session?.pocket?'tracker':'live'):setSelected(null)} resume={selectedCurrentPause?resumePaused:selectedRecoveredPause?resumeInterrupted:undefined} exportPreview={selectedCurrentPause||selectedRecoveredPause?()=>void exportSession(selected,'csv'):undefined} busy={busy} weatherEnabled={!inSession}/>:<section className="session-library">
   <div className="section-title"><h2 className="page-title">Lokale sessies</h2><button disabled={busy} onClick={()=>void refresh()}>Vernieuwen</button></div>
   {!history.length&&<p className="panel empty">Nog geen sessies. Start je eerste meting.</p>}
   {history.map(item=><SessionCard key={item.id} session={item} summary={summaries[item.id]} failed={summaryErrors[item.id]} busy={busy}
    current={item.id===s.session?.id&&!!inSession} recording={item.id===s.session?.id&&!!active}
    liveMetrics={active&&s.liveHistory==='ready'&&item.id===s.session?.id?{distanceM:s.distanceSegments?s.distanceM:null,descentM:s.descentSegments?s.descentM:null,speedMax:s.speedMax}:undefined}
    onOpen={()=>openSession(item)} onRename={name=>perform(()=>renameSession(item.id,name))}
    onExport={format=>void exportSession(item,format)} onRemove={()=>remove(item)}/>)}
  </section>}
  <footer>Alpine Lab · Alpine Performance · Alleen lokale opslag · Voeg toe aan beginscherm via Safari</footer>
  </div>
  {shield&&active&&<div className={'shield pocket-shield '+(s.pocketPhase==='tracking'&&!armed?'shield-quiet':'')} role="dialog" aria-modal="true" aria-label="Afgeschermde opname"><div className="shield-content">
   <div className="pocket-record-state"><i/>{busy?'Opname starten…':'Opname actief'}</div>
   {s.pocketPhase==='tracking'?<><h2>Je kunt gaan skiën</h2><div className="shield-time">{time(s.elapsedMs)}</div><p>Automatische kalibratie en lokale opslag actief.</p></>:<>
    <h2>{s.pocketPhase==='placement'?'Telefoon in je zak':s.pocketPhase==='waiting'?'Wacht op rust':s.pocketPhase==='calibration'?'Blijf even stilstaan':s.pocketPhase==='failed'?'Opname zonder rustreferentie':'Geef zo nodig toestemming'}</h2>
    <div className="shield-time">{s.pocketPhase==='placement'||s.pocketPhase==='calibration'?s.phaseRemaining+' s':s.pocketPhase==='failed'?time(s.elapsedMs):'…'}</div>
    <p>{phaseText||'Sta stil en steek je telefoon pas weg nadat je eventuele iOS-toestemmingen hebt gegeven.'}</p>
    {s.pocketPhase!=='failed'&&<p>Dubbele toon = rustreferentie klaar, als audio beschikbaar is.</p>}
   </>}
   {(s.error||s.statuses.motion==='denied'||s.statuses.motion==='unavailable'||s.statuses.gps==='denied')&&<p className="pocket-alert" role="alert">{s.error||'Sensor niet beschikbaar of toestemming geweigerd. Controleer de opname.'}</p>}
   <p className={s.wake==='active'?'wake-ok':'pocket-alert'}>{wakeText}. Niet vergrendelen.</p>
   {!armed?<><p>Zakbeveiliging actief</p><HoldButton key="unlock" duration={POCKET_UNLOCK_MS} className="shield-unlock" onComplete={()=>setArmed(true)}>Houd 2 sec vast en laat los</HoldButton></>:<><p>Bevestig binnen 6 seconden</p><button className="shield-unlock" onClick={()=>setArmed(false)}>Annuleer</button><HoldButton key="confirm" duration={POCKET_CONFIRM_MS} className="primary" onComplete={()=>{setShield(false);setArmed(false)}}>Houd 1 sec vast en laat los</HoldButton></>}
  </div></div>}
 </main>
}
createRoot(document.getElementById('root')!).render(<AppErrorBoundary onRetry={()=>{void recorder.flush().catch(()=>{}).finally(()=>location.reload());}}><App/></AppErrorBoundary>);
if(import.meta.env.PROD&&'serviceWorker' in navigator){if(document.readyState==='complete')void registerAppUpdate();else window.addEventListener('load',()=>void registerAppUpdate(),{once:true});}
