import {adventureDuration} from '../analytics/adventure.ts';
import {collapseStationaryRoute,stopDuration,type StopMarker} from '../visualization/stationaryRoute.ts';
import {activityPaths,routeColors,smoothLiftPath,smoothSkiPath} from '../visualization/routeActivity.ts';
import {SessionWeather} from './Weather.tsx';
import type {LiftInterval} from '../analytics/activity.ts';
import {SessionRouteMap} from './SessionRouteMap.tsx';
import {turnMapFocus,type TurnFocus} from '../visualization/turnFocus.ts';
import {KpiTrend} from './KpiTrend.tsx';
import type {ReactNode} from 'react';
import {altitudeProfile,altitudeReading} from '../visualization/altitudeProfile.ts';
import {speedProfile} from '../visualization/speedProfile.ts';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ChartInspector} from './ChartInspector.tsx';
import {curveValue,nearestObservation} from '../visualization/chartSelection.ts';
import {canvasColor,watchCanvasTheme} from '../theme/canvas.ts';
import type {Session} from '../sensors/types.ts';
import {type Analysis,type PlotPoint,type RoutePoint} from '../analytics/session.ts';
import {getSessionAnalysis,getPauseDisplay,renamePause,removePauseFromOverview} from '../storage/db.ts';
import {pauseName,MAX_PAUSE_NAME_LENGTH} from '../storage/pauseNames.ts';
import {runSpeedDetails} from '../analytics/runDetails.ts';
import {runDurationMs,type SkiRun} from '../analytics/runs.ts';
import {compactTrend} from '../visualization/kpiTrends.ts';
const f=(n:number|null,d=1)=>n===null?'—':n.toLocaleString('nl-NL',{maximumFractionDigits:d,minimumFractionDigits:d});
const duration=(ms:number)=>{let s=Math.floor(ms/1000);return Math.floor(s/3600)+'u '+Math.floor(s/60)%60+'m '+s%60+'s'};
function Plot({points,unit,color='--chart-primary',label,smooth=false,height=false,liftIntervals}:{points:PlotPoint[];unit:string;color?:string;label:string;smooth?:boolean;height?:boolean;liftIntervals?:LiftInterval[]}){
 const ref=useRef<HTMLCanvasElement>(null);
 const profile=useMemo(()=>smooth?speedProfile(points):height?altitudeProfile(points):null,[smooth,height,points]);
 const shown=profile?.points??points;
 const drawn=useMemo(()=>!smooth&&!height&&points.length>6000?compactTrend(points,points.at(-1)?.t??1,1200):points,[points,smooth,height]);
 const start=shown[0]?.t??0,end=shown.at(-1)?.t??0,span=Math.max(1,end-start);
 const {min,max}=useMemo(()=>{
  let min=points[0]?.y??0,max=min;for(const p of points){min=Math.min(min,p.y);max=Math.max(max,p.y)}
  if(min===max){min-=1;max+=1;}const pad=(max-min)*.08;min-=pad;max+=pad;if(smooth)min=0;
  return {min,max};
 },[points,smooth]);
 useEffect(()=>{const c=ref.current;if(!c)return;const paint=()=>{const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;const dpr=window.devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;const x=c.getContext('2d');if(!x)return;x.scale(dpr,dpr);const left=48,right=w-12,top=25,bottom=h-28;
 if(!shown.length){x.fillStyle=canvasColor('--chart-text');x.font='12px system-ui';x.textAlign='center';x.fillText('Geen geldige metingen',w/2,h/2);return;}
 const px=(t:number)=>left+(t-start)/span*(right-left),py=(y:number)=>bottom-(y-min)/(max-min)*(bottom-top);
 x.font='10px system-ui';x.fillStyle=canvasColor('--chart-text');x.textBaseline='middle';const tickStep=(max-min)/3;const decimals=Math.max(unit==='g'?1:0,tickStep<2?1:0,tickStep<.2?2:0);for(let i=0;i<4;i++){const y=min+(max-min)*i/3;x.strokeStyle=canvasColor('--chart-grid');x.beginPath();x.moveTo(left,py(y));x.lineTo(right,py(y));x.stroke();x.fillText(y.toFixed(decimals),0,py(y));}
 const stroke=canvasColor(color);x.strokeStyle=stroke;x.lineWidth=smooth?2.5:1.8;x.lineCap='round';x.lineJoin='round';
 if(profile){
  // Subtle background band marks intervals without a valid measurement;
  // the line itself stays continuous, including across long interruptions.
  x.save();x.fillStyle=stroke;x.globalAlpha=.065;
  for(const gap of profile.gaps)x.fillRect(px(gap.start),top,px(gap.end)-px(gap.start),bottom-top);
  x.restore();
  for(const run of profile.runs){
   if(!run.segments.length){x.fillStyle=stroke;x.beginPath();x.arc(px(run.first.t),py(run.first.y),2.5,0,Math.PI*2);x.fill();continue;}
   const trace=()=>{x.beginPath();x.moveTo(px(run.first.t),py(run.first.y));for(const {c1,c2,to} of run.segments)x.bezierCurveTo(px(c1.t),py(c1.y),px(c2.t),py(c2.y),px(to.t),py(to.y));};
   // Fill the reconstructed visual speed profile, not the measurement series.
   if(smooth){const gradient=x.createLinearGradient(0,top,0,bottom);
   gradient.addColorStop(0,stroke);gradient.addColorStop(1,'transparent');
   trace();const last=run.segments.at(-1)!.to;x.lineTo(px(last.t),bottom);x.lineTo(px(run.first.t),bottom);x.closePath();x.save();x.globalAlpha=.16;x.fillStyle=gradient;x.fill();x.restore();}
   trace();x.stroke();
   if(liftIntervals?.length){
    x.save();
    const curve=new Path2D();
    curve.moveTo(px(run.first.t),py(run.first.y));
    for(const {c1,c2,to} of run.segments)curve.bezierCurveTo(px(c1.t),py(c1.y),px(c2.t),py(c2.y),px(to.t),py(to.y));
    x.beginPath();
    for(const lift of liftIntervals)x.rect(px(lift.start),top,px(lift.end)-px(lift.start),bottom-top);
    x.clip();
    x.strokeStyle=canvasColor('--chart-primary');x.stroke(curve);
    x.restore();
   }
  }
 }else{
  x.beginPath();for(let i=0;i<drawn.length;i++){const p=drawn[i];if(i===0||p.breakBefore)x.moveTo(px(p.t),py(p.y));else x.lineTo(px(p.t),py(p.y));}x.stroke();
  if(points.length===1){x.fillStyle=stroke;x.beginPath();x.arc(px(points[0].t),py(points[0].y),3,0,Math.PI*2);x.fill();}
 }
 x.textBaseline='alphabetic';x.fillStyle=canvasColor('--chart-text');x.fillText(unit,0,10);x.fillText(duration(start),left,h-7);x.textAlign='right';x.fillText(duration(end),right,h-7);};paint();const ro=new ResizeObserver(paint);ro.observe(c);const stopTheme=watchCanvasTheme(paint);return()=>{ro.disconnect();stopTheme()}},[points,drawn,unit,color,smooth,height,profile,min,max,start,end,span,liftIntervals]);
 return <ChartInspector label={label} unit={unit} color={color} decimals={unit==='g'?2:1} start={start} end={start+span} insets={{left:48,right:12,top:25,bottom:28}} empty={!shown.length} resolve={(t,tolerance)=>{
  const at=Math.min(t,end);
  if(height&&profile){const r=altitudeReading(profile,at);return {t:at,value:r.value,vertical:r.value===null?undefined:(max-r.value)/(max-min),note:r.gap?'Geïnterpoleerde hoogte · meetgat':r.measured?'Gemeten GPS-hoogte':'Geïnterpoleerde hoogte'};}
  if(profile){const y=curveValue(profile.runs,at);return {t:at,value:y,vertical:y===null?undefined:(max-y)/(max-min),note:profile.gaps.some(g=>at>g.start&&at<g.end)?'Geïnterpoleerd · meetgat / bronwissel':'Vloeiende snelheidsschatting'};}
  const p=nearestObservation(points,at,tolerance);return p?{t:p.t,value:p.y,vertical:(max-p.y)/(max-min)}:{t:at,value:null};
 }}><canvas className="analysis-chart" role="img" aria-label={label+'; tijd sinds start'+(smooth||height?'; vloeiend geïnterpoleerd tussen eerste en laatste meting, lichte zones markeren meetgaten'+(smooth?' of bronwissels':''):'; onderbrekingen niet verbonden')} ref={ref}/></ChartInspector>;
}
export function Route({points:rawPoints,compact=false,showActivity=false,stillIntervals,pauseIntervals,focus}:{points:RoutePoint[];compact?:boolean;showActivity?:boolean;stillIntervals?:LiftInterval[];pauseIntervals?:(LiftInterval&{open?:boolean})[];focus?:TurnFocus|null}){
 const {points,markers}=useMemo(()=>collapseStationaryRoute(rawPoints,stillIntervals,pauseIntervals),[rawPoints,stillIntervals,pauseIntervals]);
 const hitStops=useRef<{x:number;y:number;marker:StopMarker}[]>([]);const [picked,setPicked]=useState<StopMarker|null>(null);
 useEffect(()=>setPicked(null),[points]);
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{const c=ref.current;if(!c)return;const paint=()=>{const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;const dpr=window.devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;const x=c.getContext('2d');if(!x)return;x.scale(dpr,dpr);x.fillStyle=canvasColor('--route-bg');x.fillRect(0,0,w,h);
 const gridStep=compact?16:24;
 x.strokeStyle=canvasColor('--route-grid');x.globalAlpha=compact?.65:1;
 x.beginPath();
 for(let a=0;a<w;a+=gridStep){x.moveTo(a,0);x.lineTo(a,h);}
 for(let a=0;a<h;a+=gridStep){x.moveTo(0,a);x.lineTo(w,a);}
 x.stroke();x.globalAlpha=1;
 hitStops.current=[];
 if(!points.length){x.fillStyle=canvasColor('--chart-text');x.font='12px system-ui';x.textAlign='center';x.fillText('Geen geldige GPS-route',w/2,h/2);return;}
 const refLat=points[0].lat,refLon=points[0].lon,rad=Math.PI/180;const projected=points.map(p=>({x:(p.lon-refLon)*Math.cos(refLat*rad),y:p.lat-refLat,breakBefore:p.breakBefore}));let minX=0,maxX=0,minY=0,maxY=0;for(const p of projected){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y)}
 const minSpan=focus ? .00035 : .000001;
 const scale=Math.min((w-32)/Math.max(minSpan,maxX-minX),(h-32)/Math.max(minSpan,maxY-minY)),px=(a:number)=>w/2+(a-(minX+maxX)/2)*scale,py=(a:number)=>h/2-(a-(minY+maxY)/2)*scale;
 x.strokeStyle=canvasColor('--route-line');x.lineWidth=compact?1.8:3.2;x.lineJoin='round';x.beginPath();projected.forEach((p,i)=>{if(!i||p.breakBefore)x.moveTo(px(p.x),py(p.y));else x.lineTo(px(p.x),py(p.y))});if(showActivity){
  for(const path of activityPaths(points)){
   x.beginPath();x.strokeStyle=routeColors[path.kind];x.setLineDash(path.estimated&&path.indices.slice(1).some(i=>points[i].stationConnector)?[5,5]:[]);
   const segment=path.indices.map(index=>points[index]);
   const line=path.kind==='lift'?smoothLiftPath(segment):path.kind==='ski'?smoothSkiPath(segment):segment;
   line.forEach((p,i)=>{
    const xCoord=px((p.lon-refLon)*Math.cos(refLat*rad)),yCoord=py(p.lat-refLat);
    if(i===0)x.moveTo(xCoord,yCoord);else x.lineTo(xCoord,yCoord);
   });
   x.stroke();
  }
 }else x.stroke();x.setLineDash([]);x.fillStyle=showActivity?routeColors.unknown:canvasColor('--route-line');for(const p of [projected[0],projected.at(-1)!]){x.beginPath();x.arc(px(p.x),py(p.y),compact?2:4,0,Math.PI*2);x.fill();}
 if(showActivity&&!compact){for(const marker of markers){const xx=px((marker.lon-refLon)*Math.cos(refLat*rad)),yy=py(marker.lat-refLat);x.beginPath();x.arc(xx,yy,4.5,0,Math.PI*2);x.fillStyle=routeColors.unknown;x.fill();x.strokeStyle='#fff';x.lineWidth=1.5;x.stroke();hitStops.current.push({x:xx,y:yy,marker});}}
 if(focus){
  const pos=(p:{lat:number;lon:number})=>[px((p.lon-refLon)*Math.cos(refLat*rad)),py(p.lat-refLat)] as const;
  if(focus.path.length>1){
   x.beginPath();focus.path.forEach((p,i)=>{const [xx,yy]=pos(p);if(i)x.lineTo(xx,yy);else x.moveTo(xx,yy)});
   x.lineJoin='round';x.lineCap='round';x.strokeStyle='#18252c';x.lineWidth=9;x.stroke();x.strokeStyle='#ffae42';x.lineWidth=5;x.stroke();
  }
  const [xx,yy]=pos(focus.center);x.beginPath();x.arc(xx,yy,7,0,Math.PI*2);x.fillStyle='#ffae42';x.fill();x.strokeStyle='#18252c';x.lineWidth=2;x.stroke();
 }
 };paint();const ro=new ResizeObserver(paint);ro.observe(c);const stopTheme=watchCanvasTheme(paint);return()=>{ro.disconnect();stopTheme()}},[points,markers,compact,showActivity,focus]);
 return <><canvas className="route-canvas" role="img" aria-label={showActivity?'Lokale GPS-route met lift-, ski- en stilstandmomenten':'Lokale GPS-route zonder kaartondergrond'} ref={ref} onClick={showActivity&&!compact?event=>{const rect=event.currentTarget.getBoundingClientRect();const hit=hitStops.current.find(p=>Math.hypot(p.x-(event.clientX-rect.left),p.y-(event.clientY-rect.top))<=14);setPicked(hit?.marker??null)}:undefined}/>{picked&&<div className="route-stop-tooltip route-stop-card" role="status"><span className="route-stop-icon" aria-hidden="true"/><div className="route-stop-copy"><span className="route-stop-label">{picked.kind==='pause'?'Pauze':picked.kind==='station'?'Liftstation':'Stilstand'}</span><strong className="route-stop-value">{(picked.kind==='station'?'≈ ':'')+stopDuration(picked.durationMs??picked.end-picked.start).replace(/(\d)([ums])/g,'$1 $2')}</strong></div><button type="button" className="route-stop-close" aria-label="Notitie sluiten" onClick={()=>setPicked(null)}/></div>}</>;
}
const shortDuration=(ms:number)=>{
 const s=Math.floor(Math.max(0,ms)/1000),h=Math.floor(s/3600),m=Math.floor(s/60)%60;
 return (h?h+'u ':'')+(m||h?m+'m ':'')+(s%60)+'s';
};
function AdventureDuration({a}:{a:Analysis}){
 const segments=[
  {label:'Skiduur',ms:a.activity.skiMs,kind:'ski'},
  {label:'Liftduur',ms:a.activity.liftMs,kind:'lift'},
  {label:'Stilstand',ms:a.activity.stillMs,kind:'still'}
 ];
 const known=segments.reduce((sum,s)=>sum+s.ms,0);
 const {elapsed:total,unknown}=adventureDuration(a);
 const legend=segments.map(s=>s.label+': '+(known?shortDuration(s.ms):'onbekend')).join(', ');
 return <section className="panel adventure-panel">
  <div className="section-title"><h2>Jouw ski-avontuur</h2><span className="muted">Netto tijd</span></div>
  <div className="hero-value">{duration(total)}</div>
  <div className="timeline-bar adventure-bar" role="img" aria-label={legend+(unknown>0?', niet ingedeeld: '+shortDuration(unknown):'')}>
   {total>0&&segments.map(s=><i key={s.kind} className={'activity-'+s.kind} style={{width:(s.ms/total*100)+'%'}}/>)}
   {total>0&&unknown>0&&<i className="activity-unknown" style={{width:(unknown/total*100)+'%'}}/>}
  </div>
  <div className="adventure-legend">{segments.map(s=><div key={s.kind}><span><i className={'activity-'+s.kind}/>{s.label}</span><strong>{known?shortDuration(s.ms):'—'}</strong></div>)}</div>
  {unknown>0&&<p className="hint adventure-unknown"><i className="activity-unknown"/>Niet ingedeeld: {shortDuration(unknown)}</p>}
  <p className="hint adventure-note">Geschatte activiteitstijden · GPS-classificatie nog niet gevalideerd{a.pausedMs===null?' · Pauzetijd onbekend':''}.</p>
 </section>;
}
function PauseTimeline({a,session}:{a:Analysis;session:Session}){
 const [hidden,setHidden]=useState(session.hiddenPauseStarts??[]);
 const pauses=a.pauseIntervals.filter(p=>!hidden.includes(p.start));
 const editable=session.status==='stopped'||session.status==='interrupted';
 const [names,setNames]=useState<Record<string,string>>(session.pauseNames??{}),[ready,setReady]=useState(!editable);
 const [editing,setEditing]=useState<number|null>(null),[draft,setDraft]=useState(''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!editable||!a.pauseIntervals.length)return;
  let mounted=true;
  void getPauseDisplay(session.id).then(value=>{if(mounted){setNames(value.names);setHidden(value.hidden);setReady(true);}}).catch(()=>{if(mounted)setError('Pauzenamen konden niet worden geladen.');});
  return()=>{mounted=false;};
 },[session.id,editable,a.pauseIntervals.length]);
 if(!pauses.length)return null;
 const remove=async(start:number)=>{
  if(saving||!window.confirm('Deze pauze uit het overzicht verwijderen?'))return;
  setSaving(true);setError('');
  try{setHidden(await removePauseFromOverview(session.id,start));setEditing(null);}
  catch{setError('Pauze kon niet worden verwijderd. Probeer opnieuw.');}
  finally{setSaving(false);}
 };
 const formatTime=(t:number)=>new Date(session.startedAt+t).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
 const total=Math.max(1,a.elapsedMs);
 const reasons=new Map(a.pauseReasons.map(p=>[p.t,p.reason]));
 return <section className="panel pause-timeline-panel">
  <div className="section-title"><h2>Pauzes</h2><strong className="pause-total">{shortDuration(pauses.reduce((sum,p)=>sum+p.end-p.start,0))}</strong></div>
  <div className="pause-day-track" role="img" aria-label="Pauzes op de tijdlijn van de volledige sessie">
   {pauses.map(p=><i key={p.start} style={{left:(p.start/total*100)+'%',width:((p.end-p.start)/total*100)+'%'}}/>)}
  </div>
  <div className="pause-day-labels"><span>{formatTime(0)}</span><span>{formatTime(a.elapsedMs)}</span></div>
  <ol className="pause-timeline-list">{pauses.map(p=>{
   const name=pauseName(names,p.start,reasons.get(p.start));
   return <li key={p.start}>
    <div className="pause-entry">
     {editing===p.start?<form className="pause-name-form" onSubmit={async event=>{
      event.preventDefault();if(saving)return;setSaving(true);setError('');
      try{setNames(await renamePause(session.id,p.start,draft));setEditing(null);}
      catch{setError('Pauzenaam niet opgeslagen. Probeer opnieuw.');}
      finally{setSaving(false);}
     }}>
      <input aria-label="Pauzenaam" value={draft} maxLength={MAX_PAUSE_NAME_LENGTH} placeholder="Pauze" autoFocus disabled={saving} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'&&!saving)setEditing(null);}}/>
      <div className="pause-name-actions"><button type="submit" className="primary" disabled={saving}>Opslaan</button><button type="button" disabled={saving} onClick={()=>{setEditing(null);setError('');}}>Annuleren</button><button type="button" className="danger" disabled={saving} onClick={()=>void remove(p.start)}>Verwijderen</button></div>
     </form>:editable?<button type="button" className="pause-name-button" disabled={!ready||saving} aria-label={'Pauze bewerken: '+(name||'Pauze')+' om '+formatTime(p.start)} onClick={()=>{setDraft(name);setEditing(p.start);setError('');}}>{name||'Pauze'}</button>:<strong>{name||'Pauze'}</strong>}
     <span>{formatTime(p.start)} – {formatTime(p.end)}{p.open?' · tot laatste meetpunt':''}</span>
    </div>
    <span className="pause-duration">{shortDuration(p.end-p.start)}</span>
   </li>;
  })}</ol>
  {error&&<p className="hint" role="alert">{error}</p>}
 </section>;
}
function ActivityModelPanel({a,session}:{a:Analysis;session:Session}){
 const model=a.activityModel;
 if(!session.pocket||!model)return null;
 if(!model.windows.length)return <details className="panel"><summary><strong>Activiteitsmodel · experimenteel</strong></summary><p className="hint">Geen vensters met voldoende gelijktijdige GPS- en IMU-metingen beschikbaar.</p></details>;
 const names={ski:'Skiën',lift:'Lift',still:'Stilstand'} as const;
 const ambiguous=model.windows.filter(w=>w.label&&w.baseline===null);
 const clock=(t:number)=>new Date(session.startedAt+t).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 return <details className="panel"><summary><strong>Activiteitsmodel · experimenteel</strong></summary>
  <p className="hint">Sensorfusie in vensters van 12 seconden. Parallelle analyse; route, afdalingen en KPI's blijven ongewijzigd. Scores zijn nog niet onafhankelijk gekalibreerd.</p>
  <div className="metrics"><Tile name="Bruikbare meetvensters" value={String(model.windows.length)}/><Tile name="Vensters met modelkeuze" value={f(100*model.confidentMs/Math.max(1,model.coveredMs),0)} unit="%"/><Tile name="Overeenkomst met bestaande labels" value={model.comparedMs?f(100*model.agreeMs/model.comparedMs,0):'—'} unit="%"/><Tile name="Zonder eenduidig referentielabel" value={String(ambiguous.length)}/></div>
  <p className="hint">Overeenkomst is geen gemeten nauwkeurigheid; alleen voldoende zekere, aaneengesloten vensters met een bruikbaar referentielabel tellen mee. Ontbrekende metingen en pauzes worden niet ingevuld.</p>
  {ambiguous.length>0&&<><h3>Te controleren vensters</h3><ol className="run-list">{ambiguous.slice(0,20).map(w=><li key={w.start}><strong>{clock(w.start)} · {names[w.label!]}</strong><span> · {Math.round(w.scores[w.label!]*100)}% modelscore</span></li>)}</ol>{ambiguous.length>20&&<p className="hint">Eerste 20 van {ambiguous.length} vensters.</p>}</>}
 </details>;
}
function Tile({name,value,unit,trend}:{name:string;value:string;unit?:string;trend?:ReactNode}){return <div className={'metric'+(trend?' metric-trend':'')}><span>{name}</span><div className="value">{value}<small>{unit}</small></div>{trend}</div>}
function RunHistogram({runs,selected,onSelect}:{runs:SkiRun[];selected:number|null;onSelect:(i:number)=>void}){
 const max=Math.max(1,...runs.map(r=>r.dropM));
 if(!runs.length)return <div className="kpi-trend kpi-trend-empty"><span>Geen afdalingen</span></div>;
 return <div className="run-histogram" role="group" aria-label="Afdalingen, balkhoogte is hoogteverlies">
 {runs.map((r,i)=><button type="button" key={r.startMs} className={selected===i?'chosen':''} aria-pressed={selected===i} aria-label={'Bekijk afdaling '+(i+1)+', '+f(r.dropM,0)+' meter daling'+(r.endReason==='preview'?', voorlopig':'')} onClick={()=>onSelect(i)}><i aria-hidden="true" style={{height:Math.max(4,r.dropM/max*28)+'px'}}/><small>{i+1}{r.endReason==='preview'?'*':''}</small></button>)}</div>;
}
function RunScope({runs,selected,onChange}:{runs:SkiRun[];selected:number|null;onChange:(i:number|null)=>void}){
 if(!runs.length)return null;
 return <select className="run-scope" aria-label="Grafiekbereik" value={selected??-1} onChange={e=>onChange(e.target.value==='-1'?null:Number(e.target.value))}>
  <option value={-1}>Alle</option>{runs.map((r,i)=><option key={r.startMs} value={i}>Afdaling {i+1}{r.endReason==='preview'?' *':''}</option>)}
 </select>;
}
function RunDetail({a,session,index,onScopeChange}:{a:Analysis;session:Session;index:number;onScopeChange:(i:number|null)=>void}){
 const detailRef=useRef<HTMLElement>(null);
 useEffect(()=>{detailRef.current?.scrollIntoView({block:"start"});},[index]);
 const r=a.runAnalysis.runs[index];
 if(!r)return null;
 const speed=runSpeedDetails(r,a.speed),clock=(t:number)=>new Date(session.startedAt+t).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
 const coverage=Math.min(100,Math.round(speed.observedMs/Math.max(1,runDurationMs(r))*100));
 return <section ref={detailRef} className="panel run-detail" aria-label={'Details afdaling '+(index+1)}>
  <div className="section-title run-scope-heading"><h2>Afdalingsdetails</h2><RunScope runs={a.runAnalysis.runs} selected={index} onChange={onScopeChange}/></div>
  <p>{clock(r.startMs)} – {clock(r.endMs)} · {duration(runDurationMs(r))} geanalyseerde duur{r.segments?' · pauzes uitgesloten':''}</p>
  <div className="metrics"><Tile name="Afstand · GPS" value={f(r.distanceM/1000,2)} unit="km"/><Tile name="Hoogteverlies" value={f(r.dropM,0)} unit="m"/><Tile name="Topsnelheid · 1 s" value={f(speed.top)} unit="km/h"/><Tile name="Gem. gemeten snelheid" value={f(speed.average)} unit="km/h"/></div>
  <Plot points={speed.values} unit="km/h" label={'Snelheidsprofiel afdaling '+(index+1)} smooth={!r.segments}/>
  {a.imuTurns.available&&<p className="hint">IMU-bochtschattingen: {a.imuTurns.turns.filter(t=>t.runIndex===index&&t.direction==='left').length} links · {a.imuTurns.turns.filter(t=>t.runIndex===index&&t.direction==='right').length} rechts.</p>}
  <p className="hint">Snelheidsdekking: {coverage}% van de geanalyseerde duur. Gemiddelde over geldige meetintervallen, inclusief gemeten stilstand; geen aanvulling over meetgaten. {r.endReason==='ascent'?'Gevolgd door liftachtige stijging.':r.endReason==='preview'?'Voorlopige afdaling tot deze pauze; kan veranderen na hervatten.':r.endReason==='recovered'?'Afdaling herkend op basis van GPS-hoogte, beweging en liftcontext.':'Laatste afdaling vóór het stoppen.'}</p>
 </section>;
}
function SummaryTiles({a,compact=false,selected,onSelect}:{a:Analysis;compact?:boolean;selected:number|null;onSelect:(i:number)=>void}){
 return <div className={'metrics kpi-metrics'+(compact?' summary-metrics':'')}>
  <Tile name={compact?'Afstand · GPS':'Afstand · GPS-schatting'} value={f(a.distanceM===null?null:a.distanceM/1000,2)} unit="km" trend={<KpiTrend points={a.distanceTrend.map(p=>({...p,y:p.y/1000}))} unit="km" decimals={2} duration={a.elapsedMs} label="Cumulatieve GPS-afstand"/>}/>
  <Tile name="Afdalingen · schatting" value={f(a.runAnalysis.count,0)} trend={a.runAnalysis.count===null?<div className="kpi-trend kpi-trend-empty"><span>Onvoldoende data</span></div>:<RunHistogram runs={a.runAnalysis.runs} selected={selected} onSelect={onSelect}/>}/>
  <Tile name="Topsnelheid · 1 s" value={f(a.speedMax)} unit="km/h" trend={<KpiTrend points={a.speed} duration={a.elapsedMs} label="Horizontaal snelheidsprofiel" unit="km/h" accent="secondary" continuousSpeed/>}/>
  <Tile name={compact?'Piekbelasting':'Piekbelasting · ruw'} value={f(a.gMax,2)} unit="g" trend={<KpiTrend points={a.load} duration={a.elapsedMs} label="Maximale g-belasting per tijdvak" unit="g" decimals={2} mode="max"/>}/>
 </div>;
}
export function LatestSessionSummary({session}:{session:Session}){
 const [a,setA]=useState<Analysis|null>(null),[error,setError]=useState(false),[selected,setSelected]=useState<number|null>(null);
 const overviewRef=useRef<HTMLDivElement>(null);
 const clear=()=>{setSelected(null);overviewRef.current?.scrollIntoView({block:"start"});};
 useEffect(()=>{let mounted=true;setA(null);setError(false);void getSessionAnalysis(session).then(value=>{if(mounted)setA(value)}).catch(()=>{if(mounted)setError(true)});return()=>{mounted=false}},[session.id]);
 if(error)return <p role="alert">Meetgegevens konden niet worden gelezen.</p>;
 if(!a)return <p>Meetgegevens laden…</p>;
 return <><Route points={a.route}/><div ref={overviewRef}><SummaryTiles a={a} compact selected={selected} onSelect={i=>selected===i?clear():setSelected(i)}/></div>{selected!==null&&<RunDetail a={a} session={session} index={selected} onScopeChange={i=>i===null?clear():setSelected(i)} />}</>;
}
function RunsAnalysis({a,session,index,onSelect,onScopeChange}:{a:Analysis;session:Session;index:number|null;onSelect:(i:number)=>void;onScopeChange:(i:number|null)=>void}){
 const analysis=a.runAnalysis;
 return <><section className="panel"><div className="section-title"><h2>Afdalingen · schatting</h2><span className="muted">{f(analysis.count,0)} gedetecteerd</span></div>
 {analysis.count===null?<p>Onvoldoende betrouwbare hoogte- en GPS-metingen om afdalingen te herkennen.</p>:analysis.runs.length===0?<p>Geen afdalingen die aan de detectiecriteria voldoen.</p>:<><RunHistogram runs={analysis.runs} selected={index} onSelect={onSelect}/><ol className="run-list">{analysis.runs.map((r,i)=><li key={r.startMs}><button className={'run-list-button'+(index===i?' chosen':'')} onClick={()=>onSelect(i)} aria-pressed={index===i}><strong>Afdaling {i+1}{r.endReason==='preview'?' · voorlopig':''}</strong><span>{f(r.distanceM/1000,2)} km · {f(r.dropM,0)} m omlaag · {duration(runDurationMs(r))}</span></button></li>)}</ol></>}
 {analysis.incomplete&&<p className="hint">Meetonderbrekingen kunnen afdalingen hebben gemist. Een korte GPS-onderbreking of handmatige pauze bij het dal kan alleen worden overbrugd als de volgende metingen bij dezelfde hoogte aansluiten en er een liftachtige stijging volgt. Er wordt geen afstand bij verzonnen.</p>}
 <p className="hint">Een afdaling is een netto daling van minstens 40 m, 150 m gemeten afstand, 30 s duur en 100 m bij minstens 3 m/s, afgesloten door een aanhoudende stijging of het beëindigen van de opname. Korte stops splitsen de afdaling niet.</p></section>{index!==null&&<RunDetail a={a} session={session} index={index} onScopeChange={onScopeChange}/>}</>;
}
const SHORT_TURN_LIMIT_MS=1500;
const SHORT_TURN_LIMIT_M=5;
function TurnDurationRing({turns}:{turns:Analysis['imuTurns']['turns']}){
 const [mode,setMode]=useState<'duration'|'distance'>('duration');
 const byDistance=mode==='distance';
 const threshold=byDistance?SHORT_TURN_LIMIT_M:SHORT_TURN_LIMIT_MS;
 const limit=byDistance?f(threshold,0)+' m':f(threshold/1000)+' s';
 const eligible=turns.flatMap(turn=>{
  const value=byDistance?turn.distanceM:turn.durationMs;
  return !turn.provisional&&!turn.sequenceWarning&&value!=null&&Number.isFinite(value)&&value>0?[value]:[];
 });
 const short=eligible.filter(value=>value<threshold).length;
 const long=eligible.length-short;
 const share=eligible.length?100*short/eligible.length:0;
 const shortPercent=Math.round(share);
 const longPercent=100-shortPercent;
 return <section className="turn-duration">
  <h3>Korte en lange bochten</h3>
  <div className="turn-filters turn-duration-modes" role="group" aria-label="Bochten indelen">
   <button type="button" className={byDistance?'':'chosen'} aria-pressed={!byDistance} onClick={()=>setMode('duration')}>Op duur</button>
   <button type="button" className={byDistance?'chosen':''} aria-pressed={byDistance} onClick={()=>setMode('distance')}>Op afstand</button>
  </div>
  {eligible.length?<div className="turn-duration-ring" role="img"
   aria-label={shortPercent+' procent korte bochten, '+longPercent+' procent lange bochten. '+eligible.length+' bochten.'}
   style={{background:`conic-gradient(var(--chart-secondary) 0% ${share}%, var(--chart-primary) ${share}% 100%)`}}>
   <div className="turn-duration-center" aria-hidden="true">
    <span><strong>{shortPercent}%</strong> Kort</span>
    <span><strong>{longPercent}%</strong> Lang</span>
   </div>
  </div>:<p className="hint">Geen bruikbare bochten voor deze verdeling.</p>}
  <p className="hint">Voorlopige grens · onder {limit} is kort, vanaf {limit} is lang. {eligible.length} van {turns.length} bochtschattingen tellen mee. {byDistance&&' De afstand wordt geschat bij minstens 70% snelheidsdekking.'}</p>
 </section>;
}
function TurnAnalysis({a,session,onFocus}:{a:Analysis;session:Session;onFocus:(focus:TurnFocus)=>void}){
 const [run,setRun]=useState(-1),[side,setSide]=useState<'all'|'left'|'right'>('all'),[page,setPage]=useState(0),[selected,setSelected]=useState<number|null>(null);
 const imu=a.imuTurns,scope=imu.turns.filter(t=>run<0||t.runIndex===run),left=scope.filter(t=>t.direction==='left'),right=scope.filter(t=>t.direction==='right');
 const list=scope.filter(t=>side==='all'||t.direction===side),pageSize=20,pages=Math.max(1,Math.ceil(list.length/pageSize));const visible=list.slice(page*pageSize,(page+1)*pageSize);
 const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b);return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.ceil((s.length-1)/2)])/2:null;};
 const radius=(t:typeof scope)=>median(t.flatMap(x=>x.radiusM===null?[]:[x.radiusM]));
 const typicalDuration=(t:typeof scope)=>median(t.map(x=>x.durationMs/1000));
 const detail=selected===null?null:list[selected];const detailRef=useRef<HTMLDivElement>(null);
 const [noLocation,setNoLocation]=useState(false);
 const selectTurn=(i:number)=>{const t=list[i];if(!t)return;setSelected(i);const focus=turnMapFocus(a.route,t,imu.turns.indexOf(t)+1);setNoLocation(!focus);if(focus)onFocus(focus);else requestAnimationFrame(()=>detailRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'}));};
 const clock=(t:number)=>new Date(session.startedAt+t).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const change=()=>{setPage(0);setSelected(null);setNoLocation(false);};
 return <><section className="panel"><div className="section-title"><h2>Bochten · IMU-schatting</h2><span className="muted">Experimenteel</span></div>
 {!imu.available?<><p>Onvoldoende bruikbare bewegingsdata binnen herkende afdalingen. Er worden geen IMU-bochten verzonnen.</p><p className="hint">GPS-koersveranderingen (geen gevalideerde skibochtentelling): {a.turnAnalysis.turns.length}</p></>:<>
 <label className="turn-select">Afdaling<select value={run} onChange={e=>{setRun(Number(e.target.value));change()}}><option value={-1}>Alle afdalingen</option>{a.runAnalysis.runs.map((r,i)=><option key={r.startMs} value={i}>Afdaling {i+1}</option>)}</select></label>
 <div className="hero-value">{scope.length} <small>bochtschattingen</small></div>
 <TurnDurationRing turns={scope}/>
 <div className="metrics"><Tile name="↰ Links" value={String(left.length)}/><Tile name="Rechts ↱" value={String(right.length)}/><Tile name="Radius links · mediaan" value={f(radius(left),1)} unit="m"/><Tile name="Radius rechts · mediaan" value={f(radius(right),1)} unit="m"/><Tile name="Bochtduur links · mediaan" value={f(typicalDuration(left),1)} unit="s"/><Tile name="Bochtduur rechts · mediaan" value={f(typicalDuration(right),1)} unit="s"/></div>
 {scope.length>0&&<div className="turn-balance" role="img" aria-label={left.length+' links, '+right.length+' rechts'}><i style={{width:100*left.length/scope.length+'%'}}/><i style={{width:100*right.length/scope.length+'%'}}/></div>}
 <p className="hint">{scope.filter(x=>x.radiusM!==null).length} van {scope.length} met voldoende snelheid en plausibele radius · {scope.filter(x=>x.quality==='imu-only').length} alleen IMU / lagere zekerheid.</p>
 {scope.some(x=>x.provisional)&&<p className="hint">{scope.filter(x=>x.provisional).length} voorlopige bochten zonder bevestigde rustkalibratie. Radius wordt hiervoor niet berekend.</p>}
 {scope.some(x=>x.sequenceWarning)&&<p className="hint">{scope.filter(x=>x.sequenceWarning).length} opvolgende bochten met dezelfde richting; mogelijk opgesplitst of gemist. Niet automatisch samengevoegd.</p>}
 <p className="hint">{imu.signSource==='gps-check'?'Richtingsteken gecontroleerd aan de hand van GPS-koers; geen onafhankelijke bochtlabels.':'Richtingsteken voorlopig: onvoldoende onafhankelijke GPS-koerscontrole.'} De verhouding links/rechts is geen techniekbeoordeling.</p>
 </>}
 <p className="hint">Bochtdetectie via gefilterde verticale telefoonrotatie en afwijking van 1 g, alleen binnen afdalingen. Ruwe G-pieken blijven bewaard. Radius is horizontaal geschat uit snelheid en rotatiesnelheid, niet de gemeten ski-radius. Telefoonhantering kan nog tot afwijkingen leiden.</p>
 </section>{imu.available&&imu.signals&&<section className="panel"><h2>Bochtsignalen</h2><p className="hint">Laagdoorlaat 180 ms na aggregatie over 50 ms; meetgaten blijven open. Beide grafieken gebruiken dezelfde tijdas.</p><h3>Verticale gyroscoop</h3><Plot points={imu.signals.yaw.filter(p=>run<0||p.t>=a.runAnalysis.runs[run].startMs&&p.t<=a.runAnalysis.runs[run].endMs)} label="Verticale gyroscoop · gefilterd" unit="°/s"/><h3>G-belasting</h3><Plot points={imu.signals.g.filter(p=>run<0||p.t>=a.runAnalysis.runs[run].startMs&&p.t<=a.runAnalysis.runs[run].endMs)} label="Totale specifieke kracht · gefilterd" unit="g"/></section>}{imu.available&&<section className="panel"><div className="section-title"><h2>Individuele bochten</h2><span className="muted">{list.length}</span></div>
 <div className="turn-filters">{(['all','left','right'] as const).map(s=><button key={s} aria-pressed={side===s} className={side===s?'chosen':''} onClick={()=>{setSide(s);change()}}>{s==='all'?'Alle':s==='left'?'↰ Links':'Rechts ↱'}</button>)}</div>
 {detail&&<div ref={detailRef} className="panel turn-detail"><div className="section-title"><h3>{detail.direction==='left'?'↰ Linkerbocht':'Rechterbocht ↱'}</h3><button className="text-button" onClick={()=>setSelected(null)}>Sluiten ×</button></div><p>Afdaling {detail.runIndex+1} · {clock(detail.startMs)} · {f(detail.durationMs/1000,1)} s</p>{noLocation?<p className="hint" role="status">Geen betrouwbare GPS-locatie voor deze bocht.</p>:<button className="secondary full" onClick={()=>selectTurn(selected!)}>Toon op kaart</button>}<div className="metrics"><Tile name="Radius · schatting" value={f(detail.radiusM,1)} unit="m"/><Tile name="Bochtafstand · schatting" value={f(detail.distanceM??null,1)} unit="m"/><Tile name="Snelheid · schatting" value={f(detail.speedKmh,1)} unit="km/h"/><Tile name="Rotatiehoek telefoon" value={f(detail.angleDeg,0)} unit="°"/><Tile name="G-piek · gefilterd" value={f(detail.filteredPeakG,2)} unit="g"/><Tile name="G-piek · ruw" value={f(detail.peakG,2)} unit="g"/><Tile name="Gem. horizontale versnelling telefoon" value={f(detail.horizontalG,2)} unit="g"/></div><p className="hint">{detail.provisional?"Voorlopig: rustkalibratie ontbreekt. ":""}{detail.sequenceWarning?"Opeenvolgende zelfde richting. ":""}Snelheidsdekking: {Math.round(detail.speedCoverage*100)}% · {detail.quality==='imu-only'?'Lagere zekerheid: onvoldoende snelheidsbevestiging.':'Ondersteund door snelheidsmetingen.'}{detail.radiusM===null?' Radius niet betrouwbaar genoeg om te tonen.':''}</p></div>}
 {!visible.length?<p>Geen bochtschattingen voor deze selectie.</p>:<div className="turn-rows">{visible.map((t,i)=><button key={t.startMs} className={'turn-row'+(selected===page*pageSize+i?' chosen':'')} aria-pressed={selected===page*pageSize+i} onClick={()=>selectTurn(page*pageSize+i)}><span className={'turn-direction '+t.direction}>{t.direction==='left'?'↰':'↱'}</span><span><strong>Bocht {imu.turns.indexOf(t)+1} · {t.direction==='left'?'Links':'Rechts'}</strong><small>{clock(t.startMs)} · {f(t.durationMs/1000,1)} s{t.provisional?" · voorlopig":""}</small></span><strong>{t.radiusM===null?'—':f(t.radiusM,1)+' m'} <span aria-hidden="true">›</span></strong></button>)}</div>}
 {pages>1&&<div className="section-title turn-pages"><button disabled={page===0} onClick={()=>{setPage(p=>p-1);setSelected(null)}}>← Vorige</button><span className="muted">{page+1} / {pages}</span><button disabled={page>=pages-1} onClick={()=>{setPage(p=>p+1);setSelected(null)}}>Volgende →</button></div>}
 </section>}</>;
}
export function SessionAnalysis({session,close,resume,exportPreview,busy=false,weatherEnabled=true}:{session:Session;close:()=>void;resume?:()=>void;exportPreview?:()=>void;busy?:boolean;weatherEnabled?:boolean}){
 const [turnFocus,setTurnFocus]=useState<TurnFocus|null>(null);
 const [analysis,setAnalysis]=useState<Analysis|null>(null),[error,setError]=useState(''),[tab,setTab]=useState<'overview'|'runs'|'turns'|'jumps'>('overview'),[runIndex,setRunIndex]=useState<number|null>(null);
 useEffect(()=>{let mounted=true;setAnalysis(null);setError('');setTab('overview');setRunIndex(null);setTurnFocus(null);void getSessionAnalysis(session).then(value=>{if(mounted)setAnalysis(value)}).catch(e=>{if(mounted)setError(String(e))});return()=>{mounted=false}},[session.id]);
 const tabsRef=useRef<HTMLDivElement>(null),speedRef=useRef<HTMLElement>(null),returnToSpeed=useRef(false);
 useEffect(()=>{if(returnToSpeed.current&&runIndex===null&&tab==='overview'){returnToSpeed.current=false;speedRef.current?.scrollIntoView({block:'start'});}},[runIndex,tab]);
 const changeScope=(i:number|null)=>{if(i===null){returnToSpeed.current=true;setRunIndex(null);setTab('overview');}else setRunIndex(i);};
 const showOverview=()=>{setRunIndex(null);setTab('overview');tabsRef.current?.scrollIntoView({block:'start'});};
 const selectRun=(i:number)=>{if(runIndex===i)showOverview();else setRunIndex(i);};
 const a=analysis,preview=session.status==='paused';
 return <section className="session-analysis"><button className="text-button" onClick={close}>{preview?'← Terug naar pauze':'← Alle sessies'}</button><h2 className="page-title">{session.name||(preview?'Tussenstand':'Sessieanalyse')}</h2><p>{new Date(session.startedAt).toLocaleString('nl-NL')} · {preview?'Gepauzeerd':session.status==='stopped'?'Afgerond':'Onderbroken / niet afgerond'} · lokaal</p>
 {preview&&<section className="panel preview-banner"><div className="section-title"><h2>Opname gepauzeerd</h2><span className="pill">Tussenstand</span></div><p>{a?'Meetgegevens tot '+new Date(session.startedAt+a.elapsedMs).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'})+'. ':'De opgeslagen meetgegevens worden gelezen. '}De lopende pauze telt nog niet mee in deze tussenstand. De laatste afdaling kan voorlopig zijn (*).</p>{resume&&<button className="primary full" disabled={busy} onClick={resume}>Hervat opname</button>}{exportPreview&&<button className="secondary full" disabled={busy} onClick={exportPreview}>CSV exporteren</button>}</section>}
 {error&&<p role="alert" className="notice err">{error}</p>}{!a&&!error&&<p className="panel">Meetdata laden…</p>}{a&&<><section className="panel route-panel"><div className="section-title"><h2>GPS-route</h2><span className="muted">{a.gpsAccepted} geldige fixes</span></div><SessionRouteMap points={a.route} stillIntervals={a.activity.stillIntervals} pauseIntervals={a.pauseIntervals} focus={turnFocus} onFocusClose={()=>setTurnFocus(null)} fallback={<Route points={turnFocus?.context??a.route} focus={turnFocus} stillIntervals={a.activity.stillIntervals} pauseIntervals={a.pauseIntervals} showActivity/>}/></section>
 <div ref={tabsRef} aria-hidden="true"/><div className="analysis-tabs" aria-label="Sessieanalyse">{([['overview','Overzicht'],['runs','Afdalingen'],['turns','Bochten'],['jumps','Sprongen']] as const).map(([k,label])=><button key={k} className={tab===k?'chosen':''} aria-pressed={tab===k} onClick={()=>{if(k==='overview')showOverview();else{setRunIndex(null);setTab(k);}}}>{label}</button>)}</div>
 {tab==='overview'?<><SummaryTiles a={a} selected={runIndex} onSelect={selectRun}/>{runIndex!==null&&<RunDetail a={a} session={session} index={runIndex} onScopeChange={changeScope}/>}
 {runIndex===null&&<><AdventureDuration a={a}/><PauseTimeline a={a} session={session}/>{(session.status==='stopped'||session.status==='interrupted')&&<SessionWeather key={session.id} session={session} analysis={a} enabled={weatherEnabled}/> }
 <div className="analysis-grid"><section ref={speedRef} className="panel speed-profile-panel"><div className="section-title run-scope-heading"><h2>Snelheidsprofiel · horizontaal</h2><RunScope runs={a.runAnalysis.runs} selected={null} onChange={changeScope}/></div><div className="hero-value">{f(a.speedMax)} <small>km/h top</small></div><Plot points={a.speed} label="Horizontale snelheid" unit="km/h" smooth/><p className="hint">iOS/browser: {a.speedSources.system} · Positieverschil (schatting): {a.speedSources.position}. Top minimaal 1 s aangehouden; GPS-positieonnauwkeurigheid maximaal 15 m. Vloeiende schatting; lichte zones markeren onderbrekingen of bronwissels. Top is gebaseerd op meetwaarden, niet op de getekende lijn.</p></section><section className="panel"><h2>Hoogteprofiel · GPS</h2><Plot points={a.altitude} label="GPS-hoogte" unit="m" color="--chart-secondary" height liftIntervals={a.activity.liftIntervals}/>{a.activity.liftIntervals.length>0&&<p className="hint"><span style={{color:'var(--chart-primary)'}}>━</span> Geschatte liftstukken</p>}<p className="hint">Lichte zones: geïnterpoleerde hoogte bij meetgaten. Alleen de grafiek wordt aangevuld.</p></section><section className="panel"><h2>G-belasting · gefilterd</h2><Plot points={a.filteredLoad} label="Totale specifieke kracht · 2 Hz" unit="g"/><p className="hint">Inclusief voorlopige metingen zonder rustkalibratie; ruwe piek blijft afzonderlijk.</p></section><section className="panel"><h2>Meetkwaliteit</h2><div className="quality-grid"><Tile name="Motion-events" value={String(a.motionCount)}/><Tile name="GPS uitgesloten" value={String(a.gpsRejected)}/></div>{session.pocket&&<><p>Automatische rustreferenties: {a.restReferences.length}</p><p className="hint">CSV/JSON-export bevat afzonderlijke, achteraf biasgecorrigeerde acceleratie en rotatie. De grafiek is gefilterd; de gekalibreerde piekbelasting blijft ruw.</p></>}<p className="hint">Ontbrekende of afgekeurde waarden blijven in de meetdata leeg; het snelheids- en hoogteprofiel worden alleen visueel aangevuld.</p></section><ActivityModelPanel a={a} session={session}/></div></>}</>:tab==='turns'?<TurnAnalysis a={a} session={session} onFocus={setTurnFocus}/>:tab==='runs'?<RunsAnalysis a={a} session={session} index={runIndex} onSelect={selectRun} onScopeChange={changeScope}/>:<section className="panel empty-feature"><h2>Airtime & sprongen</h2><p>Sprongdetectie en airtime vereisen gevalideerde referentiemetingen.</p><button className="secondary" onClick={()=>setTab('overview')}>Bekijk beschikbare metingen</button></section>}</>}
 </section>
}
